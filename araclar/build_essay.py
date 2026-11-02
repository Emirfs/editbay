"""Video essay kanalı: seslendirme (Kokoro ya da ElevenLabs) + zaman çizelgesi + altyazı.

Ses motoru `episode.json` > `voice.engine`:
  "kokoro":     her cümle ayrı seslendirilir (önbellek: cache/kokoro/). Cümleler arasına 0,35 sn konur.
  "elevenlabs": {"voice_id", "model_id" (vars. eleven_v4), "settings", "seed"}. `[pause:N]` etiketleri arasındaki her
                parça tek istekle seslendirilir (doğal tonlama); cümle zamanları ElevenLabs'in karakter hizalamasından
                gelir. Önbellek: cache/eleven/ (aynı metin bir daha kredi harcamaz; yalnızca değişen parça yeniden üretilir).
`[pause:N]` etiketlerinin yerine N sn sessizlik konur. Çekim sınırları belgesel hattındaki kuralla hesaplanır:
start -> lead (sessizlik) -> anlatım -> hold (sessizlik) -> sonraki çekim.
Ses etiketleri (ElevenLabs eleven_v4 / eleven_v3): `[pause:N]` dışındaki her `[..]` (`[sighs]`, `[deadpan]`,
  `[screaming]` ...) TTS'e olduğu gibi gider (önbellek anahtarının ve kredinin parçası: etiket karakterleri de
  faturalanır) ama söylenen metinden sayılmaz: words, cümleler (narration.json, SRT, altyazı), `lines[].text` ve
  Rhubarb'ın diyalog metni etiketsizdir; etiket karakterlerinin hizalama zamanı hiçbir kelimeye yazılmaz.
  Kokoro etiketleri bilmez: seslendirmeden önce atılır.
Tempo (yerel, kredi harcamaz): ses ayarında `"tempo": 1.12` (replikte `lines[].tempo` onu ezer; 0,8-1,3) üretilen
  sesi perdeyi koruyarak hızlandırır/yavaşlatır (ffmpeg rubberband, yoksa atempo). TTS isteğine ve önbellek
  anahtarına girmez; ElevenLabs/Kokoro parçası ayrı ayrı gerilir, kelime/cümle zamanları onunla ölçeklenir,
  `[pause:N]` ve `gap` sessizlikleri değişmez. Rhubarb, peaks ve süreler gerilmiş sesten hesaplanır.

Çok sesli replikler: üst düzeyde `voices` = {"ad": {voice ile aynı alanlar: engine kokoro|elevenlabs, ...}} ve çekimde
  `vo` yerine `lines` = [{"who": ses adı, "text": "...", "gap": 0.12}] (vo / dialogue ile birlikte olmaz). Her replik
  kendi sesiyle ayrı seslendirilir (motor ve önbellek kuralları yukarıdaki gibi; `[pause:N]` metin içinde çalışır).
  Çekim içinde: lead -> replik 1 -> gap -> replik 2 ... -> hold (en az `min`); `gap` = önceki replikten sonraki
  sessizlik (s, vars. LINE_GAP 0,12; ilk replikte yok sayılır). timeline.json'da çekim `words` öğeleri `who` taşır ve
  `lines` = [{"who", "text" (etiketsiz), "start", "end", "mouth": [[t, şekil], ...]}] (mutlak video saniyesi);
  vo_start..vo_end tüm replikleri kapsar. narration.json cümleleri `who` taşır; SRT replikleri ayrı satırlarla yazar.
Ağız şekilleri (`mouth`): Rhubarb Lip Sync her replik sesinde (`-f json -d <replik metni> --extendedShapes GHX`)
  A-H, X şekillerini çıkarır; önbellek cache/rhubarb/ (ses + metin özeti). Çalıştırılabilir dosya: RHUBARB_PATH ya da
  araclar/bin/rhubarb/**/rhubarb(.exe) (kurulum: python -X utf8 araclar/rhubarb_kur.py). Yoksa bir kez uyarır ve
  şekilleri ses yüksekliğinden kabaca tahmin eder (X sessiz, B/C/D yüksekliğe göre).

Kredi hesabı (hiç istek atmaz): python -X utf8 araclar/build_essay.py <episode.json> --cost
  ElevenLabs'te seslendirme 1 karakter = 1 kredi (eleven_v4 / v3 / multilingual_v2; Flash modelleri 0,5).
  Rapor: toplam ve ses başına (`voice` ve `voices` anahtarları) karakter, önbellekte olmayan (harcanacak) kredi, en uzun
  parçalar.
Kredi harcamadan derleme: `--offline` → ElevenLabs parçalarından biri bile (hangi seste olursa olsun) önbellekte
  yoksa hiçbir şey üretmeden (diyalog/müzik dahil) durur ve önbellekte olmayan parçaların listesini basar; bu kipte
  API'ye hiç istek gitmez. Kokoro motorunda etkisizdir.
`"placeholder"` alanlı çekimler (kanal sahibinin kendi anısı yerine yazılmış temsili cümleler): ElevenLabs motorunda
  bu çekimlerin önbellekte olmayan parçası varsa hiçbir şey üretilmeden durur; taslak için Kokoro kullanılır.

Efektler: `sfx` = ad ya da dizi; dizi öğesi ad ya da {"name", "at", "gain"}. `at` = çekim başından saniye ya da
  kelime referansı {"word", "delay", "nth"} (çekimin kelimeleri; compose.js ile aynı eşleşme); yoksa yerleşiklerde
  eski yer (boom/sting +0,05, keys +0,2 sn'den 2,2 sn), dosyalarda 0. `gain` dB (vars. 0); efekt katmanı toplamda
  anlatımın 8 LU altına eşitlenir, yani gain efektler arası görelidir. Ad: yerleşik sentez boom | sting | keys, yoksa
  dosya: önce videolar/<klasör>/<media_dir>/sfx/, sonra çalışma alanı sfx/ (uzantısız ad .wav/.mp3/.ogg ile aranır;
  ffmpeg çözer). Bilinmeyen ad seslendirmeden önce hata verir. ElevenLabs ile dosya üretmek: araclar/sfx_uret.py.

Dizi diyaloğu: `"vo": ""` + `"dialogue": {"src": "dizi/x.mp4", "in": 12.3, "out": 15.1, "text": "...", "speaker": "Chidi",
  "gain_db": 0, "pre": 0.3, "post": 0.4, "cues": [...]}` olan çekimde TTS yok. J-cut: kaynağın [in-pre, out+post]
  sesi ffmpeg ile çıkarılır (dosya sınırına kırpılır); pre kısmında yükselen, post kısmında inen yumuşak (yükseltilmiş
  kosinüs) geçiş vardır. Yükseklik (LUFS) yalnızca [in, out] çekirdeğinde ölçülüp anlatıma eşitlenir. Çekimin ses
  aralığı (vo_start..vo_end) dolgulu klibin tamamıdır: çekim süresi lead + pre + diyalog + post + hold. timeline.json'da
  diyalog çekimi `"dialogue": {"src_in": in-gerçek pre, "line_start": in'in video zamanı, "line_end": out'un video
  zamanı}` taşır (cues varsa video zamanında `cues` da); video_t = vo_start + (kaynak_t - src_in). Negatif `lead`
  dolguyu önceki çekimin altına kaydırır; önceki anlatımla çakışırsa uyarı, videonun başından önceye düşerse hata.
  Müzik diyalog altında boşluk seviyesinin DLG_DUCK (12 dB) altına iner: vo_start'tan DLG_LEAD (0,5) sn önce
  yumuşakça inmeye başlar, line_start'ta dibe varır; line_end'den sonra kalkar, vo_end + DLG_TAIL (0,8) sn'de yerindedir.
  `cues` = [{"start", "end", "text"}] (KAYNAK dosyanın mutlak saniyeleri; araclar/analiz.py diyalog.json önerir):
  varsa SRT bunları video zamanına çevirip kullanır ("Konuşmacı:" öneki yok; metindeki "/" konuşmacı değişimidir ve
  her konuşmacı satırı "- " ile başlar; tek konuşmacılı uzun satır ≤42 karakterlik 2 satıra bölünür). Yoksa SRT'ye
  "Speaker: text" yazılır. [in, out] 3 sn'den uzunsa uyarı verir (kural 16).
Kelime zamanları: timeline.json'da her sesli çekimde `words` = [{"w", "start", "end"}] (video zamanı). ElevenLabs'te
  karakter hizalamasından, Kokoro ve diyalogda harf sayısına göre tahmini. Render'daki `kinetic` yazı bunları kullanır.

Müzik (isteğe bağlı): üst düzeyde `music` = cue listesi; parçalar muzik/parcalar.json'dan gelir.
  {"track": id, "from": {"shot": "s010", "edge": "start"|"end", "offset": 0}, "to": {...} | "end",
   "in": parçanın kaçıncı saniyesinden, "loop_at": döngü noktası (vars. 0), "gain_db": 0, "fade_in": 0.4, "fade_out": 1.5}
  Seviye: anlatım konuşurken müzik anlatımın ~20 LU altında, ≥0,7 sn'lik boşluklarda ~9 LU altında (atak 0,35 sn,
  bırakma 1,0 sn). `"key": true` çekimlerde müzik vo_start-1,0 sn'den vo_end+1,5 sn'ye kadar -30 dB'ye iner, sonra
  1,5 sn'de geri gelir. Parça yetmezse loop_at'tan 2 sn eşit-güç geçişle döner (uyarı basar).
  `"outro": {"fade": N, "lift": 1.2, "hold": 1.5}`: video son kelimeden N sn sonra biter (`tail` yerine). Son kelimeden
  sonra müzik `lift` sn'de yumuşakça boşluk seviyesine çıkar, `hold` sn orada kalır, sonra sona uzanan cue kalan
  N-lift-hold sn'de eşit-güç eğriyle son karede sessizliğe iner. Rapor: build/<id>/music_report.txt

Kullanım (depo klasöründen; başka bir çalışma alanı için KURGU_ROOT=<klasör>):
  python -X utf8 araclar/build_essay.py videolar/<klasör>/episode.json [--cost] [--offline]
Çıktı:    build/<id>/audio.wav, build/<id>/timeline.json, build/<id>/narration.json, out/<id>.srt,
          build/<id>/peaks.json = {"rate": 100, "duration": s, "tracks": {"vo", "dlg", "music", "fx"}}: her katmanın
          1/100 sn'lik dilimlerdeki en büyük |örnek| değeri, final miks ölçeğinde (yükseklik + limiter kazancı sonrası,
          müzik ducking sonrası), 0..255 tamsayı (255 = 0 dBFS). Kurgu masası dalga formu için.
"""
import functools
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

sys.path.insert(0, str(Path(__file__).resolve().parent))  # build_audio, build_belgesel, eleven, kok live next to this file
from build_audio import SR, db, decode, limit_gain, loudness, lufs  # noqa: E402
from build_belgesel import add, boom, build_timeline, key_click, srt_time, subtitle_cues  # noqa: E402
from kok import ROOT  # noqa: E402

CACHE = ROOT / "cache" / "kokoro"
MUSIC_LIB = ROOT / "muzik"
SFX_LIB = ROOT / "sfx"
RHUBARB_CACHE = ROOT / "cache" / "rhubarb"
RHUBARB_BIN = Path(__file__).resolve().parent / "bin" / "rhubarb"  # araclar/rhubarb_kur.py installs here
KOKORO_SR = 24000
SENT_GAP = 0.35
LINE_GAP = 0.12  # default silence between two lines of a `lines` shot (s)
ENGINES = ("kokoro", "elevenlabs")
PAUSE = re.compile(r"\[pause:([\d.]+)\]")
TAG = re.compile(r"\[[^\[\]]*\]")  # any [..]: [pause:N] or an ElevenLabs audio tag ([sighs], [deadpan], ...)
AUDIO_TAG = re.compile(r"\[(?!pause:[\d.]+\])[^\[\]]*\]")
SENT = re.compile(r"(?<=[.!?…])\s+(?=[A-Z\"'])")


def untag(text: str) -> str:
    """Text as said/shown: [pause:N] and audio tags removed, whitespace collapsed."""
    return " ".join(TAG.sub(" ", text).split())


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
    """ElevenLabs TTS, one request per [pause]-delimited chunk, cached on disk by araclar/eleven.py."""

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
        # audio tags are performed, not said: their characters (and the time they carry) are left out of the words
        spoken = TAG.sub(lambda m: " " * len(m.group()), "".join(chars))
        off, dur = a / SR, len(y) / SR
        at = lambda x: float(min(dur, max(0.0, x - off)))  # noqa: E731
        # words = runs of non-space characters, timed by their first and last character
        words = [{"w": m.group(), "start": at(t0s[m.start()]), "end": at(t1s[m.end() - 1])}
                 for m in re.finditer(r"\S+", spoken)]
        sents, k = [], 0  # a sentence spans its words
        for s in SENT.split(untag(text)):
            n = len(s.split())
            ws = words[k:k + n]
            if not n:
                continue
            if [w["w"] for w in ws] != s.split():
                raise RuntimeError(f"ElevenLabs alignment does not contain sentence {s!r}")
            sents.append({"text": s, "start": ws[0]["start"], "end": ws[-1]["end"]})
            k += n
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


TEMPO_RANGE = (0.8, 1.3)


@functools.lru_cache(maxsize=None)
def stretch_filter() -> str:
    """ffmpeg filter of the local tempo change: rubberband (pitch-preserving, best quality) when this ffmpeg has it,
    else atempo."""
    have = subprocess.run(["ffmpeg", "-hide_banner", "-filters"], capture_output=True, text=True, check=True).stdout
    if re.search(r"^\s*\S+\s+rubberband\s", have, re.M):
        return "rubberband=tempo={t}:transients=mixed:pitchq=quality:channels=together"
    print("WARNING: ffmpeg has no rubberband filter; tempo uses atempo (lower quality)")
    return "atempo={t}"


def stretch(x: np.ndarray, tempo: float) -> np.ndarray:
    """Mono speech (float32 at SR) played `tempo` times faster at the same pitch; edges re-faded against clicks."""
    if tempo == 1.0 or not len(x):
        return x
    y = subprocess.run(["ffmpeg", "-v", "error", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "pipe:0",
                        "-af", stretch_filter().format(t=tempo), "-f", "f32le", "-ar", str(SR), "-ac", "1", "pipe:1"],
                       input=x.astype(np.float32).tobytes(), capture_output=True, check=True).stdout
    y = np.frombuffer(y, dtype=np.float32).copy()
    f = min(int(0.005 * SR), len(y) // 2)
    y[:f] *= np.linspace(0, 1, f)
    y[len(y) - f:] *= np.linspace(1, 0, f)
    return y


def narrate_eleven(tts: Eleven, vo: str, tempo: float = 1.0) -> tuple[np.ndarray, list[dict], list[dict]]:
    """Shot narration / line (stereo) + sentence and word offsets inside it. `tempo` speeds every chunk up (pitch
    kept; alignment times scaled with it); [pause:N] silences keep their length."""
    parts, sents, words, t = [], [], [], 0.0
    for text, gap in chunks(vo):
        if text:
            a, ss, ws = tts.chunk(text)
            if tempo != 1.0:
                y = stretch(a, tempo)
                k = len(y) / len(a)
                ss = [{**x, "start": x["start"] * k, "end": x["end"] * k} for x in ss]
                ws = [{**x, "start": x["start"] * k, "end": x["end"] * k} for x in ws]
                a = y
            sents += [{"text": x["text"], "start": t + x["start"], "end": t + x["end"]} for x in ss]
            words += [{"w": x["w"], "start": t + x["start"], "end": t + x["end"]} for x in ws]
            parts.append(a)
            t += len(a) / SR
        parts.append(np.zeros(int(gap * SR), np.float32))
        t += gap
    mono = np.concatenate(parts) if parts else np.zeros(1, np.float32)
    return np.stack([mono, mono], axis=1), sents, words


def spoken(ep: dict) -> list[tuple[str, str | None, str]]:
    """(shot id, voice, text) of every synthesised text: `vo` with the episode `voice` (voice None), each of `lines`
    with `voices[who]`."""
    out = []
    for s in ep["shots"]:
        if s.get("lines"):
            out += [(s["id"], ln["who"], ln["text"]) for ln in s["lines"]]
        elif s.get("vo") and not s.get("dialogue"):
            out.append((s["id"], None, s["vo"]))
    return out


def voice_spec(ep: dict, who: str | None) -> dict:
    return ep["voice"] if who is None else ep["voices"][who]


def eleven_chunks(ep: dict, shots=None) -> list[tuple[str, str | None, Eleven, str]]:
    """(shot id, voice, engine, chunk) of every ElevenLabs request the episode needs (all shots, or only `shots` ids)."""
    engines, out = {}, []
    for sid, who, text in spoken(ep):
        v = voice_spec(ep, who)
        if v.get("engine") != "elevenlabs" or (shots is not None and sid not in shots):
            continue
        if who not in engines:
            engines[who] = Eleven(v)
        out += [(sid, who, engines[who], t) for t, _ in chunks(text) if t]
    return out


def cost_report(ep: dict) -> None:
    """Characters (= credits) the ElevenLabs narration / lines need, in total and per voice; no API calls."""
    texts = [(sid, who, t) for sid, who, text in spoken(ep) for t, _ in chunks(text) if t]
    total = sum(len(t) for _, _, t in texts)
    print(f"chunks={len(texts)} characters={total}")
    spend = 0.0
    for who in dict.fromkeys(w for _, w, _ in texts):
        mine = [t for _, w, t in texts if w == who]
        chars, voice = sum(len(t) for t in mine), voice_spec(ep, who)
        head = f"{who or 'voice'}: chunks={len(mine)} characters={chars}"
        if voice.get("engine") == "elevenlabs" and voice.get("voice_id"):
            tts = Eleven(voice)
            todo = sum(len(t) for t in mine if not tts.cached(t)) * tts.rate
            spend += todo
            print(f"{head}  model={tts.model_id} credits/char={tts.rate}  total credits={chars * tts.rate:.0f}  "
                  f"not cached yet (will be spent)={todo:.0f}")
        else:
            print(f"{head}  (engine is {voice.get('engine')!r}; with eleven_v4 this is {chars} credits, "
                  f"with a Flash model {chars / 2:.0f})")
    print(f"not cached yet in all voices (will be spent)={spend:.0f}")
    for sid, who, t in sorted(texts, key=lambda x: -len(x[2]))[:5]:
        print(f"  {sid}{f' ({who})' if who else ''}: {len(t)} chars")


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


def narrate(tts: Kokoro, vo: str, tempo: float = 1.0) -> tuple[np.ndarray, list[dict], list[dict]]:
    """Shot narration (stereo) + per-sentence and (estimated) per-word offsets inside it; `tempo` as in
    narrate_eleven."""
    parts, sents, words, t = [], [], [], 0.0
    for text, gap in pieces(vo):
        if text:
            a = stretch(tts.say(text), tempo)
            sents.append({"text": text, "start": t, "end": t + len(a) / SR})
            words += estimate_words(text, t, t + len(a) / SR)
            parts.append(a)
            t += len(a) / SR
        parts.append(np.zeros(int(gap * SR), np.float32))
        t += gap
    mono = np.concatenate(parts) if parts else np.zeros(1, np.float32)
    return np.stack([mono, mono], axis=1), sents, words


# ---------------------------------------------------------------- voices and lines
class Voices:
    """One TTS engine per voice of the episode (the single `voice` = None, `voices` keys), built on first use."""

    def __init__(self, ep: dict, offline: bool):
        self.ep, self.offline, self.engines = ep, offline, {}

    def speak(self, who: str | None, text: str, tempo: float | None = None) -> tuple[np.ndarray, list[dict], list[dict]]:
        """`tempo` (e.g. a line's own) overrides the voice's `tempo` (default 1)."""
        v = voice_spec(self.ep, who)
        if who not in self.engines:
            self.engines[who] = Kokoro(v) if v["engine"] == "kokoro" else Eleven(v, self.offline)
        tempo = tempo if tempo is not None else v.get("tempo")
        tts, tempo = self.engines[who], float(tempo if tempo is not None else 1.0)
        if isinstance(tts, Kokoro):  # Kokoro has no audio tags: they would be read out
            return narrate(tts, AUDIO_TAG.sub(" ", text), tempo)
        return narrate_eleven(tts, text, tempo)


def validate_voices(ep: dict) -> None:
    """Fails before any synthesis on a malformed `voice` / `voices` / shot `lines`."""
    errors = []
    lo, hi = TEMPO_RANGE

    def tempo_ok(v, where: str) -> None:
        if v is not None and (isinstance(v, bool) or not isinstance(v, (int, float)) or not lo <= v <= hi):
            errors.append(f"{where}.tempo must be a number in {lo}..{hi} (got {v!r})")

    voice, voices = ep.get("voice"), ep.get("voices")
    if voice is not None and (not isinstance(voice, dict) or voice.get("engine") not in ENGINES):
        errors.append(f"unsupported voice engine: {voice.get('engine') if isinstance(voice, dict) else voice!r}")
    elif voice is not None:
        tempo_ok(voice.get("tempo"), "voice")
    if voices is not None and not isinstance(voices, dict):
        errors.append("voices must be an object {name: voice}")
    voices = voices if isinstance(voices, dict) else {}
    for name, v in voices.items():
        if not isinstance(v, dict) or v.get("engine") not in ENGINES:
            errors.append(f"voices.{name}: engine must be one of {', '.join(ENGINES)}")
        else:
            tempo_ok(v.get("tempo"), f"voices.{name}")
    for s in ep["shots"]:
        sid, lines = s["id"], s.get("lines")
        if s.get("vo") and not s.get("dialogue") and voice is None:
            errors.append(f"{sid}: vo needs the episode \"voice\"")
        if lines is None:
            continue
        if not isinstance(lines, list) or not lines:
            errors.append(f"{sid}: lines must be a non-empty list")
            continue
        if s.get("vo") or s.get("dialogue"):
            errors.append(f"{sid}: a lines shot has no vo / dialogue")
        for k, ln in enumerate(lines):
            if not isinstance(ln, dict):
                errors.append(f"{sid}: lines[{k}] must be {{who, text, gap}}")
                continue
            if ln.get("who") not in voices:
                errors.append(f"{sid}: lines[{k}].who {ln.get('who')!r} is not in voices ({', '.join(voices) or 'none'})")
            if not isinstance(ln.get("text"), str) or not PAUSE.sub("", ln["text"]).strip():
                errors.append(f"{sid}: lines[{k}].text is empty")
            gap = ln.get("gap")
            if gap is not None and (isinstance(gap, bool) or not isinstance(gap, (int, float)) or gap < 0):
                errors.append(f"{sid}: lines[{k}].gap must be a number >= 0 (got {gap!r})")
            tempo_ok(ln.get("tempo"), f"{sid}: lines[{k}]")
    if errors:
        raise ValueError("invalid voices / lines:\n  " + "\n  ".join(errors))


def speak_lines(voices: Voices, spec: list[dict]) -> tuple[np.ndarray, list[dict], list[dict], list[dict]]:
    """A `lines` shot: each line in its own voice, one after the other with `gap` s of silence before every line but
    the first. Returns (stereo audio, sentences, words, lines), timed inside the audio; all carry `who`, lines also
    their mono audio (`audio`) for the mouth shapes."""
    parts, sents, words, lines, n = [], [], [], [], 0
    for k, ln in enumerate(spec):
        if k:
            gap = np.zeros((int(round(float(ln["gap"] if ln.get("gap") is not None else LINE_GAP) * SR)), 2), np.float32)
            parts.append(gap)
            n += len(gap)
        a, ss, ws = voices.speak(ln["who"], ln["text"], ln.get("tempo"))
        t, who = n / SR, ln["who"]
        sents += [{**x, "start": t + x["start"], "end": t + x["end"], "who": who} for x in ss]
        words += [{**x, "start": t + x["start"], "end": t + x["end"], "who": who} for x in ws]
        lines.append({"who": who, "text": untag(ln["text"]),
                      "start": t, "end": t + len(a) / SR, "audio": a[:, 0]})
        parts.append(a)
        n += len(a)
    return np.concatenate(parts), sents, words, lines


# ---------------------------------------------------------------- mouth shapes (lip sync)
RHUBARB_ARGS = ["-f", "json", "--extendedShapes", "GHX", "-q"]
MOUTH_HOP = 0.04  # loudness fallback frame (s)


@functools.lru_cache(maxsize=None)
def rhubarb_exe() -> Path | None:
    """RHUBARB_PATH or the copy araclar/rhubarb_kur.py installed; None (warned once) when there is none."""
    env = os.environ.get("RHUBARB_PATH")
    if env:
        if not Path(env).is_file():
            raise FileNotFoundError(f"RHUBARB_PATH is not a file: {env}")
        return Path(env)
    name = "rhubarb.exe" if os.name == "nt" else "rhubarb"
    hits = sorted(p for p in RHUBARB_BIN.rglob(name) if p.is_file()) if RHUBARB_BIN.exists() else []
    if not hits:
        print("WARNING: Rhubarb Lip Sync not found (install: python -X utf8 araclar/rhubarb_kur.py, or set "
              "RHUBARB_PATH); mouth shapes are estimated from loudness")
        return None
    return hits[0]


def envelope_mouth(audio: np.ndarray) -> list[list]:
    """Rough mouth shapes from loudness: X (closed) under a threshold, then B / C / D as the voice gets louder."""
    hop = int(MOUTH_HOP * SR)
    n = len(audio) // hop
    if not n:
        return [[0.0, "X"]]
    rms = np.sqrt(np.mean(audio[:n * hop].reshape(n, hop) ** 2, axis=1))
    rms = np.convolve(rms, np.ones(3) / 3, mode="same")
    level = rms / max(float(np.percentile(rms, 95)), 1e-9)
    out = []
    for i, shape in enumerate(np.select([level < 0.12, level < 0.4, level < 0.75], ["X", "B", "C"], "D")):
        if not out or out[-1][1] != shape:
            out.append([round(i * MOUTH_HOP, 3), str(shape)])
    return out


def mouth_cues(audio: np.ndarray, text: str) -> list[list]:
    """Mouth shapes of one line (mono at SR) as [[t, shape], ...], t in s from the line start. Rhubarb results are
    cached by audio + text in cache/rhubarb/."""
    exe = rhubarb_exe()
    if exe is None:
        return envelope_mouth(audio)
    pcm = (np.clip(audio, -1, 1) * 32767).astype("<i2")
    key = hashlib.sha256(pcm.tobytes() + json.dumps([text, RHUBARB_ARGS], ensure_ascii=False).encode()).hexdigest()[:16]
    p = RHUBARB_CACHE / f"{key}.json"
    if not p.exists():
        with tempfile.TemporaryDirectory() as d:
            wav, txt, out = Path(d) / "line.wav", Path(d) / "line.txt", Path(d) / "mouth.json"
            sf.write(wav, pcm, SR, subtype="PCM_16")
            txt.write_text(text, encoding="utf-8")
            r = subprocess.run([str(exe), *RHUBARB_ARGS, "-d", str(txt), "-o", str(out), str(wav)],
                               capture_output=True, text=True)
            if r.returncode:
                raise RuntimeError(f"rhubarb failed on {text!r}: {(r.stderr or r.stdout).strip()[-500:]}")
            cues = json.loads(out.read_text(encoding="utf-8"))["mouthCues"]
        RHUBARB_CACHE.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(cues), encoding="utf-8")
    return [[c["start"], c["value"]] for c in json.loads(p.read_text(encoding="utf-8"))]


# ---------------------------------------------------------------- sound effects
SFX_BUILTIN = {"boom": 0.05, "sting": 0.05, "keys": 0.2}  # synthesised effect -> default `at` (s from the shot start)
SFX_EXT = (".wav", ".mp3", ".ogg")
KEYS_LEN = 2.2  # typing burst length (s)


def sfx_items(s: dict) -> list[dict]:
    """Shot `sfx` (name or list of name | {name, at, gain}) -> [{name, ...}]."""
    v = s.get("sfx")
    if not v:
        return []
    return [{"name": x} if isinstance(x, str) else x for x in (v if isinstance(v, list) else [v])]


def is_word_ref(v) -> bool:
    return isinstance(v, dict) and isinstance(v.get("word"), str) and set(v) <= {"word", "delay", "nth"}


def word_key(s: str) -> str:
    """Same matching key as compose.js wordKey (case-insensitive, punctuation ignored)."""
    return re.sub(r"[^a-z0-9']", "", s.lower().replace("\u2018", "'").replace("\u2019", "'"))


def sfx_file(name: str, media: Path) -> Path | None:
    """Effect file: the episode's <media_dir>/sfx/ first, then the workspace sfx/; a name without an extension is
    tried with each of SFX_EXT. Names stay inside those folders (sub-folders allowed, `..` / absolute paths are not)."""
    names = [name] + ([name + e for e in SFX_EXT] if not Path(name).suffix else [])
    for d in (media / "sfx", SFX_LIB):
        root = d.resolve()
        for x in names:
            f = (d / x).resolve()
            if f.is_relative_to(root) and f.is_file():
                return f
    return None


def validate_sfx(ep: dict, media: Path) -> dict[str, Path]:
    """Fails before any synthesis on malformed `sfx` or an unknown effect name. Returns {file effect name: path}."""
    errors, files = [], {}
    num = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)  # noqa: E731
    for s in ep["shots"]:
        if s.get("sfx") and not isinstance(s["sfx"], (str, list)):
            errors.append(f"{s['id']}: sfx must be a name or a list")
            continue
        for k, x in enumerate(sfx_items(s)):
            where = f"{s['id']}: sfx[{k}]"
            if not isinstance(x, dict) or not isinstance(x.get("name"), str) or not x["name"]:
                errors.append(f"{where} must be a name or {{name, at, gain}}")
                continue
            if set(x) - {"name", "at", "gain"}:
                errors.append(f"{where}: unknown field(s) {', '.join(sorted(set(x) - {'name', 'at', 'gain'}))}")
            at = x.get("at")
            if at is not None and not num(at) and not is_word_ref(at):
                errors.append(f"{where}.at must be seconds from the shot start or {{word, delay, nth}}")
            elif is_word_ref(at) and (not num(at.get("delay", 0)) or not isinstance(at.get("nth", 1), int)
                                      or isinstance(at.get("nth", 1), bool) or at.get("nth", 1) < 1):
                errors.append(f"{where}.at: delay must be a number and nth an integer >= 1")
            if x.get("gain") is not None and not num(x["gain"]):
                errors.append(f"{where}.gain must be a number (dB)")
            name = x["name"]
            if name in SFX_BUILTIN or name in files:
                continue
            f = sfx_file(name, media)
            if f is None:
                errors.append(f"{where}: unknown effect {name!r} (built-in: {', '.join(SFX_BUILTIN)}; files: "
                              f"{media / 'sfx'}, {SFX_LIB})")
            else:
                files[name] = f
    if errors:
        raise ValueError("invalid sfx:\n  " + "\n  ".join(errors))
    return files


def sfx_at(x: dict, s: dict) -> float:
    """Video time of effect `x` of timeline shot `s`; word refs as in compose.js (n-th occurrence's start + delay)."""
    at = x.get("at")
    if at is None:
        return s["start"] + SFX_BUILTIN.get(x["name"], 0.0)
    if not is_word_ref(at):
        return s["start"] + at
    key, nth = word_key(at["word"]), at.get("nth", 1)
    hits = [w for w in s.get("words", []) if word_key(w["w"]) == key]
    if not key or len(hits) < nth:
        raise ValueError(f"shot {s['id']} (sfx {x['name']}): word {at['word']!r}{f' (nth {nth})' if nth > 1 else ''} "
                         f"is not in the narration ({len(hits)} occurrence{'' if len(hits) == 1 else 's'})")
    return hits[nth - 1]["start"] + at.get("delay", 0.0)


def place(buf: np.ndarray, clip: np.ndarray, at: float, gain: float) -> None:
    """add() that also takes a start before 0 (the clip's head is cut off)."""
    if at < 0:
        clip, at = clip[int(round(-at * SR)):], 0.0
    add(buf, clip, at, gain)


def mix_sfx(fx: np.ndarray, shots: list[dict], by_id: dict, files: dict[str, Path]) -> None:
    """Every shot's effects into `fx`; all times are resolved (and checked) before anything is mixed."""
    placed = [(s, x, sfx_at(x, s)) for s in shots for x in sfx_items(by_id[s["id"]])]
    rng, decoded = np.random.default_rng(7), {}
    for s, x, t in placed:
        name, gain = x["name"], db(x["gain"] if x.get("gain") is not None else 0.0)
        if name == "boom":
            place(fx, boom(), t, 0.5 * gain)
        elif name == "sting":
            place(fx, sting(), t, 0.8 * gain)
        elif name == "keys":
            # default: the old burst, start + 0.2 .. start + 2.4 (written as before so old builds stay bit-identical)
            stop = min(s["end"], s["start"] + 2.4 if x.get("at") is None else t + KEYS_LEN)
            while t < stop:
                place(fx, key_click(rng), t, 0.45 * gain)
                t += rng.uniform(0.06, 0.14)
        else:
            if name not in decoded:
                decoded[name] = decode(files[name])
            place(fx, decoded[name], t, gain)


# ---------------------------------------------------------------- show dialogue
DLG_PRE, DLG_POST = 0.3, 0.4  # default J-cut padding before `in` / after `out` (s), faded in / out
DLG_EDGE = 0.005  # click guard when the padding is clamped to 0 by the file edge (s)
DLG_MAX = 3.0      # fair use (gorsel-muzik-kurallari.md kural 16): original audio at most ~3 s per cut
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
    return {t["id"]: t for t in json.loads((MUSIC_LIB / "parcalar.json").read_text(encoding="utf-8"))["tracks"]}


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


def offline_check(ep: dict) -> None:
    """--offline: every ElevenLabs chunk (every voice) must already be in cache/eleven; fails before anything is
    synthesised."""
    missing = [(sid, who, tts, t) for sid, who, tts, t in eleven_chunks(ep) if not tts.cached(t)]
    if missing:
        raise RuntimeError(f"--offline: {len(missing)} ElevenLabs chunk(s) not in cache/eleven (nothing synthesised, "
                           f"no API call made; {sum(len(t) * tts.rate for _, _, tts, t in missing):.0f} credits to "
                           "build them):\n  " + "\n  ".join(f"{sid}{f' ({who})' if who else ''}: {t!r}"
                                                             for sid, who, _, t in missing))


def placeholder_check(ep: dict) -> None:
    """Shots marked "placeholder" (stand-in personal lines) must not spend ElevenLabs credits; cached chunks pass."""
    marked = {s["id"] for s in ep["shots"] if s.get("placeholder")}
    held = [(sid, who, t) for sid, who, tts, t in eleven_chunks(ep, marked) if not tts.cached(t)]
    if held:
        raise RuntimeError(f"{len(held)} ElevenLabs chunk(s) belong to \"placeholder\" shots (nothing synthesised, no API "
                           "call made). Replace the line with the channel owner's own and remove \"placeholder\", "
                           "or draft with voice.engine \"kokoro\":\n  "
                           + "\n  ".join(f"{sid}{f' ({who})' if who else ''}: {t!r}" for sid, who, t in held))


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
    validate_voices(ep)
    if "--cost" in sys.argv[2:]:
        cost_report(ep)
        return
    offline = "--offline" in sys.argv[2:]
    placeholder_check(ep)
    if offline:
        offline_check(ep)
    lib = validate_music(ep)
    media = ep_file.parent / ep.get("media_dir", "media")
    validate_dialogue(ep, media)
    sfx_files = validate_sfx(ep, media)
    voices = Voices(ep, offline)

    # clips: per-shot audio that sets the shot length (narration, lines, or the show's own dialogue)
    clips, sents, words, lines = {}, {}, {}, {}
    dialogue = {}  # shot id -> (padded clip, actual pre s, core start sample, core end sample)
    for s in ep["shots"]:
        if s.get("dialogue"):
            d = s["dialogue"]
            dialogue[s["id"]] = dialogue_clip(d, media)
            clips[s["id"]], pre, i0, i1 = dialogue[s["id"]]
            sents[s["id"]] = [{"text": d["text"], "start": pre, "end": i1 / SR, "speaker": d.get("speaker")}]
            words[s["id"]] = estimate_words(d["text"], pre, i1 / SR)
        elif s.get("lines"):
            clips[s["id"]], sents[s["id"]], words[s["id"]], lines[s["id"]] = speak_lines(voices, s["lines"])
        elif s.get("vo"):
            clips[s["id"]], sents[s["id"]], words[s["id"]] = voices.speak(None, s["vo"])
    shots = build_timeline(ep, clips)
    by_id = {s["id"]: s for s in ep["shots"]}
    audible_end = 0.0
    for s in shots:  # word timings in video time (ElevenLabs alignment; Kokoro and dialogue: estimated)
        if s["vo_start"] is None:
            continue
        s["words"] = [{"w": w["w"], "start": round(s["vo_start"] + w["start"], 4),
                       "end": round(s["vo_start"] + w["end"], 4), **({"who": w["who"]} if "who" in w else {})}
                      for w in words[s["id"]]]
        if s["id"] in lines:  # mouth shapes per line (Rhubarb, or estimated from loudness), in video time
            s["lines"] = []
            for ln in lines[s["id"]]:
                t0, t1 = s["vo_start"] + ln["start"], s["vo_start"] + ln["end"]
                mouth = [[round(t0 + t, 4), shape] for t, shape in mouth_cues(ln["audio"], ln["text"])]
                if mouth[-1][1] != "X":
                    mouth.append([round(t1, 4), "X"])
                s["lines"].append({"who": ln["who"], "text": ln["text"], "start": round(t0, 4), "end": round(t1, 4),
                                   "mouth": mouth})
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
    mix_sfx(fx, shots, by_id, sfx_files)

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

    # sentence timings in video time: used later for music back-timing and captions (dialogue lines carry "speaker",
    # `lines` sentences "who")
    narration = [{"shot": s["id"], "text": x["text"], "start": s["vo_start"] + x["start"], "end": s["vo_start"] + x["end"],
                  **({"speaker": x["speaker"]} if x.get("speaker") else {}), **({"who": x["who"]} if x.get("who") else {})}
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

    print(f"T={total:.2f}s ({total / 60:.1f} dk) shots={len(shots)} frames={frames} LUFS={loudness(out_dir / 'audio.wav'):.1f}")


if __name__ == "__main__":
    main(sys.argv[1])
