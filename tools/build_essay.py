"""Video essay build: narration (Kokoro or ElevenLabs) + timeline + subtitles.

Voice engine `episode.json` > `voice.engine`:
  "kokoro":     every sentence is voiced separately (cache: cache/kokoro/). 0.35 s goes between sentences.
  "elevenlabs": {"voice_id", "model_id" (default eleven_v4), "settings", "seed"}. Every chunk between `[pause:N]`
                tags is voiced in one request (natural intonation); sentence times come from ElevenLabs' character
                alignment. Cache: cache/eleven/ (the same text never costs credits twice; only changed chunks are redone).
`[pause:N]` tags are replaced by N s of silence. Shot boundaries follow the rule of the documentary pipeline:
start -> lead (silence) -> narration -> hold (silence) -> next shot.

Credit estimate (sends no request): python -X utf8 tools/build_essay.py <episode.json> --cost
  ElevenLabs voices 1 character = 1 credit (eleven_v4 / v3 / multilingual_v2; Flash models 0.5).
  Report: total characters, characters not in the cache (to be spent), the longest chunks.
Build without spending credits: `--offline` -> if even one ElevenLabs chunk is not cached, stops without producing
  anything (dialogue/music included) and prints the list of uncached chunks; in this mode no request reaches the API.
  No effect with the Kokoro engine.
Shots with a `"placeholder"` field (stand-in sentences written in place of the author's own story): with the
  ElevenLabs engine, if such a shot has an uncached chunk nothing is produced; use Kokoro for drafts.

Effects: `sfx` = "boom" | "keys" | "sting".

Show dialogue: a shot with `"vo": ""` + `"dialogue": {"src": "show/x.mp4", "in": 12.3, "out": 15.1, "text": "...",
  "speaker": "Chidi", "gain_db": 0, "pre": 0.3, "post": 0.4, "cues": [...]}` has no TTS. J-cut: the source audio
  [in-pre, out+post] is extracted with ffmpeg (clamped to the file); a soft raised-cosine fade rises over pre and
  falls over post. Loudness (LUFS) is measured on the [in, out] core only and matched to the narration. The shot's
  audio span (vo_start..vo_end) is the whole padded clip: shot length = lead + pre + dialogue + post + hold. In
  timeline.json the dialogue shot carries `"dialogue": {"src_in": in - actual pre, "line_start": video time of in,
  "line_end": video time of out}` (plus `cues` in video time when present); video_t = vo_start + (source_t - src_in).
  A negative `lead` slides the padding under the previous shot; a clash with the previous narration warns, falling
  before the start of the video is an error.
  Under dialogue the music ducks DLG_DUCK (12 dB) below its gap level: it starts to fall softly DLG_LEAD (0.5) s
  before vo_start, bottoms out at line_start, rises after line_end and is back by vo_end + DLG_TAIL (0.8) s.
  `cues` = [{"start", "end", "text"}] (absolute seconds of the SOURCE file; tools/analyze.py suggests them in
  dialogue.json): when present the SRT converts them to video time (no "Speaker:" prefix; a "/" in the text is a
  speaker change and each speaker line starts with "- "; a long single-speaker line is split into 2 lines of <= 42
  characters). Otherwise the SRT gets "Speaker: text". Warns when [in, out] is longer than 3 s (fair use).
Word times: in timeline.json every voiced shot has `words` = [{"w", "start", "end"}] (video time). With ElevenLabs
  from the character alignment, with Kokoro and dialogue estimated from letter counts. The render's `kinetic` text
  uses them.

Music (optional): top-level `music` = list of cues; tracks come from music/tracks.json.
  {"track": id, "from": {"shot": "s010", "edge": "start"|"end", "offset": 0}, "to": {...} | "end",
   "in": start second in the track, "loop_at": loop point (default 0), "gain_db": 0, "fade_in": 0.4, "fade_out": 1.5}
  Level: while the narration speaks the music sits ~20 LU below it, in gaps of >= 0.7 s ~9 LU below (attack 0.35 s,
  release 1.0 s). On `"key": true` shots the music drops to -30 dB from vo_start-1.0 s to vo_end+1.5 s, then
  returns over 1.5 s. If a track runs out it loops from loop_at with a 2 s equal-power crossfade (prints a warning).
  `"outro": {"fade": N, "lift": 1.2, "hold": 1.5}`: the video ends N s after the last word (instead of `tail`).
  After the last word the music rises softly to its gap level over `lift` s, stays there for `hold` s, then the cue
  running to the end fades to silence on the last frame over the remaining N-lift-hold s with an equal-power curve.
  Report: build/<id>/music_report.txt

Usage (from the repository folder; EDITBAY_ROOT=<folder> for another workspace):
  python -X utf8 tools/build_essay.py videos/<folder>/episode.json [--cost] [--offline]
Output:   build/<id>/audio.wav, build/<id>/timeline.json, build/<id>/narration.json, out/<id>.srt,
          build/<id>/peaks.json = {"rate": 100, "duration": s, "tracks": {"vo", "dlg", "music", "fx"}}: the largest
          |sample| of every layer in 1/100 s slices, at the final mix scale (after loudness + limiter gain and music
          ducking), integers 0..255 (255 = 0 dBFS). For the editor's waveform.
"""
import functools
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

sys.path.insert(0, str(Path(__file__).resolve().parent))  # build_audio, build_documentary, eleven, workspace_root live here
from build_audio import SR, db, decode, limit_gain, loudness, lufs  # noqa: E402
from build_documentary import add, boom, build_timeline, key_click, srt_time, subtitle_cues  # noqa: E402
from workspace_root import ROOT  # noqa: E402

CACHE = ROOT / "cache" / "kokoro"
MUSIC_LIB = ROOT / "music"
KOKORO_SR = 24000
SENT_GAP = 0.35
PAUSE = re.compile(r"\[pause:([\d.]+)\]")
SENT = re.compile(r"(?<=[.!?…])\s+(?=[A-Z\"'])")


def pieces(vo: str) -> list[tuple[str, float]]:
    """VO -> [(sentence, silence after)], honouring [pause:N] (a pause replaces the normal sentence gap)."""
    out: list[tuple[str, float]] = []
    lead = 0.0
    explicit = set()  # indexes in `out` whose gap came from a [pause:N] tag
    for i, part in enumerate(PAUSE.split(vo)):
        if i % 2:  # odd parts of re.split are the captured pause durations
            if out:
                out[-1] = (out[-1][0], float(part))
                explicit.add(len(out) - 1)
            else:
                lead += float(part)
            continue
        for s in SENT.split(part.strip()):
            if s.strip():
                out.append((s.strip(), SENT_GAP))
    if out and len(out) - 1 not in explicit:
        out[-1] = (out[-1][0], 0.0)
    return ([("", lead)] if lead else []) + out


def chunks(vo: str) -> list[tuple[str, float]]:
    """VO -> [(text between [pause:N] tags, silence after)]; a leading pause becomes ("", N)."""
    out: list[tuple[str, float]] = []
    for i, part in enumerate(PAUSE.split(vo)):
        if i % 2:
            if out:
                out[-1] = (out[-1][0], float(part))
            else:
                out.append(("", float(part)))
        elif part.strip():
            out.append((" ".join(part.split()), 0.0))
    return out


ELEVEN_CREDITS = {"eleven_flash_v2_5": 0.5, "eleven_flash_v2": 0.5, "eleven_turbo_v2_5": 0.5, "eleven_turbo_v2": 0.5}


class Eleven:
    """ElevenLabs TTS, one request per [pause]-delimited chunk, cached on disk by tools/eleven.py."""

    def __init__(self, voice: dict, offline: bool = False):
        if not voice.get("voice_id"):
            raise ValueError("voice.engine 'elevenlabs' needs voice.voice_id")
        self.voice_id = voice["voice_id"]
        self.model_id = voice.get("model_id", "eleven_v4")
        settings = voice.get("settings", {"stability": 0.5, "similarity_boost": 0.75, "style": 0.0,
                                          "use_speaker_boost": True, "speed": 1.0})
        # numbers as floats: the cache key hashes the settings as JSON, and a JSON writer that spells 0.0 as 0
        # (e.g. the editor) must not turn every cached chunk into a miss (= credits)
        self.settings = {k: float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else v
                         for k, v in settings.items()}
        self.seed = voice.get("seed")
        self.rate = ELEVEN_CREDITS.get(self.model_id, 1.0)
        self.offline = offline  # never call the API (main() checks the whole episode first; this is the last guard)

    def cached(self, text: str) -> bool:
        import eleven
        payload = {"text": text, "voice_id": self.voice_id, "model_id": self.model_id, "voice_settings": self.settings,
                   "output_format": "mp3_44100_128", "seed": self.seed}
        return eleven._cache_path("tts", payload, "json").exists()

    def chunk(self, text: str) -> tuple[np.ndarray, list[dict], list[dict]]:
        """Chunk -> (mono float32 at SR, sentences and words with start/end seconds inside the trimmed audio)."""
        import eleven
        if self.offline and not self.cached(text):
            raise RuntimeError(f"--offline: chunk not in cache/eleven: {text!r}")
        mp3, al = eleven.tts_with_timestamps(text, self.voice_id, self.model_id, self.settings, self.seed)
        audio = decode(mp3).mean(axis=1).astype(np.float32)
        hit = np.flatnonzero(np.abs(audio) > 0.01 * max(1e-9, np.abs(audio).max()))
        a = max(0, hit[0] - int(0.02 * SR)) if len(hit) else 0
        b = min(len(audio), hit[-1] + int(0.08 * SR)) if len(hit) else len(audio)
        y = audio[a:b].copy()
        f = int(0.005 * SR)
        y[:f] *= np.linspace(0, 1, f)
        y[-f:] *= np.linspace(1, 0, f)
        chars, t0s, t1s = al["characters"], al["character_start_times_seconds"], al["character_end_times_seconds"]
        spoken = "".join(chars)
        off, dur = a / SR, len(y) / SR
        at = lambda x: float(min(dur, max(0.0, x - off)))  # noqa: E731
        sents, pos = [], 0
        for s in SENT.split(text):
            s = s.strip()
            k = spoken.find(s, pos)
            if k < 0:
                raise RuntimeError(f"ElevenLabs alignment does not contain sentence {s!r}")
            pos = k + len(s)
            sents.append({"text": s, "start": at(t0s[k]), "end": at(t1s[pos - 1])})
        # words = runs of non-space characters, timed by their first and last character
        words = [{"w": m.group(), "start": at(t0s[m.start()]), "end": at(t1s[m.end() - 1])}
                 for m in re.finditer(r"\S+", spoken)]
        return y, sents, words


def estimate_words(text: str, start: float, end: float) -> list[dict]:
    """Word timings spread over [start, end] by letter count (Kokoro gives no alignment)."""
    toks = text.split()
    if not toks:
        return []
    weight = [len(re.sub(r"[^\w']", "", w)) + 1.0 for w in toks]
    scale, t, out = (end - start) / sum(weight), start, []
    for w, k in zip(toks, weight):
        out.append({"w": w, "start": t, "end": t + k * scale})
        t += k * scale
    return out


def narrate_eleven(tts: Eleven, vo: str) -> tuple[np.ndarray, list[dict], list[dict]]:
    parts, sents, words, t = [], [], [], 0.0
    for text, gap in chunks(vo):
        if text:
            a, ss, ws = tts.chunk(text)
            sents += [{"text": x["text"], "start": t + x["start"], "end": t + x["end"]} for x in ss]
            words += [{"w": x["w"], "start": t + x["start"], "end": t + x["end"]} for x in ws]
            parts.append(a)
            t += len(a) / SR
        parts.append(np.zeros(int(gap * SR), np.float32))
        t += gap
    mono = np.concatenate(parts) if parts else np.zeros(1, np.float32)
    return np.stack([mono, mono], axis=1), sents, words


def cost_report(ep: dict) -> None:
    """Characters (= credits) the ElevenLabs narration needs; no API calls."""
    voice = ep["voice"]
    texts = [(s["id"], t) for s in ep["shots"] if s.get("vo") for t, _ in chunks(s["vo"]) if t]
    total = sum(len(t) for _, t in texts)
    print(f"chunks={len(texts)} characters={total}")
    if voice.get("engine") == "elevenlabs" and voice.get("voice_id"):
        tts = Eleven(voice)
        todo = sum(len(t) for _, t in texts if not tts.cached(t))
        print(f"model={tts.model_id} credits/char={tts.rate}  total credits={total * tts.rate:.0f}  "
              f"not cached yet (will be spent)={todo * tts.rate:.0f}")
    else:
        print(f"(engine is {voice.get('engine')!r}; with eleven_v4 this is {total} credits, with a Flash model {total / 2:.0f})")
    for sid, t in sorted(texts, key=lambda x: -len(x[1]))[:5]:
        print(f"  {sid}: {len(t)} chars")


class Kokoro:
    def __init__(self, voice: dict):
        self.voice, self.speed = voice["voice"], voice.get("speed", 1.0)
        self.pipe = None

    def _pipe(self):
        if self.pipe is None:
            from kokoro import KPipeline
            from loguru import logger

            def guard(message):
                msg = message.record["message"]
                if "EspeakFallback not Enabled" in msg or "Language mismatch" in msg:
                    raise RuntimeError(msg)

            logger.add(guard, level="WARNING", catch=False)
            self.pipe = KPipeline(lang_code=self.voice[0], repo_id="hexgrad/Kokoro-82M")
        return self.pipe

    def say(self, text: str) -> np.ndarray:
        """One sentence -> mono float32 at SR, cached by text + voice + speed."""
        CACHE.mkdir(parents=True, exist_ok=True)
        key = json.dumps([text, self.voice, self.speed], ensure_ascii=False)
        p = CACHE / f"{hashlib.sha256(key.encode()).hexdigest()[:16]}.wav"
        if not p.exists():
            res = list(self._pipe()(text, voice=self.voice, speed=self.speed, split_pattern=None))
            if not res:
                raise RuntimeError(f"Kokoro returned no audio for: {text!r}")
            sf.write(p, np.concatenate([r.audio.numpy() for r in res]), KOKORO_SR)
        audio, sr = sf.read(p, dtype="float32")
        return trim(resample_poly(audio, SR, sr).astype(np.float32))


def trim(x: np.ndarray, thresh: float = 0.01) -> np.ndarray:
    hit = np.flatnonzero(np.abs(x) > thresh * max(1e-9, np.abs(x).max()))
    if not len(hit):
        return x
    a, b = max(0, hit[0] - int(0.02 * SR)), min(len(x), hit[-1] + int(0.08 * SR))
    y = x[a:b].copy()
    f = int(0.005 * SR)
    y[:f] *= np.linspace(0, 1, f)
    y[-f:] *= np.linspace(1, 0, f)
    return y


def narrate(tts: Kokoro, vo: str) -> tuple[np.ndarray, list[dict], list[dict]]:
    """Shot narration (stereo) + per-sentence and (estimated) per-word offsets inside it."""
    parts, sents, words, t = [], [], [], 0.0
    for text, gap in pieces(vo):
        if text:
            a = tts.say(text)
            sents.append({"text": text, "start": t, "end": t + len(a) / SR})
            words += estimate_words(text, t, t + len(a) / SR)
            parts.append(a)
            t += len(a) / SR
        parts.append(np.zeros(int(gap * SR), np.float32))
        t += gap
    mono = np.concatenate(parts) if parts else np.zeros(1, np.float32)
    return np.stack([mono, mono], axis=1), sents, words


# ---------------------------------------------------------------- show dialogue
DLG_PRE, DLG_POST = 0.3, 0.4  # default J-cut padding before `in` / after `out` (s), faded in / out
DLG_EDGE = 0.005  # click guard when the padding is clamped to 0 by the file edge (s)
DLG_MAX = 3.0      # fair use: original audio at most ~3 s per cut
SUB_LINE = 42      # TV subtitle line length (characters) for dialogue cues


@functools.lru_cache(maxsize=None)
def media_duration(path: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                         capture_output=True, text=True, check=True).stdout
    return float(out.strip())


def validate_dialogue(ep: dict, media: Path) -> None:
    """Fails before any synthesis on malformed `dialogue` shots."""
    errors = []
    for s in ep["shots"]:
        d = s.get("dialogue")
        if d is None:
            continue
        sid = s["id"]
        if s.get("vo"):
            errors.append(f"{sid}: a dialogue shot has no narration (vo must be empty)")
        missing = [k for k in ("src", "in", "out", "text") if d.get(k) in (None, "")]
        if missing:
            errors.append(f"{sid}: dialogue needs {', '.join(missing)}")
            continue
        f = media / d["src"]
        if not f.exists():
            errors.append(f"{sid}: dialogue file not found: {f}")
            continue
        for k in ("pre", "post"):
            v = d.get(k)
            if v is not None and (not isinstance(v, (int, float)) or v < 0):
                errors.append(f"{sid}: dialogue.{k} must be a number >= 0 (got {v!r})")
        a, b = float(d["in"]), float(d["out"])
        if a < 0 or b - a < 0.5:
            errors.append(f"{sid}: dialogue range {a:.2f}-{b:.2f}s must start >= 0 and last >= 0.5 s")
        elif b > media_duration(f) + 1e-3:
            errors.append(f"{sid}: dialogue out {b:.2f}s is past the end of {d['src']} ({media_duration(f):.2f}s)")
        elif b - a > DLG_MAX:
            print(f"WARNING: {sid}: dialogue {b - a:.2f}s > {DLG_MAX:.0f}s (fair use rule 16: keep original audio short)")
        cues = d.get("cues")
        if cues is not None:
            if not isinstance(cues, list) or not cues:
                errors.append(f"{sid}: dialogue.cues must be a non-empty list")
                continue
            lo, hi = a - float(d.get("pre", DLG_PRE)), b + float(d.get("post", DLG_POST))
            prev = -1.0
            for k, c in enumerate(cues):
                if not isinstance(c, dict) or not str(c.get("text", "")).strip() \
                        or not isinstance(c.get("start"), (int, float)) or not isinstance(c.get("end"), (int, float)):
                    errors.append(f"{sid}: dialogue.cues[{k}] needs numeric start/end and text")
                elif c["end"] <= c["start"] or c["start"] < prev - 1e-6:
                    errors.append(f"{sid}: dialogue.cues[{k}] {c['start']}-{c['end']}s must be non-empty and in order")
                else:
                    if c["start"] < lo - 1e-3 or c["end"] > hi + 1e-3:
                        print(f"WARNING: {sid}: dialogue.cues[{k}] {c['start']:.2f}-{c['end']:.2f}s lies outside the "
                              f"padded clip {lo:.2f}-{hi:.2f}s (clamped)")
                    prev = c["end"]
    if errors:
        raise ValueError("invalid dialogue shots:\n  " + "\n  ".join(errors))


def raised_cosine(n: int, rising: bool) -> np.ndarray:
    x = (np.arange(n) + 0.5) / max(n, 1)
    y = 0.5 - 0.5 * np.cos(np.pi * x)
    return (y if rising else y[::-1]).astype(np.float32)


def dialogue_clip(d: dict, media: Path) -> tuple[np.ndarray, float, int, int]:
    """The show's own audio for [in - pre, out + post] of the source file (clamped to the file), stereo at SR, faded in
    over the pre part and out over the post part. Returns (audio, actual pre s, core start sample, core end sample);
    the core [in, out] is audio[core start:core end]."""
    f = media / d["src"]
    a, b = float(d["in"]), float(d["out"])
    pre = min(float(d.get("pre", DLG_PRE)), a)
    post = min(float(d.get("post", DLG_POST)), max(0.0, media_duration(f) - b))
    out = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{a - pre:.4f}", "-to", f"{b + post:.4f}",
                          "-i", str(f), "-vn", "-f", "f32le", "-ac", "2", "-ar", str(SR), "pipe:1"],
                         capture_output=True, check=True).stdout
    x = np.frombuffer(out, dtype=np.float32).reshape(-1, 2).copy()
    if not len(x):
        raise RuntimeError(f"no audio decoded from {d['src']} {a - pre}-{b + post}s")
    i0 = min(len(x), int(round(pre * SR)))
    i1 = min(len(x), int(round((pre + b - a) * SR)))
    edge = int(DLG_EDGE * SR)
    fi, fo = max(i0, edge), max(len(x) - i1, edge)
    x[:fi] *= raised_cosine(fi, True)[:, None]
    x[len(x) - fo:] *= raised_cosine(fo, False)[:, None]
    return x, pre, i0, i1


def wrap_line(text: str, width: int = SUB_LINE) -> str:
    """One subtitle text -> at most 2 lines, broken at the space that best balances them (TV style)."""
    text = " ".join(text.split())
    spaces = [i for i, ch in enumerate(text) if ch == " "]
    if len(text) <= width or not spaces:
        return text
    k = min(spaces, key=lambda i: (max(i, len(text) - i - 1) > width, abs(len(text) - 2 * i - 1)))
    return f"{text[:k]}\n{text[k + 1:]}"


def cue_display(text: str) -> str:
    """Cue text as shown: explicit line breaks are kept; " / " (speaker change) -> one "- " line per speaker;
    otherwise wrapped into <= 2 lines of SUB_LINE characters."""
    if "\n" in text:
        return "\n".join(line.strip() for line in text.strip().splitlines() if line.strip())
    parts = [p for p in re.split(r"\s+/\s+", text.strip()) if p]
    if len(parts) > 1:
        return "\n".join(f"- {p}" for p in parts)
    return wrap_line(text)


def sting() -> np.ndarray:
    """Low, short hit for the cold open (deep, no metallic ring)."""
    n = int(1.6 * SR)
    t = np.arange(n) / SR
    body = np.sin(2 * np.pi * 48 * t) * np.exp(-t / 0.35) + 0.4 * np.sin(2 * np.pi * 72 * t) * np.exp(-t / 0.2)
    x = (body * 0.9).astype(np.float32)
    return np.stack([x, x], axis=1)


# ---------------------------------------------------------------- music
SPEECH_DB, GAP_DB, KEY_DB = -20.0, -9.0, -30.0  # music level vs narration (LU); key dip vs gap level
ATTACK, RELEASE, MIN_GAP = 0.35, 1.0, 0.7
KEY_PRE, KEY_POST, KEY_RETURN = 1.0, 1.5, 1.5
XFADE = 2.0
ENV_RATE = 100  # gain envelope frames per second
# music under show dialogue: dB below the gap level; starts falling DLG_LEAD s before the padded clip (vo_start) and
# reaches the floor when the line starts; rises after the line ends and is back DLG_TAIL s after the clip (vo_end)
DLG_DUCK, DLG_LEAD, DLG_TAIL = -12.0, 0.5, 0.8


def music_library() -> dict:
    return {t["id"]: t for t in json.loads((MUSIC_LIB / "tracks.json").read_text(encoding="utf-8"))["tracks"]}


def validate_music(ep: dict) -> dict:
    """Fails before any synthesis on unknown track/shot ids or malformed cues. Returns the library (or {})."""
    cues = ep.get("music") or []
    if not cues:
        return {}
    lib = music_library()
    shot_ids = {s["id"] for s in ep["shots"]}
    errors = []
    for k, c in enumerate(cues):
        if c.get("track") not in lib:
            errors.append(f"music[{k}]: unknown track {c.get('track')!r} (known: {', '.join(sorted(lib))})")
        for side in ("from", "to"):
            a = c.get(side)
            if side == "to" and a == "end":
                continue
            if not isinstance(a, dict) or a.get("shot") not in shot_ids:
                errors.append(f"music[{k}].{side}: unknown shot {a.get('shot') if isinstance(a, dict) else a!r}")
            elif a.get("edge", "start") not in ("start", "end"):
                errors.append(f"music[{k}].{side}: edge must be 'start' or 'end'")
    if errors:
        raise ValueError("invalid music cues:\n  " + "\n  ".join(errors))
    return lib


def equal_power(n: int, rising: bool) -> np.ndarray:
    x = (np.arange(n) + 0.5) / max(n, 1)
    return np.sin(0.5 * np.pi * x) if rising else np.cos(0.5 * np.pi * x)


def track_span(audio: np.ndarray, start: float, length: int, loop_at: float) -> tuple[np.ndarray, int, float]:
    """`length` samples of the track from `start` s; loops from `loop_at` s with an equal-power crossfade if needed.
    Returns (audio, number of loops, track time at the out point)."""
    a = int(start * SR)
    out = audio[a:a + length].copy()
    if len(out) >= length:
        return out, 0, start + length / SR
    la = int(loop_at * SR)
    body, xf = audio[la:], int(XFADE * SR)
    if len(body) <= 2 * xf:
        raise ValueError(f"loop region shorter than {2 * XFADE} s")
    loops, used = 0, 0
    while len(out) < length:
        k = min(xf, len(out))
        nxt = body[:length - len(out) + k].copy()
        out[len(out) - k:] = out[len(out) - k:] * equal_power(k, False)[:, None] + nxt[:k] * equal_power(k, True)[:, None]
        out = np.concatenate([out, nxt[k:]])
        loops, used = loops + 1, len(nxt)
    return out[:length], loops, (la + used) / SR


def duck_envelope(vo: np.ndarray, shots: list[dict], by_id: dict, n: int,
                  outro_from: float | None = None, outro_lift: float = 1.2,
                  dialogue: list[tuple[float, float, float, float]] = ()) -> np.ndarray:
    """Per-sample music gain (linear) relative to the speech level: 0 dB while the voice speaks,
    GAP_DB-SPEECH_DB in pauses >= MIN_GAP, KEY_DB below the gap level around key shots.
    `outro_from` (last word): from there the gain rises smoothly to the gap level over `outro_lift` s and stays.
    `dialogue` = (vo_start, line_start, line_end, vo_end) per show clip: the music sits DLG_DUCK dB under the gap level
    over [line_start, line_end], with raised-cosine ramps (in dB) from vo_start-DLG_LEAD and up to vo_end+DLG_TAIL."""
    hop = SR // ENV_RATE
    frames = n // hop + 1
    mono = np.abs(vo[:, 0])
    pad = np.zeros(frames * hop, np.float32)
    pad[:len(mono)] = mono
    rms = np.sqrt(np.mean(pad.reshape(frames, hop) ** 2, axis=1))
    active = rms > 10 ** (-40 / 20) * max(rms.max(), 1e-9)
    # close pauses shorter than MIN_GAP (they don't lift the music)
    idx = np.flatnonzero(active)
    if len(idx):
        gaps = np.flatnonzero(np.diff(idx) > 1)
        for g in gaps:
            a, b = idx[g] + 1, idx[g + 1]
            if (b - a) / ENV_RATE < MIN_GAP:
                active[a:b] = True
    lift = GAP_DB - SPEECH_DB
    target = np.where(active, 0.0, lift)
    # look ahead by the attack time so the dip is already under way when the voice starts
    look = int(ATTACK * ENV_RATE)
    target = np.array([target[i:i + look + 1].min() for i in range(frames)])
    for s in shots:
        if by_id[s["id"]].get("key") and s["vo_start"] is not None:
            t = np.arange(frames) / ENV_RATE
            a, b = s["vo_start"] - KEY_PRE, s["vo_end"] + KEY_POST
            key = np.full(frames, np.inf)
            key[(t >= a) & (t <= b)] = lift + KEY_DB
            ret = (t > b) & (t < b + KEY_RETURN)
            key[ret] = lift + KEY_DB + (t[ret] - b) / KEY_RETURN * (-KEY_DB)
            target = np.minimum(target, key)
    # one-pole smoothing: attack when the gain falls, release when it rises
    ca, cr = np.exp(-1 / (ATTACK * ENV_RATE)), np.exp(-1 / (RELEASE * ENV_RATE))
    env = np.empty(frames)
    g = target[0]
    for i, x in enumerate(target):
        c = ca if x < g else cr
        g = c * g + (1 - c) * x
        env[i] = g
    if outro_from is not None:
        k = min(frames - 1, int(outro_from * ENV_RATE))
        x = np.clip((np.arange(frames - k) / ENV_RATE) / max(outro_lift, 1e-6), 0, 1)
        env[k:] = env[k] + (GAP_DB - SPEECH_DB - env[k]) * (0.5 - 0.5 * np.cos(np.pi * x))
    if dialogue:
        t = np.arange(frames) / ENV_RATE
        low = GAP_DB - SPEECH_DB + DLG_DUCK
        smooth = lambda x: 0.5 - 0.5 * np.cos(np.pi * np.clip(x, 0, 1))  # noqa: E731
        for vs, ls, le, ve in dialogue:
            a, b = vs - DLG_LEAD, ve + DLG_TAIL
            down = 1 - smooth((t - a) / max(ls - a, 1e-6))  # 1 before a, 0 from line_start
            up = smooth((t - le) / max(b - le, 1e-6))        # 0 until line_end, 1 from b
            env = np.minimum(env, low + np.maximum(down, up) * -DLG_DUCK)
    gain = 10 ** (env / 20)
    return np.interp(np.arange(n) / SR, np.arange(frames) / ENV_RATE, gain).astype(np.float32)


def render_music(ep: dict, lib: dict, shots: list[dict], vo_lufs: float, total: float, n: int,
                 outro_fade: float | None) -> tuple[np.ndarray, list[str]]:
    """Music stem at speech-duck level (before the ducking envelope) + report lines."""
    pos = {s["id"]: s for s in shots}

    def at(a) -> float:
        if a == "end":
            return total
        return pos[a["shot"]][a.get("edge", "start")] + a.get("offset", 0.0)

    music = np.zeros((n, 2), np.float32)
    report, cache = [], {}
    for k, c in enumerate(ep["music"]):
        tr = lib[c["track"]]
        if c["track"] not in cache:
            audio = decode(MUSIC_LIB / tr["file"])
            cache[c["track"]] = (audio, lufs(audio))
        audio, track_lufs = cache[c["track"]]
        t0, t1 = max(0.0, at(c["from"])), min(total, at(c["to"]))
        if t1 - t0 < 0.5:
            raise ValueError(f"music[{k}] ({c['track']}): span {t0:.2f}-{t1:.2f}s is empty or too short")
        a, b = int(round(t0 * SR)), int(round(t1 * SR))
        if c["to"] == "end" or t1 >= total - 1e-6:
            b = n
        start = c.get("in", 0.0)
        seg, loops, t_out = track_span(audio, start, b - a, c.get("loop_at", 0.0))
        if loops:
            print(f"WARNING: music[{k}] {c['track']}: span {(b - a) / SR:.1f}s > remaining track "
                  f"{len(audio) / SR - start:.1f}s; looping {loops}x from {c.get('loop_at', 0.0):.1f}s")
        fi = int(c.get("fade_in", 0.4) * SR)
        ends_video = b == n
        fo = int((outro_fade if ends_video and outro_fade else c.get("fade_out", 1.5)) * SR)
        if fi:
            seg[:fi] *= equal_power(fi, True)[:, None]
        if fo:
            fo = min(fo, len(seg))
            seg[-fo:] *= equal_power(fo, False)[:, None]
        seg *= db(vo_lufs + SPEECH_DB - track_lufs + c.get("gain_db", 0.0))
        music[a:b] += seg
        report.append(f"{k}: {c['track']:<22} video {t0:7.2f}-{b / SR:7.2f}s  track in {start:6.2f}s out "
                      f"{t_out:6.2f}s  loops={f'yes ({loops}x)' if loops else 'no'}"
                      f"  fade_in={fi / SR:.2f} fade_out={fo / SR:.2f}{' (outro)' if ends_video and outro_fade else ''}"
                      f"  gain_db={c.get('gain_db', 0.0):+.1f}")
    return music, report


def offline_check(ep: dict, tts: Eleven) -> None:
    """--offline: every ElevenLabs chunk must already be in cache/eleven; fails before anything is synthesised."""
    missing = [(s["id"], t) for s in ep["shots"] if s.get("vo") for t, _ in chunks(s["vo"]) if t and not tts.cached(t)]
    if missing:
        raise RuntimeError(f"--offline: {len(missing)} ElevenLabs chunk(s) not in cache/eleven (nothing synthesised, "
                           f"no API call made; {sum(len(t) for _, t in missing) * tts.rate:.0f} credits to build them):\n  "
                           + "\n  ".join(f"{sid}: {t!r}" for sid, t in missing))


def placeholder_check(ep: dict, tts: Eleven) -> None:
    """Shots marked "placeholder" (stand-in personal lines) must not spend ElevenLabs credits; cached chunks pass."""
    held = [(s["id"], t) for s in ep["shots"] if s.get("placeholder") and s.get("vo") and not s.get("dialogue")
            for t, _ in chunks(s["vo"]) if t and not tts.cached(t)]
    if held:
        raise RuntimeError(f"{len(held)} ElevenLabs chunk(s) belong to \"placeholder\" shots (nothing synthesised, no API "
                           "call made). Replace the line with the channel owner's own and remove \"placeholder\", "
                           "or draft with voice.engine \"kokoro\":\n  " + "\n  ".join(f"{sid}: {t!r}" for sid, t in held))


PEAK_RATE = 100  # peaks.json bins per second


def peak_bins(x: np.ndarray, gain: np.ndarray) -> list[int]:
    """Max |sample| (both channels, times the per-sample gain) per 1/PEAK_RATE s, as 0..255 (255 = full scale)."""
    hop = SR // PEAK_RATE
    m = np.abs(x).max(axis=1) * gain
    pad = np.zeros(-(-len(m) // hop) * hop, np.float32)
    pad[:len(m)] = m
    return np.round(np.clip(pad.reshape(-1, hop).max(axis=1), 0, 1) * 255).astype(int).tolist()


def main(ep_path: str):
    ep_file = Path(ep_path).resolve()
    ep = json.loads(ep_file.read_text(encoding="utf-8"))
    out_dir = ROOT / "build" / ep["id"]
    out_dir.mkdir(parents=True, exist_ok=True)
    if "--cost" in sys.argv[2:]:
        cost_report(ep)
        return
    engine = ep["voice"]["engine"]
    if engine not in ("kokoro", "elevenlabs"):
        raise ValueError(f"unsupported voice engine: {engine}")
    offline = "--offline" in sys.argv[2:]
    tts = Kokoro(ep["voice"]) if engine == "kokoro" else Eleven(ep["voice"], offline)
    if engine == "elevenlabs":
        placeholder_check(ep, tts)
        if offline:
            offline_check(ep, tts)
    lib = validate_music(ep)
    media = ep_file.parent / ep.get("media_dir", "media")
    validate_dialogue(ep, media)
    speak = narrate if engine == "kokoro" else narrate_eleven

    # clips: per-shot audio that sets the shot length (narration, or the show's own dialogue)
    clips, sents, words = {}, {}, {}
    dialogue = {}  # shot id -> (padded clip, actual pre s, core start sample, core end sample)
    for s in ep["shots"]:
        if s.get("dialogue"):
            d = s["dialogue"]
            dialogue[s["id"]] = dialogue_clip(d, media)
            clips[s["id"]], pre, i0, i1 = dialogue[s["id"]]
            sents[s["id"]] = [{"text": d["text"], "start": pre, "end": i1 / SR, "speaker": d.get("speaker")}]
            words[s["id"]] = estimate_words(d["text"], pre, i1 / SR)
        elif s.get("vo"):
            clips[s["id"]], sents[s["id"]], words[s["id"]] = speak(tts, s["vo"])
    shots = build_timeline(ep, clips)
    by_id = {s["id"]: s for s in ep["shots"]}
    audible_end = 0.0
    for s in shots:  # word timings in video time (ElevenLabs alignment; Kokoro and dialogue: estimated)
        if s["vo_start"] is None:
            continue
        s["words"] = [{"w": w["w"], "start": round(s["vo_start"] + w["start"], 4),
                       "end": round(s["vo_start"] + w["end"], 4)} for w in words[s["id"]]]
        if s["id"] in dialogue:
            d, pre = by_id[s["id"]]["dialogue"], dialogue[s["id"]][1]
            if s["vo_start"] < -1e-9:
                raise ValueError(f"{s['id']}: lead {by_id[s['id']].get('lead')} puts the dialogue clip before the "
                                 f"video start ({s['vo_start']:.2f}s)")
            if by_id[s["id"]].get("lead", 0.35) < 0 and s["vo_start"] < audible_end - 1e-6:
                print(f"WARNING: {s['id']}: negative lead overlaps the previous shot's audio by "
                      f"{audible_end - s['vo_start']:.2f}s")
            src_in = float(d["in"]) - pre
            s["dialogue"] = {"src_in": round(src_in, 4), "line_start": round(s["vo_start"] + pre, 4),
                             "line_end": round(s["vo_start"] + float(d["out"]) - src_in, 4)}
            if d.get("cues"):
                at = lambda x: round(min(s["vo_end"], max(s["vo_start"], s["vo_start"] + x - src_in)), 4)  # noqa: E731
                s["dialogue"]["cues"] = [{"start": at(c["start"]), "end": at(c["end"]), "text": cue_display(c["text"])}
                                         for c in d["cues"]]
        audible_end = s["vo_end"]
    outro = ep.get("outro") or {}
    outro_fade = outro.get("fade")
    if outro_fade:
        lift, hold = outro.get("lift", 1.2), outro.get("hold", 1.5)
        if outro_fade <= lift + hold:
            raise ValueError(f"outro: fade ({outro_fade}) must be longer than lift + hold ({lift + hold})")
        last_word = max(s["vo_start"] + x["end"] for s in shots if s["vo_start"] is not None for x in sents[s["id"]])
        total = last_word + outro_fade
    else:
        total = shots[-1]["end"] + ep.get("tail", 2.0)
    frames = int(round(total * ep["fps"]))
    total = frames / ep["fps"]
    n = int(round(total * SR))
    if outro_fade:
        if total <= shots[-1]["start"]:
            raise ValueError("outro: video would end before the last shot starts")
        shots[-1]["end"] = total  # the last shot holds through the fade

    vo = np.zeros((n, 2), np.float32)
    dlg = np.zeros((n, 2), np.float32)
    for s in shots:
        if s["vo_start"] is not None and s["id"] not in dialogue:
            add(vo, clips[s["id"]], s["vo_start"])

    fx = np.zeros((n, 2), np.float32)
    rng = np.random.default_rng(7)
    for s in shots:
        kind = by_id[s["id"]].get("sfx")
        if kind == "boom":
            add(fx, boom(), s["start"] + 0.05, 0.5)
        elif kind == "sting":
            add(fx, sting(), s["start"] + 0.05, 0.8)
        elif kind == "keys":
            t = s["start"] + 0.2
            while t < min(s["end"], s["start"] + 2.4):
                add(fx, key_click(rng), t, 0.45)
                t += rng.uniform(0.06, 0.14)

    vo_mix = vo * (0.5 / max(1e-6, np.abs(vo).max()))
    # no narration at all (a project of clips / show dialogue only): effects, dialogue and music are levelled against
    # a typical narration level instead of the -70 LUFS gate floor of silence
    vo_lufs = lufs(vo_mix) if np.abs(vo).max() > 0 else -20.0
    if np.abs(fx).max() > 0:
        fx *= db(vo_lufs - 8.0 - lufs(fx))
    # show dialogue: each clip loudness-matched to the narration on its [in, out] core (+ optional dialogue.gain_db)
    for s in shots:
        if s["id"] in dialogue:
            x, _, i0, i1 = dialogue[s["id"]]
            gain_db = vo_lufs + by_id[s["id"]]["dialogue"].get("gain_db", 0.0) - lufs(x[i0:i1])
            add(dlg, x * db(gain_db), s["vo_start"])
    music = np.zeros((n, 2), np.float32)
    if lib:
        music_fade = outro_fade - lift - hold if outro_fade else None
        music, report = render_music(ep, lib, shots, vo_lufs, total, n, music_fade)
        spans = [(s["vo_start"], s["dialogue"]["line_start"], s["dialogue"]["line_end"], s["vo_end"])
                 for s in shots if s["id"] in dialogue]
        env = duck_envelope(vo_mix, shots, by_id, n, last_word if outro_fade else None, lift if outro_fade else 1.2, spans)
        music *= env[:, None]
        (out_dir / "music_report.txt").write_text("\n".join(report) + "\n", encoding="utf-8")
        print("\n".join(report))
    mix = vo_mix + dlg + fx + music
    level = db(-14.0 - lufs(mix))
    gain = (limit_gain(mix * level, db(-1.5)) * level).astype(np.float32)  # loudness + limiter gain of every stem
    sf.write(out_dir / "audio.wav", mix * gain[:, None], SR, subtype="PCM_24")
    peaks = {"rate": PEAK_RATE, "duration": total,
             "tracks": {k: peak_bins(x, gain) for k, x in (("vo", vo_mix), ("dlg", dlg), ("music", music), ("fx", fx))}}
    (out_dir / "peaks.json").write_text(json.dumps(peaks, separators=(",", ":")), encoding="utf-8")

    timeline = {"id": ep["id"], "fps": ep["fps"], "width": ep["width"], "height": ep["height"],
                "duration": total, "frames": frames, "shots": shots}
    (out_dir / "timeline.json").write_text(json.dumps(timeline, ensure_ascii=False, indent=2), encoding="utf-8")

    # sentence timings in video time: used later for music back-timing and captions (dialogue lines carry "speaker")
    narration = [{"shot": s["id"], "text": x["text"], "start": s["vo_start"] + x["start"], "end": s["vo_start"] + x["end"],
                  **({"speaker": x["speaker"]} if x.get("speaker") else {})}
                 for s in shots if s["vo_start"] is not None for x in sents[s["id"]]]
    (out_dir / "narration.json").write_text(json.dumps(narration, ensure_ascii=False, indent=2), encoding="utf-8")

    cues, placed = [], {s["id"]: s for s in shots}
    for x in narration:
        shot_dlg = placed[x["shot"]].get("dialogue")
        if shot_dlg and shot_dlg.get("cues"):  # TV-style cues of the show line (video time; no speaker prefix)
            cues += [(c["start"], c["end"], c["text"]) for c in shot_dlg["cues"]]
        else:
            cues += subtitle_cues(f"{x['speaker']}: {x['text']}" if x.get("speaker") else x["text"], x["start"], x["end"])
    srt = "\n".join(f"{i}\n{srt_time(a)} --> {srt_time(b)}\n{text}\n" for i, (a, b, text) in enumerate(cues, 1))
    (ROOT / "out").mkdir(exist_ok=True)
    (ROOT / "out" / f"{ep['id']}.srt").write_text(srt, encoding="utf-8")

    print(f"T={total:.2f}s ({total / 60:.1f} min) shots={len(shots)} frames={frames} LUFS={loudness(out_dir / 'audio.wav'):.1f}")


if __name__ == "__main__":
    main(sys.argv[1])
