"""ElevenLabs ses efekti üretimi: bir istemden (prompt) bölümün efekt kütüphanesine dosya yazar
(videolar/<klasör>/<media_dir>/sfx/<ad>); çekimde `"sfx": ["<ad>"]` ile kullanılır (araclar/build_essay.py).

KREDİ HARCAR: önce tahmini kredi basılır; istek yalnızca `--onay` ile atılır. Süre verilirse (`--sure`, 0,5-30 sn)
ElevenLabs saniye başına 40 kredi alır; verilmezse süreyi model seçer (en fazla 30 sn). Aynı istem + süre önbellekten
gelir (cache/eleven/sfx-*.mp3), yeniden kredi harcamaz. Uzantı .wav / .ogg ise ffmpeg dönüştürür, .mp3 olduğu gibi yazılır.

Kullanım: python -X utf8 araclar/sfx_uret.py <episode.json> "<istem>" <ad.wav> [--sure s] [--onay]
"""
import json
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import eleven  # noqa: E402

CREDITS_PER_S, MIN_S, MAX_S = 40, 0.5, 30.0


def main() -> None:
    args, flags = [], {}
    it = iter(sys.argv[1:])
    for a in it:
        if a == "--onay":
            flags["onay"] = True
        elif a == "--sure":
            flags["sure"] = next(it, None)
        else:
            args.append(a)
    if len(args) != 3:
        raise SystemExit(__doc__.strip().splitlines()[-1])
    ep_file, prompt, name = Path(args[0]).resolve(), args[1].strip(), args[2]
    if not prompt:
        raise SystemExit("istem boş")
    ext = Path(name).suffix.lower()
    if ext not in (".wav", ".mp3", ".ogg") or Path(name).name != name:
        raise SystemExit(f"ad bir dosya adı olmalı (.wav / .mp3 / .ogg): {name!r}")
    duration = None
    if flags.get("sure") is not None:
        try:
            duration = float(flags["sure"])
        except ValueError:
            raise SystemExit(f"--sure bir sayı olmalı: {flags['sure']!r}") from None
        if not MIN_S <= duration <= MAX_S:
            raise SystemExit(f"--sure {MIN_S}-{MAX_S:.0f} sn arasında olmalı")
    ep = json.loads(ep_file.read_text(encoding="utf-8"))
    out = ep_file.parent / ep.get("media_dir", "media") / "sfx" / name
    if out.exists():
        raise SystemExit(f"{out} zaten var (başka ad ver ya da dosyayı sil)")

    # same payload as eleven.sound_effect (its cache key)
    payload = {"text": prompt, "duration_seconds": duration, "loop": False, "prompt_influence": 0.5,
               "output_format": "mp3_44100_128"}
    if eleven._cache_path("sfx", payload, "mp3").exists():
        print("önbellekte: kredi harcanmaz")
    elif duration is not None:
        print(f"tahmini kredi: {duration:g} sn x {CREDITS_PER_S} = {duration * CREDITS_PER_S:.0f}")
    else:
        print(f"tahmini kredi: süre otomatik; sürenin saniyesi başına {CREDITS_PER_S} (en fazla "
              f"{MAX_S * CREDITS_PER_S:.0f}). Sabit maliyet için --sure ver.")
    if not flags.get("onay"):
        print("istek atılmadı; üretmek için aynı komutu --onay ile çalıştır")
        return
    mp3 = eleven.sound_effect(prompt, duration)
    out.parent.mkdir(parents=True, exist_ok=True)
    if ext == ".mp3":
        shutil.copyfile(mp3, out)
    else:
        subprocess.run(["ffmpeg", "-v", "error", "-i", str(mp3), str(out)], check=True)
    print(f"yazıldı: {out}")


if __name__ == "__main__":
    main()
