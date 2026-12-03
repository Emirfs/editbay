"""Builds the episode soundtrack and the shared timeline.

The voice-over is generated as ONE continuous take that ends with the opening line repeated, then cut at the
pauses between sentences. The opening scene uses the repeated copy, so the video's last sample flows straight into
its first sample exactly as it was spoken. Everything is mixed into a circular buffer of length T: any tail that
runs past the end wraps to the start, so the soundtrack loops without a seam.

Usage: python tools/build_audio.py episodes/<id>/episode.json
Outputs: build/<id>/audio.wav, build/<id>/timeline.json
"""
import json
import math
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.ndimage import minimum_filter1d, uniform_filter1d
from scipy.signal import butter, sosfilt

sys.path.insert(0, str(Path(__file__).parent))
import compose_music  # noqa: E402
import eleven  # noqa: E402

SR = 48000
from workspace_root import ROOT  # noqa: E402
WORD_RE = re.compile(r"\w+(?:['’]\w+)*")


def db(x: float) -> float:
    return 10 ** (x / 20)


def decode(src) -> np.ndarray:
    """Any audio (path or bytes) -> float32 stereo (n, 2) at SR."""
    args = ["ffmpeg", "-v", "error", "-i", "pipe:0" if isinstance(src, bytes) else str(src),
            "-f", "f32le", "-ac", "2", "-ar", str(SR), "pipe:1"]
    out = subprocess.run(args, input=src if isinstance(src, bytes) else None, capture_output=True, check=True).stdout
    return np.frombuffer(out, dtype=np.float32).reshape(-1, 2).copy()


def fold(word: str) -> str:
    return word.replace("I", "ı").replace("İ", "i").lower()


# ---------------------------------------------------------------- voice-over

def voice_take(ep: dict):
    lines = [s.get("tts", s["vo"]) for s in ep["scenes"]]
    lines.append(lines[0])  # repeated opening line: the loop junction is spoken, not edited
    text = " ".join(lines)
    v = ep["voice"]
    mp3, al = eleven.tts_with_timestamps(text, v["voice_id"], v["model_id"], v["settings"], v.get("seed"))
    chars, cs, ce = al["characters"], al["character_start_times_seconds"], al["character_end_times_seconds"]
    if "".join(chars) != text:
        raise RuntimeError("alignment text does not match request text")
    audio = decode(mp3)

    spans, pos = [], 0
    for line in lines:
        spans.append((pos, pos + len(line)))
        pos += len(line) + 1

    parsed = []  # per line: word timings in the take
    for (a, b) in spans:
        parsed.append([{"w": m.group(0), "start": cs[a + m.start()], "end": ce[a + m.end() - 1]}
                       for m in WORD_RE.finditer(text[a:b])])
    return audio, parsed


def check_vo(ep: dict, vo: np.ndarray):
    """Transcribes the finished voice-over and fails on any word the script doesn't contain (fillers, skips).
    Same-length substitutions with near-identical spelling are STT noise (e.g. 'Pabuçu'), not voice errors."""
    import difflib
    import io
    buf = io.BytesIO()
    sf.write(buf, vo, SR, format="WAV", subtype="PCM_16")
    heard = [fold(w) for w in WORD_RE.findall(eleven.transcribe(buf.getvalue()))]
    problems = None
    for key in ("vo", "tts"):
        want = [fold(w) for s in ep["scenes"] for w in WORD_RE.findall(s.get(key, s["vo"]))]
        bad = []
        for op, a0, a1, b0, b1 in difflib.SequenceMatcher(a=want, b=heard, autojunk=False).get_opcodes():
            close = op == "replace" and a1 - a0 == b1 - b0 and all(
                difflib.SequenceMatcher(a=x, b=y).ratio() >= 0.7 for x, y in zip(want[a0:a1], heard[b0:b1]))
            if op != "equal" and not close:
                bad.append(f"{op}: script {want[a0:a1]} / heard {heard[b0:b1]}")
        if not bad:
            return
        problems = problems or bad
    raise RuntimeError("voice-over deviates from script (change voice.seed to re-roll):\n  " + "\n  ".join(problems))


def line_clip(audio: np.ndarray, words: list, lead=0.06, tail=0.15, cap=0.18):
    """Cut one spoken line out of the take, shortening every pause longer than `cap` (pace) and trimming silence
    at both ends. Returns the clip and its word timings relative to the clip start."""
    t0, t1 = max(0.0, words[0]["start"] - lead), min(len(audio) / SR, words[-1]["end"] + tail)
    keep, cur = [], t0
    for w, nxt in zip(words, words[1:]):
        if nxt["start"] - w["end"] > cap:
            keep.append((cur, w["end"] + cap / 2))
            cur = nxt["start"] - cap / 2
    keep.append((cur, t1))
    fade = int(0.006 * SR)
    parts = []
    for a, b in keep:
        p = audio[int(a * SR):int(b * SR)].copy()
        p[:fade] *= np.linspace(0, 1, fade)[:, None]
        p[-fade:] *= np.linspace(1, 0, fade)[:, None]
        parts.append(p)

    def remap(t):
        out = 0.0
        for a, b in keep:
            if t <= b:
                return out + max(0.0, t - a)
            out += b - a
        return out

    rel = [{"w": w["w"], "start": remap(w["start"]), "end": remap(w["end"])} for w in words]
    return np.concatenate(parts), rel


# ---------------------------------------------------------------- timeline

def resolve(anchor: dict, scene: dict, events: dict) -> float:
    off = anchor.get("offset", 0.0)
    if "t" in anchor:
        return scene["start"] + anchor["t"] + off
    if "from_end" in anchor:
        return scene["end"] + anchor["from_end"] + off
    if "event" in anchor:
        return events[anchor["event"]] + off
    target = fold(anchor["word"])
    for w in scene["words"]:
        if fold(w["w"]) == target:
            return w["end" if anchor.get("edge") == "end" else "start"] + off
    raise KeyError(f"word '{anchor['word']}' not in scene {scene['id']}")


def caption_words(text: str, spoken: list) -> list:
    """Written words of the script line, timed by the spoken words. Where the spoken form differs ("1200'ler"
    read as "bin iki yüzler"), the written words share the spoken span evenly."""
    import difflib
    shown = WORD_RE.findall(text)
    sm = difflib.SequenceMatcher(a=[fold(w) for w in shown], b=[fold(w["w"]) for w in spoken], autojunk=False)
    out = []
    for _, a0, a1, b0, b1 in sm.get_opcodes():
        if a1 == a0:
            continue
        if b1 > b0:
            t0, t1 = spoken[b0]["start"], spoken[b1 - 1]["end"]
        else:  # written but not spoken: squeeze in right after the previous word
            t0 = out[-1]["end"] if out else spoken[0]["start"]
            t1 = t0 + 0.2
        step = (t1 - t0) / (a1 - a0)
        out += [{"w": shown[a0 + i], "start": round(t0 + i * step, 4), "end": round(t0 + (i + 1) * step, 4)}
                for i in range(a1 - a0)]
    return out


def build_timeline(ep: dict, audio: np.ndarray, parsed: list):
    n = len(ep["scenes"])
    source = [n] + list(range(1, n))  # the opening uses the repeated copy spoken right after the last line
    clips = [line_clip(audio, parsed[source[k]]) for k in range(n)]

    durations = [max(s["nominal"], len(clips[k][0]) / SR) for k, s in enumerate(ep["scenes"])]
    fps = ep["fps"]
    frames = math.ceil(sum(durations) * fps - 1e-9)
    total = frames / fps
    durations[-1] += total - sum(durations)  # absorb frame rounding before the end-aligned last line

    scenes, t = [], 0.0
    for k, s in enumerate(ep["scenes"]):
        start, end = t, t + durations[k]
        clip, rel = clips[k]
        place = (total - len(clip) / SR) if k == n - 1 else start  # last line ends exactly at T
        words = [{"w": w["w"], "start": round(w["start"] + place, 4), "end": round(w["end"] + place, 4)} for w in rel]
        scenes.append({"id": s["id"], "start": round(start, 4), "end": round(end, 4), "vo": s["vo"],
                       "words": words, "captions": caption_words(s["vo"], words), "_clip": (clip, place)})
        t = end
    for sc in scenes:
        evs = {}
        for name, anchor in ep.get("events", {}).get(sc["id"], {}).items():
            evs[name] = round(resolve(anchor, sc, evs), 4)
        sc["events"] = evs
    return scenes, total, frames


# ---------------------------------------------------------------- mixing

class Bus:
    """Circular stereo buffer: writes past the end wrap to the start."""

    def __init__(self, length: int):
        self.buf = np.zeros((length, 2), np.float32)

    def add(self, clip: np.ndarray, at: float, wrap: bool = True):
        n, start = len(self.buf), int(round(at * SR)) % len(self.buf)
        idx = np.arange(start, start + len(clip))
        if not wrap:
            keep = idx < n
            idx, clip = idx[keep], clip[keep]
        np.add.at(self.buf, idx % n, clip)


def fades(clip: np.ndarray, fin: float, fout: float) -> np.ndarray:
    clip = clip.copy()
    m = min(len(clip), int(fin * SR))
    if m > 0:
        clip[:m] *= (np.sin(np.linspace(0, np.pi / 2, m)) ** 2)[:, None]
    m = min(len(clip), int(fout * SR))
    if m > 0:
        clip[-m:] *= (np.cos(np.linspace(0, np.pi / 2, m)) ** 2)[:, None]
    return clip


def fit(clip: np.ndarray, seconds: float) -> np.ndarray:
    """Trim or crossfade-tile a clip to an exact length."""
    need = int(seconds * SR)
    if len(clip) >= need:
        return clip[:need]
    xf = min(int(0.5 * SR), len(clip) // 4)
    out = clip.copy()
    while len(out) < need:
        r = np.linspace(0, 1, xf)[:, None]
        out = np.concatenate([out[:-xf], out[-xf:] * (1 - r) + clip[:xf] * r, clip[xf:]])
    return out[:need]


def trim_onset(clip: np.ndarray, thresh: float = 0.02) -> np.ndarray:
    hit = np.flatnonzero(np.abs(clip).max(axis=1) > thresh * np.abs(clip).max())
    return clip[max(0, hit[0] - int(0.002 * SR)):] if len(hit) else clip


def resample(clip: np.ndarray, ratio: float) -> np.ndarray:
    n = int(len(clip) / ratio)
    x = np.linspace(0, len(clip) - 1, n)
    return np.stack([np.interp(x, np.arange(len(clip)), clip[:, c]) for c in range(2)], axis=1).astype(np.float32)


def loudness(path: Path) -> float:
    err = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(path), "-af", "ebur128", "-f", "null", "-"],
                         capture_output=True, text=True).stderr
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", err)[-1])


def lufs(x: np.ndarray) -> float:
    """Integrated loudness of a float array at SR, piped to ffmpeg (no temp file: OneDrive locks fresh files)."""
    x = np.ascontiguousarray(x, dtype=np.float32)
    channels = 1 if x.ndim == 1 else x.shape[1]
    err = subprocess.run(["ffmpeg", "-hide_banner", "-f", "f32le", "-ar", str(SR), "-ac", str(channels), "-i", "pipe:0",
                          "-af", "ebur128", "-f", "null", "-"], input=x.tobytes(), capture_output=True).stderr
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", err.decode("utf-8", "replace"))[-1])


def limit_gain(x: np.ndarray, ceiling: float) -> np.ndarray:
    """Per-sample gain (<= 1) of the look-ahead peak limiter."""
    look = int(0.005 * SR)
    need = np.minimum(1.0, ceiling / np.maximum(np.abs(x).max(axis=1), 1e-9))
    return uniform_filter1d(minimum_filter1d(need, 2 * look + 1, mode="wrap"), 2 * look + 1, mode="wrap")


def limit(x: np.ndarray, ceiling: float) -> np.ndarray:
    return x * limit_gain(x, ceiling)[:, None]


def main(ep_path: str):
    ep_file = Path(ep_path).resolve()
    ep = json.loads(ep_file.read_text(encoding="utf-8"))
    out_dir = ROOT / "build" / ep["id"]
    out_dir.mkdir(parents=True, exist_ok=True)

    take, parsed = voice_take(ep)
    scenes, total, frames = build_timeline(ep, take, parsed)
    length = frames * SR // ep["fps"]
    by_id = {s["id"]: s for s in scenes}

    vo = Bus(length)
    for sc in scenes:
        clip, place = sc.pop("_clip")
        vo.add(clip, place)
    check_vo(ep, vo.buf)

    sfx = {s["id"]: trim_onset(decode(eleven.sound_effect(s["prompt"], s["duration"], s.get("loop", False))))
           for s in ep["sfx"]}

    fx = Bus(length)
    for cue in ep["cues"]:
        sc = by_id[cue["scene"]]
        at = resolve(cue["at"], sc, sc["events"])
        clip = sfx[cue["sfx"]]
        if cue.get("until_scene_end"):
            f = cue.get("fade", 0.3)
            clip = fades(fit(clip, sc["end"] + f - at), f, f)
        if "lowpass" in cue:  # far away / behind walls: only the low end carries
            clip = sosfilt(butter(2, cue["lowpass"], "lowpass", fs=SR, output="sos"), clip, axis=0)
        fx.add(clip * db(cue["gain_db"]), at)

    # Drum roll: accelerating, crescendoing hits that stop dead just before T; the opening hit is the downbeat.
    roll = ep["drum_roll"]
    sc = by_id[roll["scene"]]
    hit = sfx[roll["sfx"]]
    times, dt, t = [], 0.07, total - 0.25
    while t > sc["start"] + 0.3:
        times.append(t)
        t -= dt
        dt = min(dt * 1.09, 0.6)
    drums = Bus(length)
    rng = np.random.default_rng(7)
    for t in times:
        p = (t - times[-1]) / max(1e-6, times[0] - times[-1])
        clip = resample(hit, 1 + rng.uniform(-0.03, 0.03) + 0.06 * p)
        drums.add(clip * db(roll["gain_db"] - 14 * (1 - p)), t, wrap=False)
    cut = int((total - 0.24) * SR)
    drums.buf[cut:] = 0  # "kesiliyor": hard stop, no tail into the loop
    drums.buf[cut - int(0.008 * SR):cut] *= np.linspace(1, 0, int(0.008 * SR))[:, None]

    # Music: composed against the timeline, set a fixed distance below the voice by measured loudness, then
    # ducked further while the narrator speaks.
    mus = ep["music"]
    music = np.zeros((length, 2), np.float32)
    score = compose_music.compose(scenes, total, mus["moods"])
    music[:min(length, len(score))] = score[:length]
    vo_mix = vo.buf * (0.5 / max(1e-6, np.abs(vo.buf).max()))
    music *= db(lufs(vo_mix) + mus["rel_db"] - lufs(music))
    env = uniform_filter1d(np.abs(vo.buf).max(axis=1), int(0.25 * SR), mode="wrap")
    duck = 1 - (1 - db(mus["duck_db"])) * np.clip(env / (0.3 * env.max()), 0, 1)
    music *= duck[:, None]

    mix = vo_mix + fx.buf + drums.buf + music
    gain = db(-14.0 - lufs(mix))
    final = limit(mix * gain, db(-1.5))
    sf.write(out_dir / "audio.wav", final, SR, subtype="PCM_24")

    timeline = {"id": ep["id"], "title": ep["title"], "kicker": ep.get("kicker"), "fps": ep["fps"], "width": ep["width"],
                "height": ep["height"], "duration": total, "frames": frames, "scenes": scenes}
    (out_dir / "timeline.json").write_text(json.dumps(timeline, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"T={total:.3f}s frames={frames} LUFS={loudness(out_dir / 'audio.wav'):.1f}")
    for s in scenes:
        print(f"  {s['id']:8s} {s['start']:6.2f}-{s['end']:6.2f}  {s['events']}")


if __name__ == "__main__":
    main(sys.argv[1])
