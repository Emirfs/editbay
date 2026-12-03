"""Episode analysis: hard cuts, faces and show-dialogue alignment in the source videos (for the editor and the fixes).

Usage (from the repository folder; EDITBAY_ROOT=<folder> for another workspace):
  python -X utf8 tools/analyze.py videos/<folder>/episode.json [--only cuts,faces,dialogue] [--force]
Output: build/<id>/analysis/ (face analysis needs build/<id>/timeline.json: run build_essay.py first)
  cuts.json      {"<src>": {"duration": s, "cuts": [s, ...]}}: hard cuts in every clip/dialogue source the episode uses
                 (shot.src, shot.cuts[].shot.src, dialogue.src; paths relative to media_dir). ffmpeg scene score
                 (full decode scaled to 320 px, select='gt(scene,0.3)' + showinfo); time = first frame of the new shot.
  faces.json     {"<src>": {"step": 0.5, "w", "h", "samples": [{"t": s, "faces": [{"x", "y", "w", "h", "score"}]}]}}:
                 only around the source ranges the episode uses (each visual part's source range ±2 s),
                 on a 0.5 s grid. x/y = face centre, w/h = face size; all 0..1 of the source frame.
                 Detector: OpenCV YuNet (downloaded once into cache/models/); if that fails, Haar (the report says so).
  dialogue.json  {"<shotId>": {"src", "in", "out", "heard", "match", "words": [{"w", "start", "end", "p"}],
                 "suggest": {"in", "out"}, "cues": [{"start", "end", "text"}], "missing": [...]}}: faster-whisper
                 (small.en, CPU int8, word timestamps) on the source audio [in-1.5, out+1.5]. Times are absolute seconds
                 of the source file. match = share of dialogue.text words heard in order (spelling differences count by
                 similarity). suggest.in = start of the first heard word of the text - 0.12 s (never inside the previous
                 word); suggest.out = end of the last word + 0.2 s, snapped to the quietest 20 ms point within ±0.1 s (never
                 into the next word). limits = {"start", "end"}: the real audio boundary of the neighbouring speech (the first
                 window rising 12 dB after a quiet gap); the dialogue clip with its pre/post fades never crosses it
                 (whisper word times can drift ~0.1 s). cues: TV subtitles from the matched words: a cue that fits in 42
                 characters is one line, otherwise 2 lines (near the middle, at a phrase boundary: punctuation first, then
                 before a conjunction/preposition; never after a function word like "the/of/to/is/can..." or inside a noun
                 phrase). Cue boundaries: sentence end and speaker change first, then comma/clause; at least 0.8 s. The text
                 comes from dialogue.text; two speakers in one cue read "- A\\n- B". Can be copied straight into
                 episode.json > dialogue.cues (build_essay.py uses them for the SRT).
Cache: build/<id>/analysis/cache/; work whose input (file path, size, mtime, parameters) did not change is not redone.
  For dialogue only the whisper transcript (tied to the source window) is stored; alignment/cues are recomputed at
  once when the text changes. --force recomputes everything. Cut and face jobs run in parallel, one process per file.
Console report: match and in/out differences per dialogue, the files with the most cuts, the face detector used.
"""
import difflib
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

os.environ.setdefault("OPENCV_LOG_LEVEL", "ERROR")  # cv2 5 warns once per detector about dnn targets

from workspace_root import ROOT  # noqa: E402  (this file's folder is sys.path[0])
MODELS = ROOT / "cache" / "models"
YUNET_URL = ("https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/"
             "face_detection_yunet_2023mar.onnx")
YUNET = MODELS / "face_detection_yunet_2023mar.onnx"

SCENE = 0.3          # ffmpeg scene score threshold for a hard cut
CUT_W = 320          # decode width for scene detection
FACE_STEP = 0.5      # face sample grid (s)
FACE_PAD = 2.0       # sample this far around every used source span (s)
FACE_W = 640         # detection width
FACE_SCORE = 0.6     # YuNet score threshold
WIN_PAD = 1.5        # whisper window around [in, out] (s)
WIN_GRID = 2.0       # window edges snapped to this grid, so nudging in/out reuses the same transcription (stable times)
WHISPER = "small.en"
RMS_HOP = 0.005      # hop of the stored quiet-point RMS curve (s)
MAX_CUE = 4.0        # a cue longer than this is split at a clause/word gap when both halves stay readable (s)
IN_LEAD, OUT_TAIL, SNAP, QUIET = 0.12, 0.2, 0.1, 0.02  # suggestion offsets / snap range / quiet window (s)
ONSET_DB, EDGE_MARGIN, EDGE_FADE = 6.0, 0.01, 0.03  # neighbouring-voice edge: rise over the gap (dB), margin, fade (s)
LINE, MIN_CUE, CUE_TAIL = 42, 0.8, 0.15  # subtitle line length, shortest cue, reading tail after the last word (s)
WORKERS = max(1, min(4, (os.cpu_count() or 2) // 2))
VERSION = 1          # bump when an algorithm changes (invalidates the cache)


# ---------------------------------------------------------------- cache
def file_key(path: Path) -> dict:
    st = path.stat()
    return {"path": str(path.resolve()), "size": st.st_size, "mtime": st.st_mtime_ns}


def cache_path(cache_dir: Path, kind: str, key: dict) -> Path:
    digest = hashlib.sha256(json.dumps([kind, VERSION, key], sort_keys=True).encode()).hexdigest()[:20]
    return cache_dir / f"{kind}-{digest}.json"


def cached(cache_dir: Path, kind: str, key: dict, force: bool, compute, *args):
    """Result of compute(*args), stored under a hash of (kind, key); reused unless --force. Returns (result, hit)."""
    path = cache_path(cache_dir, kind, key)
    if path.exists() and not force:
        return json.loads(path.read_text(encoding="utf-8")), True
    result = compute(*args)
    path.write_text(json.dumps(result), encoding="utf-8")
    return result, False


def probe(path: Path) -> tuple[float, int, int]:
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                          "stream=width,height:format=duration", "-of", "json", str(path)],
                         capture_output=True, text=True, check=True).stdout
    j = json.loads(out)
    st = j.get("streams") or [{}]
    return float(j["format"]["duration"]), int(st[0].get("width", 0)), int(st[0].get("height", 0))


# ---------------------------------------------------------------- episode sources
def clip_sources(ep: dict) -> list[str]:
    """Every video source the episode plays: shot.src, cuts[].shot.src (type clip) and dialogue.src."""
    out = []
    for s in ep["shots"]:
        specs = [s["shot"]] + [c["shot"] for c in s["shot"].get("cuts") or []]
        out += [p["src"] for p in specs if p.get("type") == "clip" and p.get("src")]
        if s.get("dialogue", {}).get("src"):
            out.append(s["dialogue"]["src"])
    return sorted(set(out))


def _word_at(v, placed_shot: dict) -> float:
    """A cut time: seconds, or {"word", "delay", "nth"} resolved like src/render/compose.js (shot-relative)."""
    if not isinstance(v, dict):
        return float(v)
    key = lambda w: re.sub(r"[^a-z0-9']", "", w.lower().replace("\u2018", "'").replace("\u2019", "'"))
    hits = [w for w in placed_shot.get("words", []) if key(w["w"]) == key(v["word"])]
    nth = int(v.get("nth", 1))
    if len(hits) < nth:
        raise ValueError(f"shot {placed_shot['id']}: word {v['word']!r} (nth {nth}) is not in the narration")
    return hits[nth - 1]["start"] - placed_shot["start"] + float(v.get("delay", 0.0))


def used_spans(ep: dict, timeline: dict) -> dict[str, list[tuple[float, float]]]:
    """src -> source-time spans shown on screen (each visual segment of each clip shot, like render's segments)."""
    placed = {s["id"]: s for s in timeline["shots"]}
    spans: dict[str, list] = {}
    for s in ep["shots"]:
        if s["id"] not in placed:
            continue
        length = placed[s["id"]]["end"] - placed[s["id"]]["start"]
        cuts = [(_word_at(c["at"], placed[s["id"]]), c["shot"]) for c in s["shot"].get("cuts") or []]
        segs = [] if cuts and cuts[0][0] <= 1e-6 else [(0.0, s["shot"])]
        segs += cuts
        for k, (at, spec) in enumerate(segs):
            if spec.get("type") != "clip":
                continue
            end = segs[k + 1][0] if k + 1 < len(segs) else length
            a = float(spec.get("in", 0.0))
            spans.setdefault(spec["src"], []).append((a, a + max(0.0, end - at) * float(spec.get("rate", 1.0))))
    return spans


# ---------------------------------------------------------------- hard cuts
def detect_cuts(path: str) -> dict:
    duration = probe(Path(path))[0]
    proc = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-an", "-sn", "-vf",
                           f"scale={CUT_W}:-2,select='gt(scene,{SCENE})',showinfo", "-f", "null", "-"],
                          capture_output=True, text=True, encoding="utf-8", errors="replace")
    if proc.returncode:
        raise RuntimeError(f"ffmpeg scene detection failed on {path}: {proc.stderr[-500:]}")
    cuts = sorted({round(float(m), 4) for m in re.findall(r"Parsed_showinfo.*?pts_time:\s*([\d.]+)", proc.stderr)})
    return {"duration": round(duration, 4), "cuts": cuts}


# ---------------------------------------------------------------- faces
def face_model() -> tuple[str, str]:
    """('yunet', model path) once the ONNX model is on disk (downloaded once), else ('haar', reason)."""
    if YUNET.exists():
        return "yunet", str(YUNET)
    try:
        import requests
        MODELS.mkdir(parents=True, exist_ok=True)
        r = requests.get(YUNET_URL, timeout=120)
        r.raise_for_status()
        tmp = YUNET.with_suffix(".part")
        tmp.write_bytes(r.content)
        tmp.replace(YUNET)
        return "yunet", str(YUNET)
    except Exception as e:  # noqa: BLE001 - any download problem means the fallback detector
        return "haar", f"YuNet download failed ({e})"


def sample_grid(spans: list[tuple[float, float]], duration: float) -> list[tuple[float, float]]:
    """Merged [a, b] sample ranges on the FACE_STEP grid covering every span ± FACE_PAD, inside the file."""
    rng = sorted((max(0.0, a - FACE_PAD), min(duration - 1e-3, b + FACE_PAD)) for a, b in spans)
    merged: list[list[float]] = []
    for a, b in rng:
        a = np.floor(a / FACE_STEP) * FACE_STEP
        if merged and a <= merged[-1][1] + FACE_STEP:
            merged[-1][1] = max(merged[-1][1], b)
        else:
            merged.append([a, b])
    return [(float(a), float(b)) for a, b in merged if b > a]


def detect_faces(path: str, ranges: list, detector: str, model: str) -> dict:
    import cv2
    duration, w, h = probe(Path(path))
    fw = FACE_W
    fh = int(round(h * fw / w / 2)) * 2
    if detector == "yunet":
        det = cv2.FaceDetectorYN.create(model, "", (fw, fh), FACE_SCORE, 0.3, 50)
    else:
        det = cv2.CascadeClassifier(os.path.join(cv2.data.haarcascades, "haarcascade_frontalface_default.xml"))
    samples = []
    for a, b in ranges:
        n = int(np.floor((b - a) / FACE_STEP + 1e-6)) + 1
        raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{a:.3f}", "-i", path, "-t", f"{n * FACE_STEP:.3f}",
                              "-an", "-sn", "-vf", f"fps={1 / FACE_STEP:g}:round=near,scale={fw}:{fh}",
                              "-f", "rawvideo", "-pix_fmt", "bgr24", "pipe:1"], capture_output=True, check=True).stdout
        frames = np.frombuffer(raw, np.uint8)[: len(raw) // (fw * fh * 3) * fw * fh * 3].reshape(-1, fh, fw, 3)
        for k, img in enumerate(frames[:n]):
            faces = []
            if detector == "yunet":
                _, found = det.detect(img)
                for f in (found if found is not None else []):
                    x, y, bw, bh, score = float(f[0]), float(f[1]), float(f[2]), float(f[3]), float(f[-1])
                    faces.append({"x": (x + bw / 2) / fw, "y": (y + bh / 2) / fh, "w": bw / fw, "h": bh / fh,
                                  "score": score})
            else:
                gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
                for x, y, bw, bh in det.detectMultiScale(gray, 1.1, 5, minSize=(fw // 40, fw // 40)):
                    faces.append({"x": (x + bw / 2) / fw, "y": (y + bh / 2) / fh, "w": bw / fw, "h": bh / fh,
                                  "score": 1.0})
            faces = [{k2: round(v, 4) for k2, v in f.items()} for f in sorted(faces, key=lambda f: -f["w"] * f["h"])]
            samples.append({"t": round(a + k * FACE_STEP, 3), "faces": faces})
    return {"step": FACE_STEP, "w": w, "h": h, "samples": samples}


# ---------------------------------------------------------------- dialogue
def norm(word: str) -> str:
    return re.sub(r"[^a-z0-9]", "", word.lower().replace("’", "'"))


def text_tokens(text: str) -> list[dict]:
    """dialogue.text -> written words with speaker index; each word split into match tokens at hyphens/dashes."""
    out = []
    for spk, part in enumerate(re.split(r"\s+/\s+", text.strip())):
        for w in part.split():
            subs = [norm(x) for x in re.split(r"[-–—]+", w)]
            out.append({"w": w, "speaker": spk, "subs": [x for x in subs if x]})
    return out


def align(tokens: list[dict], heard: list[dict]) -> tuple[list, float]:
    """Monotonic match of the written tokens to whisper words. Returns (per written word: list of heard indexes,
    match score = mean similarity of the written match tokens)."""
    flat = [(i, s) for i, t in enumerate(tokens) for s in t["subs"]]
    hn = [norm(h["w"]) for h in heard]
    sim = [0.0] * len(flat)
    hit: list[list[int]] = [[] for _ in tokens]
    sm = difflib.SequenceMatcher(a=[s for _, s in flat], b=hn, autojunk=False)
    for op, a0, a1, b0, b1 in sm.get_opcodes():
        if op == "equal":
            for k in range(a1 - a0):
                sim[a0 + k] = 1.0
                hit[flat[a0 + k][0]].append(b0 + k)
        elif op == "replace":
            j = b0
            for k in range(a0, a1):  # greedy in-order fuzzy pairing (misspellings, "okay"/"ok", split words)
                best = max(range(j, b1), key=lambda jj: difflib.SequenceMatcher(a=flat[k][1], b=hn[jj]).ratio(),
                           default=None)
                if best is None:
                    break
                r = difflib.SequenceMatcher(a=flat[k][1], b=hn[best]).ratio()
                if r >= 0.6:
                    sim[k] = r
                    hit[flat[k][0]].append(best)
                    j = best + 1
    return hit, (sum(sim) / len(sim) if sim else 0.0)


def quietest(rms: list[float], w0: float, lo: float, hi: float) -> float:
    """Centre of the quietest QUIET-long window whose centre lies in [lo, hi]; rms[i] is centred at
    w0 + QUIET/2 + i*RMS_HOP."""
    i0 = max(0, int(np.ceil((lo - w0 - QUIET / 2) / RMS_HOP - 1e-9)))
    i1 = min(len(rms) - 1, int(np.floor((hi - w0 - QUIET / 2) / RMS_HOP + 1e-9)))
    if i1 < i0:
        return (lo + hi) / 2
    i = i0 + int(np.argmin(rms[i0:i1 + 1]))
    return w0 + QUIET / 2 + i * RMS_HOP


# a line or cue never ends on these (articles, prepositions, possessives, auxiliaries, subject pronouns, conjunctions;
# apostrophes are stripped by norm(): "can't" -> "cant")
NO_END = {"the", "a", "an", "of", "to", "about", "so", "my", "your", "his", "her", "their", "our", "its", "this",
          "these", "those", "is", "are", "was", "were", "am", "be", "been", "being", "can", "could", "will", "would",
          "shall", "should", "may", "might", "must", "do", "does", "did", "have", "has", "had", "dont", "doesnt",
          "didnt", "cant", "couldnt", "wont", "wouldnt", "isnt", "arent", "wasnt", "im", "youre", "theyre",
          "weve", "ive", "ill", "thats", "theres", "whats", "in", "on", "at", "for", "with", "from", "by", "into",
          "than", "as", "and", "but", "or", "if", "that", "i", "we", "they", "he", "she", "not", "just", "very",
          "really", "no", "every", "any", "some"}
# good places to start a new line / cue (conjunctions, prepositions, relative words)
BREAK_BEFORE = {"and", "but", "or", "because", "that", "which", "who", "whom", "whose", "where", "when", "while",
                "if", "so", "since", "about", "for", "with", "to", "in", "on", "at", "of", "from", "by", "into",
                "than", "as", "before", "after", "until", "unless", "although", "though"}
OBJECT = {"me", "him", "us", "them", "it"}  # cling to the verb before them ("tell | me" is a bad break)
DETERMINER = {"the", "a", "an", "my", "your", "his", "her", "their", "our", "its", "this", "these", "those", "one",
              "two", "three", "four", "five", "every", "each", "any", "some", "no", "another"}
SUBJECT = {"i", "you", "we", "they", "he", "she"}


def gap_cost(words: list[str], j: int) -> float:
    """Cost (in characters of imbalance) of breaking between words[j-1] and words[j]; negative = good break."""
    prev, nxt = words[j - 1], words[j]
    if re.search(r"[.?!…]['\"”)]?$", prev):
        return -30.0
    if prev[-1] in ",;:—–":
        return -20.0
    pn, nn = norm(prev), norm(nxt)
    cost = 0.0
    if pn in NO_END:
        cost += 100
    if nn in OBJECT:
        cost += 40
    if j >= 2 and norm(words[j - 2]) in DETERMINER and nn not in BREAK_BEFORE and nn not in SUBJECT:
        cost += 40  # inside a noun phrase: "the trolley | problem"
    if nn in BREAK_BEFORE:
        cost -= 12
    return cost


def line_break(words: list[str]) -> int | None:
    """Best index to break a text into 2 lines of <= LINE characters (None if it can't be done)."""
    best = None
    for j in range(1, len(words)):
        a, b = len(" ".join(words[:j])), len(" ".join(words[j:]))
        if a <= LINE and b <= LINE:
            score = abs(a - b) + gap_cost(words, j)
            if best is None or score < best[0]:
                best = (score, j)
    return best[1] if best else None


def fits(words: list[str]) -> bool:
    """One line, or two lines with a clean break (not after a function word / inside a noun phrase)."""
    if len(" ".join(words)) <= LINE:
        return True
    j = line_break(words)
    return j is not None and gap_cost(words, j) < 40


def wrap(words: list[str]) -> str:
    """1 line if it fits LINE characters, else 2 lines broken near the middle at a phrase boundary."""
    text = " ".join(words)
    if len(text) <= LINE or len(words) < 2:
        return text
    j = line_break(words)
    if j is None:  # too long for 2 clean lines (rare: split_unit keeps pieces <= 2 lines): most balanced space
        j = min(range(1, len(words)), key=lambda j: abs(len(" ".join(words[:j])) - len(" ".join(words[j:]))))
    return f"{' '.join(words[:j])}\n{' '.join(words[j:])}"


CLAUSE_START = {"and", "but", "or", "because", "that", "which", "who", "where", "when", "while", "if", "so", "since",
                "although", "though", "unless", "until", "before", "after"}


def split_unit(u: list[int], tokens: list[dict], t: list) -> list[list[int]]:
    """A sentence (token indexes) -> cue pieces. Split when it can't fit 2 clean lines, or when it lasts > MAX_CUE s,
    is longer than a line and has a clause break leaving both halves readable. Boundary preference: punctuation, then
    a clause opener ("and", "that", ...), then any phrase boundary; never after a function word or inside a noun
    phrase; among equals the most balanced split."""
    words = [tokens[k]["w"] for k in u]
    dur = lambda a, b: t[u[b - 1]][1] - t[u[a]][0]  # noqa: E731
    text_len = len(" ".join(words))
    too_long = not fits(words)
    too_slow = dur(0, len(u)) > MAX_CUE and text_len > LINE
    if len(u) < 2 or not (too_long or too_slow):
        return [u]
    cands = [j for j in range(1, len(u)) if dur(0, j) >= MIN_CUE and dur(j, len(u)) >= MIN_CUE]
    punct = lambda j: gap_cost(words, j) <= -20  # noqa: E731
    clause = lambda j: punct(j) or (norm(words[j]) in CLAUSE_START and gap_cost(words, j) < 0)  # noqa: E731
    if not too_long:  # an optional split only at a real clause boundary, both halves comfortably long
        cands = [j for j in cands if clause(j) and min(dur(0, j), dur(j, len(u))) >= 1.5 * MIN_CUE]
        if not cands:
            return [u]
    cands = cands or list(range(1, len(u)))
    # halves that fit (or are long enough to be split again at a good place) — punctuation tier first
    ok = lambda j: all(fits(p) or len(" ".join(p)) > 2 * LINE for p in (words[:j], words[j:]))  # noqa: E731
    for tier in (lambda j: punct(j) and ok(j), lambda j: clause(j) and ok(j), lambda j: True):
        if any(tier(j) for j in cands):
            cands = [j for j in cands if tier(j)]
            break

    def score(j: int) -> float:
        a, b = words[:j], words[j:]
        unfit = sum(60 for p in (a, b) if not fits(p))
        return gap_cost(words, j) + 0.5 * abs(len(" ".join(a)) - len(" ".join(b))) + unfit

    j = min(cands, key=score)
    return split_unit(u[:j], tokens, t) + split_unit(u[j:], tokens, t)


def make_cues(tokens: list[dict], times: list[tuple[float, float] | None]) -> list[dict]:
    """TV subtitle cues from the written words timed by whisper (unheard words interpolated between neighbours)."""
    known = [k for k, t in enumerate(times) if t]
    if not known:
        return []
    t = list(times)
    for k in range(len(t)):  # unheard words: share the gap between the nearest heard neighbours by letter count
        if t[k]:
            continue
        p = max((x for x in known if x < k), default=None)
        q = min((x for x in known if x > k), default=None)
        lo = p + 1 if p is not None else 0
        hi = q if q is not None else len(t)
        a = t[p][1] if p is not None else t[q][0] - 0.3 * (hi - lo)  # ~0.3 s per word beyond the heard ones
        b = t[q][0] if q is not None else t[p][1] + 0.3 * (hi - lo)
        wts = [len(tokens[x]["w"]) + 1 for x in range(lo, hi)]
        c = a + (b - a) * sum(wts[:k - lo]) / sum(wts)
        t[k] = (c, a + (b - a) * sum(wts[:k - lo + 1]) / sum(wts))
    # units: one sentence of one speaker, split further to fit two lines
    units, cur = [], []
    for k, tok in enumerate(tokens):
        cur.append(k)
        nxt = tokens[k + 1] if k + 1 < len(tokens) else None
        if nxt is None or nxt["speaker"] != tok["speaker"] or re.search(r"[.?!…]['\"”]?$", tok["w"]):
            units.append(cur)
            cur = []
    pieces = [p for u in units for p in split_unit(u, tokens, t)]
    say = lambda p: " ".join(tokens[k]["w"] for k in p)  # noqa: E731
    cues, k = [], 0
    while k < len(pieces):
        p, q = pieces[k], pieces[k + 1] if k + 1 < len(pieces) else None
        if q is not None and t[q[-1]][1] - t[p[0]][0] <= MAX_CUE and t[q[0]][0] - t[p[-1]][1] <= 0.8:
            same = tokens[p[0]]["speaker"] == tokens[q[0]]["speaker"]
            if same and len(say(p)) <= LINE and len(say(q)) <= LINE and (t[p[-1]][1] - t[p[0]][0] < MIN_CUE
                                                                          or len(say(p)) + len(say(q)) <= LINE + 12):
                both = f"{say(p)} {say(q)}"
                cues.append([p[0], q[-1], both if len(both) <= LINE else f"{say(p)}\n{say(q)}"])
                k += 2
                continue
            if not same and len(say(p)) <= LINE - 2 and len(say(q)) <= LINE - 2:
                cues.append([p[0], q[-1], f"- {say(p)}\n- {say(q)}"])
                k += 2
                continue
        cues.append([p[0], p[-1], wrap([tokens[x]["w"] for x in p])])
        k += 1
    out = [{"start": t[a][0], "end": t[b][1] + CUE_TAIL, "text": txt} for a, b, txt in cues]
    for i, c in enumerate(out):  # no overlap; at least MIN_CUE long (grow the end first, then the start)
        nxt = out[i + 1]["start"] if i + 1 < len(out) else None
        prev = out[i - 1]["end"] if i else None
        if nxt is not None:
            c["end"] = min(c["end"], nxt)
        if c["end"] - c["start"] < MIN_CUE:
            c["end"] = c["start"] + MIN_CUE if nxt is None else min(nxt, c["start"] + MIN_CUE)
        if c["end"] - c["start"] < MIN_CUE:
            c["start"] = max(prev if prev is not None else -1e9, c["end"] - MIN_CUE)
        c["start"], c["end"] = round(c["start"], 3), round(c["end"], 3)
    return out


def transcribe(model, path: Path, w0: float, w1: float) -> dict:
    """Whisper words (absolute source seconds) and a QUIET-window RMS curve of the source audio [w0, w1]."""
    sr = 16000
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{w0:.4f}", "-to", f"{w1:.4f}", "-i", str(path),
                          "-vn", "-ac", "1", "-ar", str(sr), "-f", "f32le", "pipe:1"], capture_output=True, check=True).stdout
    audio = np.frombuffer(raw, np.float32).copy()
    segs, _ = model.transcribe(audio, language="en", word_timestamps=True, beam_size=5,
                               condition_on_previous_text=False, vad_filter=False)
    words = [{"w": x.word.strip(), "start": round(w0 + x.start, 3), "end": round(w0 + x.end, 3),
              "p": round(x.probability, 3)} for s in segs for x in (s.words or []) if x.word.strip()]
    win, hop = int(QUIET * sr), int(RMS_HOP * sr)
    sq = np.concatenate([[0.0], np.cumsum(audio.astype(np.float64) ** 2)])
    starts = np.arange(0, max(0, len(audio) - win) + 1, hop)
    rms = np.sqrt((sq[starts + win] - sq[starts]) / win)
    return {"w0": w0, "words": words, "rms": [round(float(x), 6) for x in rms]}


def analyse_dialogue(d: dict, tr: dict) -> dict:
    """Alignment of dialogue.text to the transcription: match score, in/out suggestion, TV cues."""
    a, b = float(d["in"]), float(d["out"])
    heard = tr["words"]
    tokens = text_tokens(d["text"])
    hit, score = align(tokens, heard)
    times = [(min(heard[j]["start"] for j in h), max(heard[j]["end"] for j in h)) if h else None for h in hit]
    used = sorted({j for h in hit for j in h})
    res = {"src": d["src"], "in": a, "out": b, "heard": " ".join(h["w"] for h in heard), "match": round(score, 3),
           "words": heard, "suggest": None, "cues": make_cues(tokens, times),
           "missing": [t["w"] for t, h in zip(tokens, hit) if not h]}
    if used:
        f, l = used[0], used[-1]
        s_in = heard[f]["start"] - IN_LEAD
        if f > 0:  # never inside the previous (non-dialogue) word
            s_in = max(s_in, heard[f - 1]["end"])
        target = heard[l]["end"] + OUT_TAIL
        lo, hi = max(heard[l]["end"], target - SNAP), target + SNAP
        if l + 1 < len(heard):  # nor into the next one
            hi = min(hi, heard[l + 1]["start"])
            lo = min(lo, hi)
        s_out = quietest(tr["rms"], tr["w0"], lo, max(lo, hi))
        # acoustic limits of the whole clip (line + its pre/post fades): never into the neighbouring speech, whose
        # whisper word times can be ~0.1 s off (b05: "improve | Aristotle" — the next voice starts 60 ms after the gap)
        limits = {}
        if f > 0:
            limits["start"] = round(speech_edge(tr, heard[f - 1]["end"] - 0.05, heard[f]["start"], -1), 3)
        if l + 1 < len(heard):
            limits["end"] = round(speech_edge(tr, heard[l]["end"], heard[l + 1]["start"] + 0.15, +1), 3)
            s_out = min(s_out, limits["end"] - EDGE_FADE)
        res["suggest"] = {"in": round(max(0.0, s_in), 3), "out": round(s_out, 3)}
        res["limits"] = limits
    return res


def speech_edge(tr: dict, lo: float, hi: float, direction: int) -> float:
    """Edge of the neighbouring speech around the quietest point of [lo, hi]: direction +1 = the next voice's onset
    (first window after the quiet point louder than it by ONSET_DB), -1 = the previous voice's offset. A small margin
    keeps the clip boundary inside the quiet gap."""
    rms, w0 = tr["rms"], tr["w0"]
    q = quietest(rms, w0, lo, hi)
    i = int(round((q - w0 - QUIET / 2) / RMS_HOP))
    i = min(max(i, 0), len(rms) - 1)
    floor = max(rms[i], 1e-6) * 10 ** (ONSET_DB / 20)
    j = i
    while 0 <= j + direction < len(rms) and rms[j + direction] < floor:
        j += direction
    t = w0 + QUIET / 2 + j * RMS_HOP
    return t - EDGE_MARGIN if direction > 0 else t + EDGE_MARGIN


# ---------------------------------------------------------------- main
def main() -> None:
    args = sys.argv[1:]
    if not args or args[0].startswith("-"):
        sys.exit(__doc__)
    ep_file = Path(args[0]).resolve()
    only = {"cuts", "faces", "dialogue"}
    if "--only" in args:
        only = set(args[args.index("--only") + 1].split(","))
        if not only <= {"cuts", "faces", "dialogue"}:
            sys.exit(f"--only: unknown part(s) {sorted(only - {'cuts', 'faces', 'dialogue'})}")
    force = "--force" in args
    ep = json.loads(ep_file.read_text(encoding="utf-8"))
    media = ep_file.parent / ep.get("media_dir", "media")
    out_dir = ROOT / "build" / ep["id"] / "analysis"
    cache_dir = out_dir / "cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    sources = clip_sources(ep)
    missing = [s for s in sources if not (media / s).exists()]
    if missing:
        sys.exit("media not found:\n  " + "\n  ".join(missing))
    t_all = time.time()
    hits = {"cuts": 0, "faces": 0, "dialogue": 0}
    jobs = {}
    detector = None
    with ProcessPoolExecutor(WORKERS) as pool:
        def submit(kind, src, key, fn, *fn_args):
            """Cache hit -> result now; miss -> future in a worker process (stored when collected)."""
            path = cache_path(cache_dir, kind, key)
            if path.exists() and not force:
                hits[kind] += 1
                jobs[(kind, src)] = (json.loads(path.read_text(encoding="utf-8")), None)
            else:
                jobs[(kind, src)] = (pool.submit(fn, *fn_args), path)

        if "cuts" in only:
            # biggest files first so the long compilations don't finish last
            for src in sorted(sources, key=lambda s: -(media / s).stat().st_size):
                submit("cuts", src, {**file_key(media / src), "scene": SCENE, "w": CUT_W}, detect_cuts, str(media / src))
        if "faces" in only:
            tl_path = ROOT / "build" / ep["id"] / "timeline.json"
            if not tl_path.exists():
                sys.exit(f"faces need {tl_path} (run build_essay.py first)")
            detector, model = face_model()
            if detector == "haar":
                print(f"WARNING: {model}; falling back to the OpenCV Haar cascade")
                model = "haar"
            spans = used_spans(ep, json.loads(tl_path.read_text(encoding="utf-8")))
            for src, sp in sorted(spans.items()):
                ranges = sample_grid(sp, cached(cache_dir, "probe", file_key(media / src), force, probe,
                                                media / src)[0][0])
                submit("faces", src, {**file_key(media / src), "ranges": ranges, "det": detector, "step": FACE_STEP,
                                      "fw": FACE_W, "score": FACE_SCORE}, detect_faces, str(media / src), ranges,
                       detector, model)

        dialogue, t_dlg = {}, time.time()
        if "dialogue" in only:
            model = None
            for s in ep["shots"]:
                d = s.get("dialogue")
                if not d:
                    continue
                path = media / d["src"]
                w0 = max(0.0, float(np.floor((float(d["in"]) - WIN_PAD) / WIN_GRID) * WIN_GRID))
                w1 = float(np.ceil((float(d["out"]) + WIN_PAD) / WIN_GRID) * WIN_GRID)
                key = {**file_key(path), "w0": w0, "w1": w1, "model": WHISPER}

                def run(path=path, w0=w0, w1=w1):
                    nonlocal model
                    if model is None:
                        from faster_whisper import WhisperModel
                        model = WhisperModel(WHISPER, device="cpu", compute_type="int8")
                    return transcribe(model, path, w0, w1)

                tr, hit = cached(cache_dir, "whisper", key, force, run)
                dialogue[s["id"]] = analyse_dialogue(d, tr)
                hits["dialogue"] += hit
        t_dlg = time.time() - t_dlg

        results: dict[str, dict] = {"cuts": {}, "faces": {}}
        for (kind, src), (res, path) in jobs.items():
            if path is not None:
                res = res.result()
                path.write_text(json.dumps(res), encoding="utf-8")
            results[kind][src] = res

    write = lambda name, data: (out_dir / name).write_text(json.dumps(data, ensure_ascii=False, indent=1),  # noqa: E731
                                                           encoding="utf-8")
    if "cuts" in only:
        write("cuts.json", results["cuts"])
    if "faces" in only:
        write("faces.json", results["faces"])
    if "dialogue" in only:
        write("dialogue.json", dialogue)

    # ---- report
    if "dialogue" in only:
        print(f"\nDialogue ({len(dialogue)} shots, whisper {WHISPER}, {t_dlg:.1f}s, cache hits {hits['dialogue']}):")
        print(f"  {'shot':7s} match   d_in   d_out  cues  missing")
        for sid, r in dialogue.items():
            sg = r["suggest"]
            di = f"{sg['in'] - r['in']:+.2f}" if sg else "   -"
            do = f"{sg['out'] - r['out']:+.2f}" if sg else "   -"
            print(f"  {sid:7s} {r['match']:.2f}  {di:>6} {do:>6}  {len(r['cues']):4d}  {' '.join(r['missing'])}")
    if "cuts" in only:
        top = sorted(results["cuts"].items(), key=lambda kv: -len(kv[1]["cuts"]))
        print(f"\nHard cuts ({len(top)} files, cache hits {hits['cuts']}); most cuts:")
        for src, r in top[:10]:
            print(f"  {len(r['cuts']):4d} cuts  {r['duration']:7.1f}s  {src}")
        print(f"  files without cuts: {sum(1 for _, r in top if not r['cuts'])}")
    if "faces" in only:
        n = sum(len(r["samples"]) for r in results["faces"].values())
        with_face = sum(1 for r in results["faces"].values() for x in r["samples"] if x["faces"])
        print(f"\nFaces: detector={detector}, {len(results['faces'])} files, {n} samples, {with_face} with a face, "
              f"cache hits {hits['faces']}")
    print(f"\nwritten to {out_dir}  ({time.time() - t_all:.1f}s)")


if __name__ == "__main__":
    main()
