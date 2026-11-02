"""Çalışma alanı kökü: videolar/<klasör>/episode.json, build/<id>/, cache/, muzik/, out/.

KURGU_ROOT ortam değişkeni (editör ve `--root` bunu ayarlar), yoksa bu deponun kökü.
"""
import os
from pathlib import Path

ROOT = Path(os.environ.get("KURGU_ROOT") or Path(__file__).resolve().parents[1]).resolve()
