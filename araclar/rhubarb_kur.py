"""Rhubarb Lip Sync kurulumu: DanielSWolf/rhubarb-lip-sync'in son GitHub sürümünden bu işletim sisteminin resmi zip'ini
indirip araclar/bin/rhubarb/ altına açar (git'e girmez). build_essay.py `lines` repliklerinin ağız şekillerini
(`lines[].mouth`) bununla çıkarır; başka bir kurulum için RHUBARB_PATH ortam değişkeni çalıştırılabilir dosyayı gösterir.

Kullanım: python -X utf8 araclar/rhubarb_kur.py [--force]
"""
import io
import os
import platform
import stat
import subprocess
import sys
import zipfile
from pathlib import Path

import requests

API = "https://api.github.com/repos/DanielSWolf/rhubarb-lip-sync/releases/latest"
DEST = Path(__file__).resolve().parent / "bin" / "rhubarb"
EXE = "rhubarb.exe" if os.name == "nt" else "rhubarb"


def installed() -> Path | None:
    """The rhubarb executable under DEST (any depth), or None."""
    hits = sorted(DEST.rglob(EXE)) if DEST.exists() else []
    return hits[0] if hits else None


def main() -> None:
    force = "--force" in sys.argv[1:]
    exe = installed()
    if exe and not force:
        print(f"zaten kurulu: {exe} (yeniden kurmak için --force)")
    else:
        system = {"Windows": "windows", "Darwin": "macos", "Linux": "linux"}.get(platform.system())
        if not system:
            raise SystemExit(f"desteklenmeyen işletim sistemi: {platform.system()}")
        rel = requests.get(API, timeout=60, headers={"Accept": "application/vnd.github+json"})
        rel.raise_for_status()
        rel = rel.json()
        assets = [a for a in rel["assets"] if a["name"].lower().endswith(".zip") and system in a["name"].lower()]
        if not assets:
            raise SystemExit(f"{rel['tag_name']}: {system} zip'i yok ({', '.join(a['name'] for a in rel['assets'])})")
        asset = assets[0]
        print(f"indiriliyor: {asset['name']} ({asset['size'] / 1e6:.1f} MB, {rel['tag_name']})")
        r = requests.get(asset["browser_download_url"], timeout=600)
        r.raise_for_status()
        if DEST.exists():
            import shutil
            shutil.rmtree(DEST)
        DEST.mkdir(parents=True)
        with zipfile.ZipFile(io.BytesIO(r.content)) as z:
            z.extractall(DEST)
        exe = installed()
        if not exe:
            raise SystemExit(f"zip'te {EXE} bulunamadı: {DEST}")
        if os.name != "nt":
            exe.chmod(exe.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    version = subprocess.run([str(exe), "--version"], capture_output=True, text=True, check=True).stdout.strip()
    print(f"{exe}\n{version}")


if __name__ == "__main__":
    main()
