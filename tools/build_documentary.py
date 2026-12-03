"""Builds the soundtrack, timeline and subtitles of a horizontal documentary episode.

Every shot's narration is synthesised as its own clip, so shot boundaries come straight from clip lengths:
  start -> lead (silence) -> narration -> hold (silence) -> next shot.
Music and effects are procedural (no recordings, no AI music): a low drone whose colour follows each shot's `music`
cue (drone | tense | pulse | tick | silence), a heartbeat pulse, a clock tick, low booms on cards and typewriter
clicks timed to the typing animation of dateCard/list shots (constants mirror src/render/shots.js).

Voice engine: "windows" = free OneCore voice via a tools/windows_tts.ps1 helper (draft quality; not included).

Usage: python tools/build_documentary.py videos/<folder>/episode.json
Outputs: build/<id>/audio.wav, build/<id>/timeline.json, out/<id>.srt
"""
import hashlib
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.ndimage import uniform_filter1d
from scipy.signal import butter, sosfilt

sys.path.insert(0, str(Path(__file__).parent))
from build_audio import SR, db, decode, limit, loudness, lufs  # noqa: E402

from workspace_root import ROOT  # noqa: E402
CACHE = ROOT / "cache" / "wintts"

# Typing animation constants of the coded shots (src/render/shots.js).
DATE_T1, DATE_CPS, DATE_GAP, PLACE_CPS = 0.35, 12, 0.5, 22
LIST_T0, LIST_CPS, LIST_GAP, LIST_TITLE_SPEED, LIST_TITLE_GAP = 0.4, 20, 0.35, 1.4, 0.5


# ---------------------------------------------------------------- voice

def synth_windows(texts: list[str], voice: dict) -> list[np.ndarray]:
    """One clip per text through Windows OneCore TTS, cached by text + voice settings."""
    CACHE.mkdir(parents=True, exist_ok=True)
    paths, jobs = [], []
    for text in texts:
        key = json.dumps([text, voice["name"], voice["rate"], voice["pitch"]], ensure_ascii=False)
        p = CACHE / f"{hashlib.sha256(key.encode()).hexdigest()[:16]}.wav"
        paths.append(p)
        if not p.exists():
            jobs.append({"text": text, "out": str(p), "voice": voice["name"], "rate": voice["rate"], "pitch": voice["pitch"]})
    if jobs:
        job_file = CACHE / "_jobs.json"
        job_file.write_text(json.dumps(jobs, ensure_ascii=False), encoding="utf-8")
        subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
                        str(Path(__file__).with_name("windows_tts.ps1")), "-Jobs", str(job_file)], check=True)
        job_file.unlink()
    return [trim(decode(p)) for p in paths]


def trim(clip: np.ndarray, thresh: float = 0.01) -> np.ndarray:
    hit = np.flatnonzero(np.abs(clip).max(axis=1) > thresh * np.abs(clip).max())
    if not len(hit):
        return clip
    a, b = max(0, hit[0] - int(0.02 * SR)), min(len(clip), hit[-1] + int(0.06 * SR))
    return clip[a:b]


# ---------------------------------------------------------------- timeline

def build_timeline(ep: dict, clips: dict) -> list[dict]:
    t, out = 0.0, []
    for s in ep["shots"]:
        lead, hold = s.get("lead", 0.35), s.get("hold", 0.55)
        clip = clips.get(s["id"])
        if clip is None:
            end = t + max(s.get("min", 2.0), lead + hold)
            out.append({"id": s["id"], "start": t, "end": end, "vo_start": None, "vo_end": None})
        else:
            vs = t + lead
            ve = vs + len(clip) / SR
            end = max(ve + hold, t + s.get("min", 0.0))
            out.append({"id": s["id"], "start": t, "end": end, "vo_start": vs, "vo_end": ve})
        t = end
    return out


# ---------------------------------------------------------------- procedural sound

def env_exp(n: int, tau: float) -> np.ndarray:
    return np.exp(-np.arange(n) / (tau * SR))


def stereo(x: np.ndarray, width: float = 0.0) -> np.ndarray:
    return np.stack([x * (1 - width), x * (1 + width)], axis=1).astype(np.float32)


def boom() -> np.ndarray:
    n = int(2.4 * SR)
    t = np.arange(n) / SR
    f = 34 + 46 * np.exp(-t / 0.35)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * env_exp(n, 0.9)
    noise = sosfilt(butter(2, 180, "lowpass", fs=SR, output="sos"), np.random.default_rng(1).standard_normal(n))
    return stereo(0.9 * body + 0.35 * noise * env_exp(n, 0.25))


def key_click(rng) -> np.ndarray:
    n = int(0.03 * SR)
    x = rng.standard_normal(n) * env_exp(n, 0.004)
    x = sosfilt(butter(2, [900, 4200], "bandpass", fs=SR, output="sos"), x)
    thunk = np.sin(2 * np.pi * 140 * np.arange(n) / SR) * env_exp(n, 0.008) * 0.6
    return stereo((x + thunk) * rng.uniform(0.6, 1.0), rng.uniform(-0.2, 0.2))


def tick(high: bool) -> np.ndarray:
    n = int(0.05 * SR)
    x = np.random.default_rng(3 if high else 4).standard_normal(n) * env_exp(n, 0.003)
    x = sosfilt(butter(2, [2600, 5200] if high else [1800, 3600], "bandpass", fs=SR, output="sos"), x)
    return stereo(x)


def heartbeat() -> np.ndarray:
    n = int(0.6 * SR)
    t = np.arange(n) / SR

    def thump(at, amp):
        k = np.clip(t - at, 0, None)
        return amp * np.sin(2 * np.pi * (48 + 30 * np.exp(-k / 0.03)) * k) * np.exp(-k / 0.09) * (t >= at)
    return stereo(thump(0.0, 1.0) + thump(0.24, 0.7))


def drone(n: int, tense: np.ndarray) -> np.ndarray:
    """D minor bed; `tense` (0..1 per sample) fades in a minor-second rub (Eb) and a higher, brighter partial."""
    t = np.arange(n) / SR
    lfo = 0.5 + 0.5 * np.sin(2 * np.pi * t / 11.0)
    x = np.zeros(n)
    for f, a in [(36.71, 0.55), (73.42, 0.45), (110.0, 0.22), (146.83, 0.12)]:
        x += a * np.sin(2 * np.pi * f * t + 0.6 * np.sin(2 * np.pi * 0.07 * t))
    x += tense * 0.18 * np.sin(2 * np.pi * 77.78 * t)               # Eb2 against D2: the knot in the stomach
    x += tense * 0.07 * np.sin(2 * np.pi * 293.66 * t) * lfo         # thin high D
    air = sosfilt(butter(2, [60, 400], "bandpass", fs=SR, output="sos"), np.random.default_rng(9).standard_normal(n))
    x += 0.25 * air * (0.6 + 0.4 * lfo)
    left = x * (0.95 + 0.05 * np.sin(2 * np.pi * 0.05 * t))
    right = x * (0.95 + 0.05 * np.cos(2 * np.pi * 0.05 * t))
    return np.stack([left, right], axis=1).astype(np.float32)


def add(buf: np.ndarray, clip: np.ndarray, at: float, gain: float = 1.0):
    i = int(at * SR)
    if i >= len(buf):
        return
    j = min(len(buf), i + len(clip))
    buf[i:j] += clip[:j - i] * gain


def ramp(levels: list[tuple[float, float, float]], n: int, smooth: float) -> np.ndarray:
    """Piecewise-constant level per (start, end, value), smoothed over `smooth` seconds."""
    out = np.zeros(n, np.float32)
    for a, b, v in levels:
        out[int(a * SR):int(b * SR)] = v
    return uniform_filter1d(out, max(1, int(smooth * SR)), mode="nearest")


# ---------------------------------------------------------------- subtitles

def srt_time(t: float) -> str:
    ms = int(round(t * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


def subtitle_cues(text: str, a: float, b: float, max_len: int = 84) -> list[tuple[float, float, str]]:
    """Split narration at sentence/clause ends into cues of <= max_len chars, timed by character share."""
    parts, cur = [], ""
    for word in text.split():
        if cur and len(cur) + 1 + len(word) > max_len:
            parts.append(cur)
            cur = word
        else:
            cur = f"{cur} {word}".strip()
            if word[-1] in ".?!:" and len(cur) > max_len * 0.45:
                parts.append(cur)
                cur = ""
    if cur:
        parts.append(cur)
    total = sum(len(p) for p in parts)
    cues, t = [], a
    for p in parts:
        d = (b - a) * len(p) / total
        cues.append((t, t + d, p))
        t += d
    return cues


# ---------------------------------------------------------------- main

def main(ep_path: str):
    ep = json.loads(Path(ep_path).read_text(encoding="utf-8"))
    out_dir = ROOT / "build" / ep["id"]
    out_dir.mkdir(parents=True, exist_ok=True)
    voice = ep["voice"]
    if voice["engine"] != "windows":
        raise ValueError(f"unsupported voice engine: {voice['engine']}")

    spoken = [s for s in ep["shots"] if s.get("vo")]
    clips = dict(zip((s["id"] for s in spoken), synth_windows([s.get("tts", s["vo"]) for s in spoken], voice)))
    shots = build_timeline(ep, clips)
    by_id = {s["id"]: s for s in ep["shots"]}
    total = shots[-1]["end"] + 1.5  # tail: the last card holds while the drone dies away
    frames = int(round(total * ep["fps"]))
    total = frames / ep["fps"]
    n = int(round(total * SR))

    vo = np.zeros((n, 2), np.float32)
    for s in shots:
        if s["vo_start"] is not None:
            add(vo, clips[s["id"]], s["vo_start"])

    # music levels per shot
    level = {"drone": 1.0, "tense": 1.0, "pulse": 1.0, "tick": 0.7, "silence": 0.0}
    cue = lambda sh: by_id[sh["id"]].get("music", "drone")  # noqa: E731
    bed = ramp([(s["start"], s["end"], level[cue(s)]) for s in shots] + [(shots[-1]["end"], total, 0.0)], n, 0.8)
    tense = ramp([(s["start"], s["end"], 1.0 if cue(s) in ("tense", "pulse") else 0.0) for s in shots], n, 2.0)
    music = drone(n, tense) * bed[:, None]
    for s in shots:
        c = cue(s)
        if c == "pulse":
            t = s["start"]
            while t < s["end"] - 0.3:
                add(music, heartbeat(), t, 1.4)
                t += 60 / 66
        if c == "tick":
            t, k = s["start"] + 0.1, 0
            while t < s["end"]:
                add(music, tick(k % 2 == 0), t, 0.5)
                t += 1.0
                k += 1

    fx = np.zeros((n, 2), np.float32)
    rng = np.random.default_rng(5)
    for s in shots:
        spec = by_id[s["id"]]["shot"]
        kind = spec["type"]
        if kind in ("dateCard", "questionCard") or by_id[s["id"]].get("boom"):
            add(fx, boom(), s["start"] + 0.05, 0.55)
        if kind == "dateCard":
            t2 = DATE_T1 + len(spec["date"]) / DATE_CPS
            for i, ch in enumerate(spec["date"]):
                if ch != " ":
                    add(fx, key_click(rng), s["start"] + DATE_T1 + i / DATE_CPS, 0.5)
            for i, ch in enumerate(spec["place"]):
                if ch != " " and i % 2 == 0:  # the place line types fast: every other key
                    add(fx, key_click(rng), s["start"] + t2 + DATE_GAP + i / PLACE_CPS, 0.3)
        if kind == "list":
            t = LIST_T0
            cps = spec.get("cps", LIST_CPS)
            if spec.get("title"):
                t += len(spec["title"]) / (cps * LIST_TITLE_SPEED) + LIST_TITLE_GAP
            for line in spec["lines"]:
                for i, ch in enumerate(line):
                    if ch != " " and i % 2 == 0:
                        add(fx, key_click(rng), s["start"] + t + i / cps, 0.3)
                t += len(line) / cps + LIST_GAP

    # music sits a fixed distance under the voice, ducked further while the narrator speaks
    vo_mix = vo * (0.5 / max(1e-6, np.abs(vo).max()))
    music *= db(lufs(vo_mix) - 17.0 - lufs(music))
    env = uniform_filter1d(np.abs(vo).max(axis=1), int(0.3 * SR))
    music *= (1 - (1 - db(-5.0)) * np.clip(env / (0.3 * env.max()), 0, 1))[:, None]
    fx *= db(lufs(vo_mix) - 9.0 - lufs(fx))

    mix = vo_mix + music + fx
    final = limit(mix * db(-14.0 - lufs(mix)), db(-1.5))
    sf.write(out_dir / "audio.wav", final, SR, subtype="PCM_24")

    timeline = {"id": ep["id"], "fps": ep["fps"], "width": ep["width"], "height": ep["height"],
                "duration": total, "frames": frames, "shots": shots}
    (out_dir / "timeline.json").write_text(json.dumps(timeline, ensure_ascii=False, indent=2), encoding="utf-8")

    cues = []
    for s in shots:
        if s["vo_start"] is not None:
            cues += subtitle_cues(by_id[s["id"]]["vo"], s["vo_start"], s["vo_end"])
    srt = "\n".join(f"{i}\n{srt_time(a)} --> {srt_time(b)}\n{text}\n" for i, (a, b, text) in enumerate(cues, 1))
    (ROOT / "out").mkdir(exist_ok=True)
    (ROOT / "out" / f"{ep['id']}.srt").write_text(srt, encoding="utf-8")

    print(f"T={total:.2f}s ({total / 60:.1f} min) frames={frames} LUFS={loudness(out_dir / 'audio.wav'):.1f}")
    for s in shots:
        print(f"  {s['id']:4s} {s['start']:7.2f}-{s['end']:7.2f}  {by_id[s['id']]['shot']['type']}")


if __name__ == "__main__":
    main(sys.argv[1])
