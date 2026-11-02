"""Minimal ElevenLabs client with a content-addressed disk cache (credits are finite)."""
import base64
import hashlib
import json
import os
from pathlib import Path

import requests

from kok import ROOT

API = "https://api.elevenlabs.io/v1"
CACHE = ROOT / "cache" / "eleven"


def _api_key() -> str:
    key = os.environ.get("ELEVENLABS_API_KEY")
    if not key and os.name == "nt":
        # Variables added after the shell started live only in the registry.
        import winreg
        for root, sub in [(winreg.HKEY_CURRENT_USER, r"Environment"),
                          (winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment")]:
            try:
                with winreg.OpenKey(root, sub) as k:
                    key = winreg.QueryValueEx(k, "ELEVENLABS_API_KEY")[0]
                    break
            except OSError:
                pass
    if not key:
        raise RuntimeError("ELEVENLABS_API_KEY is not set")
    return key


def _cache_path(kind: str, payload: dict, ext: str) -> Path:
    digest = hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:16]
    return CACHE / f"{kind}-{digest}.{ext}"


def _post(url: str, body: dict, params: dict) -> requests.Response:
    r = requests.post(url, headers={"xi-api-key": _api_key()}, json=body, params=params, timeout=300)
    if not r.ok:
        raise RuntimeError(f"ElevenLabs {r.status_code}: {r.text[:500]}")
    return r

def tts_with_timestamps(text: str, voice_id: str, model_id: str, settings: dict, seed: int | None = None) -> tuple[bytes, dict]:
    """Returns (mp3 bytes, alignment) where alignment has characters + start/end seconds."""
    payload = {"text": text, "voice_id": voice_id, "model_id": model_id, "voice_settings": settings,
               "output_format": "mp3_44100_128", "seed": seed}
    path = _cache_path("tts", payload, "json")
    if not path.exists():
        body = {"text": text, "model_id": model_id, "voice_settings": settings}
        if seed is not None:
            body["seed"] = seed
        r = _post(f"{API}/text-to-speech/{voice_id}/with-timestamps", body,
                  {"output_format": payload["output_format"]})
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(r.text, encoding="utf-8")
    data = json.loads(path.read_text(encoding="utf-8"))
    return base64.b64decode(data["audio_base64"]), data["alignment"]


def transcribe(wav: bytes, language: str = "tr") -> str:
    path = CACHE / f"stt-{hashlib.sha256(wav).hexdigest()[:16]}.txt"
    if not path.exists():
        r = requests.post(f"{API}/speech-to-text", headers={"xi-api-key": _api_key()}, timeout=300,
                          data={"model_id": "scribe_v1", "language_code": language, "tag_audio_events": "false"},
                          files={"file": ("vo.wav", wav, "audio/wav")})
        if not r.ok:
            raise RuntimeError(f"ElevenLabs {r.status_code}: {r.text[:500]}")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(r.json()["text"], encoding="utf-8")
    return path.read_text(encoding="utf-8")


def sound_effect(prompt: str, duration: float | None, loop: bool = False, prompt_influence: float = 0.5) -> Path:
    """Generated effect (mp3, cached by the request); duration None = the model picks it."""
    payload = {"text": prompt, "duration_seconds": duration, "loop": loop,
               "prompt_influence": prompt_influence, "output_format": "mp3_44100_128"}
    path = _cache_path("sfx", payload, "mp3")
    if not path.exists():
        body = {k: v for k, v in payload.items() if k != "output_format" and v is not None}
        r = _post(f"{API}/sound-generation", body, {"output_format": payload["output_format"]})
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(r.content)
    return path
