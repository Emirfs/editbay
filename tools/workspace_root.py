"""Workspace root: videos/<folder>/episode.json, build/<id>/, cache/, music/, out/.

The EDITBAY_ROOT environment variable (the editor and `--root` set it), else the root of this repository.
"""
import os
from pathlib import Path

ROOT = Path(os.environ.get("EDITBAY_ROOT") or Path(__file__).resolve().parents[1]).resolve()
