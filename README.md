# Kurgu Masası

Yerelde çalışan, kodla çizilen bir video editörü. Video bir JSON dosyasıdır (`episode.json`): hangi çekimin ne kadar
süreceği, hangi klibin hangi saniyesinin görüneceği, yazı kartları, grafikler, geçişler, anlatım metni. Bu dosyayı
**kendi yapay zekâ asistanın** (Claude Code, Codex, Cursor...) yazar; sen tarayıcıdaki editörde izler, zamana yorum
bırakır, elle küçük düzeltmeler yaparsın. Asistan yorumları okuyup dosyayı düzeltir, editör anında güncellenir.
Önizleme, final render ile aynı çizim kodudur: editörde ne görüyorsan videoda o çıkar.

```
medya ekle  ──►  AI episode.json'u yazar  ──►  editörde izle, yorum bırak  ──►  AI düzeltir  ──►  render (mp4)
```

## Kurulum

Gerekenler:

- [Bun](https://bun.sh) 1.1+
- [FFmpeg](https://ffmpeg.org) (`ffmpeg` ve `ffprobe` PATH'te)
- Python 3.10+ (ses ve zaman çizelgesi derlemesi için)

```bash
git clone https://github.com/Emirfs/kurgu-masasi.git
cd kurgu-masasi
bun install          # bazı Windows kurulumlarında boş klasör bırakırsa: npm install
pip install -r requirements.txt
```

Python başka bir yerdeyse (ör. bir sanal ortam) `KURGU_PYTHON` ortam değişkenine yolunu yaz.

## İlk açılış: örnek proje

```bash
bun run editor ornek
```

`http://127.0.0.1:5170` adresini aç. İlk açılışta ses/zaman çizelgesi birkaç saniyede kurulur, sonra editör gelir.
Örnek projenin görüntüleri FFmpeg ile üretilmiş sentetik kliplerdir (telif yok).

## Kendi videon

```bash
bun run yeni benim-videom --baslik "Benim videom"   # videolar/benim-videom/episode.json + medya/
bun run editor benim-videom
```

- **Medya ekle:** videoları/görselleri editör sayfasına sürükleyip bırak ya da Medya sekmesinde **Dosya ekle**.
  Dosyalar `videolar/benim-videom/medya/` klasörüne kopyalanır; klasöre elle attığın dosyalar da kendiliğinden görünür.
  Akıcı önizleme için her videonun 540p kopyası (proxy) arka planda hazırlanır.
- **AI'ını bağla:** asistanını bu klasörde aç ve ne istediğini söyle (ör. "medya klasöründeki kliplerle 2 dakikalık bir
  tanıtım videosu kur, anlatım metni de yaz"). Asistan [`AGENTS.md`](AGENTS.md)'yi okur: dosya biçimi, çekim türleri,
  komutlar ve yorum döngüsü orada. Claude Code bunu `CLAUDE.md` üzerinden otomatik okur.
- **İzle ve yorum bırak:** oynatırken `C` (ya da `I`/`O` ile aralık seçip `C`), yorumu yaz. Asistana "açık yorumları
  yap" demen yeterli: `bun run yorumlar <id>` ile okur, düzeltir, yorumuna yanıt yazar; editördeki **Önceki hali**
  düğmesi değişiklikten önceki kurguyu gösterir.
- **Elle düzeltme:** zaman çizelgesinde kesme ekle (`S`), kesme kenarını sürükle, Parça sekmesinde kamera/zoom/klip
  başlangıcını değiştir; Medya sekmesinde bir dosyayı seçili parçaya koy. Her kayıt `_gecmis/` klasörüne yedeklenir.
- **Render:** `bun run render benim-videom` → `out/benim-videom.mp4` (+ `out/benim-videom.srt` altyazı).

## Anlatım sesi

`episode.json` > `voice`:

| Motor | Ayar | Not |
| --- | --- | --- |
| Kokoro (yerel, ücretsiz) | `{"engine": "kokoro", "voice": "af_heart", "speed": 1.0}` | `pip install kokoro loguru`; İngilizce sesler |
| ElevenLabs (kendi sesin dahil) | `{"engine": "elevenlabs", "voice_id": "...", "model_id": "eleven_v4", "settings": {...}}` | `ELEVENLABS_API_KEY` ortam değişkeni; 1 karakter = 1 kredi |

Anlatımsız proje de olur: `vo` alanı olmayan çekimler `min` saniye sürer. Editör ses derlemesini her zaman
`--offline` çalıştırır, yani ElevenLabs kredisi **hiçbir zaman editör tarafından harcanmaz**. Yeni anlatımı üretmek
için önce maliyete bak, sonra elle kur:

```bash
bun run kur benim-videom --cost   # kaç karakter/kredi, ne kadarı önbellekte
bun run kur benim-videom          # üretir (önbellek: cache/eleven/, aynı metin bir daha kredi harcamaz)
```

Birden çok sesle konuşan karakterler: üst düzeyde `"voices": {"ad": {voice ile aynı alanlar}}`, çekimde `vo` yerine
`"lines": [{"who": "ad", "text": "...", "gap": 0.12}]`. Her replik kendi sesiyle ayrı üretilir; `--cost` krediyi ses
başına gösterir. Ayrıntı: [`AGENTS.md`](AGENTS.md) ve `araclar/build_essay.py` başındaki açıklama.

Oyunculuk için ElevenLabs ses etiketleri (`eleven_v4` / `eleven_v3`) metnin içine yazılır:
`"[sighs] Dave. [deadpan] That's a lump of clay."`. Etiketler seslendirmeye gider ama kelime zamanlarına, altyazıya
ve SRT'ye girmez; karakter olarak faturalanır (`--cost` bunları da sayar). Kokoro etiketleri okumaz, atılır.

Konuşma hızı yerelde de ayarlanır: ses ayarına `"tempo": 1.12` (0,8-1,3; tek replik için `lines[].tempo`). Ses
perdeyi koruyarak gerilir (ffmpeg `rubberband`, yoksa `atempo`); önbellekteki ses yeniden üretilmez, kredi harcanmaz.

Dudak senkronu için [Rhubarb Lip Sync](https://github.com/DanielSWolf/rhubarb-lip-sync) (ücretsiz, yerel):

```bash
python -X utf8 araclar/rhubarb_kur.py   # son sürümü indirip araclar/bin/rhubarb/ altına açar (ya da RHUBARB_PATH)
```

Kurulu değilse ağız şekilleri ses yüksekliğinden kabaca tahmin edilir (derleme uyarır).

Müzik isteğe bağlıdır: parçaları `muzik/` klasörüne koy, `muzik/parcalar.json` = `{"tracks": [{"id", "file"}]}`,
`episode.json` > `music` cue listesi (`araclar/build_essay.py` başındaki açıklama). Müzik anlatım altında otomatik
kısılır.

Efektler: çekimde `"sfx": ["boom", {"name": "squish.wav", "at": 1.2, "gain": -6}]`. Yerleşik `boom`, `sting`, `keys`
sentezdir; diğer adlar dosyadır ve önce projenin `medya/sfx/` klasöründe, sonra çalışma alanının `sfx/` klasöründe
aranır (wav, mp3, ogg). ElevenLabs ile efekt üretmek kredi harcar; komut önce tahmini krediyi basar, yalnızca `--onay`
ile üretir: `bun run sfx <id> "cartoon squish" squish.wav --sure 1.5 --onay`.

## Dikey video (Shorts) ve altyazı

`episode.json` > `"width": 1080, "height": 1920` 9:16 dikey video üretir (varsayılan 1920x1080; başka boyut hata
verir). Render, editör önizlemesi ve zaman çizelgesi küçük resimleri boyuta uyar. Eski çekim türleri 16:9 için
tasarlanmıştır; dikey karede yalnızca genişliğe/yüksekliğe göre çizdikleri kadar yer kaplar.

Kelime vurgulu, videoya gömülü altyazı: `"captions": {"style": "pop", "y": 0.62, "colors": {"<who>": "#ffd23f"}}`.
Anlatımı olan her çekimde en fazla 3 kelimelik parçalar görünür, söylenen kelime konuşanın renginde büyüyüp küçülür.
Metin Shorts arayüzünün güvenli alanında kalır; bir çekimi dışarıda bırakmak için çekime `"captions": false` yaz.

### Kodla çizilen çizgi film

`shot.type: "toon"`: medya klasöründeki JSON rigleri (kemik hiyerarşisi, SVG parça yolları, IK kollar/bacaklar,
ağız/göz/kaş şekilleri, ifadeler) kod değiştirmeden canlandırır. `actors: [{who, rig: "rigs/karakter.json",
x: 0.5, y: 0.8, keys: [[0, {expr: "neutral"}], [1, {expr: "happy", arms: {r: "wave"}}]]}]`.
`bg` görsel/paralaks katmanları, akıcı `cam`, vektör `fx`, nesne rigleri `props`, üst durum satırı `status`,
12 Hz pozlar `onTwos` desteklenir. Koyu kahverengi değişken kalınlıklı mürekkep, hafif kaymış düz renkler,
cel gölge ve kâğıt dokusu; `who` konuşanın fonem ağızlarını ve kelime başı kafa/kaş vurgusunu izler.
Sahne ve rig alanlarının tam sözleşmesi: `src/belgesel/toon/toon.js` başındaki açıklama.
Rig, arka plan ve nesne dosyaları bölüm/seri medyasıdır; ortak klasör için `media_dir: "../seri/medya"` kullanılabilir.

Rig inceleme: `bun run toon-lab <rig.json> [--out dir] [--bg resim] [--no-video]` → ifade/ağız model sayfası ve
4 sn 1080x1920 yürüyüş/konuşma mp4'ü (`build/toon-lab/`). Sahne testi: `bun run toon-lab --scene spec.json
--media <media_dir> --stills 0.5,2 [--timeline timeline.json]` veya `--video test.mp4 --dur 4`.

## Komutlar

| Komut | Ne yapar |
| --- | --- |
| `bun run editor <id> [--port 5170]` | editörü açar (id vermezsen projeleri listeler) |
| `bun run liste` | projeler |
| `bun run yeni <id> [--baslik "..."]` | yeni proje |
| `bun run kur <id> [--offline \| --cost]` | ses + zaman çizelgesi + altyazı derlemesi |
| `bun run render <id> [--stills 3,12.5 \| --shots s02,s03]` | mp4 (ya da kontrol kareleri / yalnızca bazı çekimler) |
| `bun run yorumlar <id> [--hepsi]` | açık yorumlar (JSON) |
| `bun run kaydet <id> <dosya.json>` | düzenlenmiş episode'u yedekleyerek yazar ve doğrular |
| `bun run yanitla <id> <yorum-id> --metin "..." [--durum yapildi\|soru] [--once <yedek>]` | AI yanıtı |
| `bun run analiz <id>` | kaynak kliplerdeki kesmeler / yüzler / diyalog (`opencv-python`, `faster-whisper` gerekir) |
| `bun run duzelt <id> [--apply]` | analize göre otomatik kurgu düzeltmeleri |
| `bun run sfx <id> "<istem>" <ad.wav> [--sure s] [--onay]` | ElevenLabs efekti `medya/sfx/` içine (kredi: yalnızca `--onay` ile) |
| `bun run toon-lab <rig.json> [--out dir] [--bg resim] [--no-video]` | rig model sayfası + 4 sn hareket testi |

## Çalışma alanı

Projeler varsayılan olarak bu depo klasöründe tutulur (git'e girmez):

```
videolar/<klasör>/episode.json   videolar/<klasör>/medya/   videolar/<klasör>/yorumlar.json   videolar/<klasör>/_gecmis/
build/<id>/    (timeline.json, audio.wav, önizleme önbellekleri)
cache/         (TTS ve Rhubarb önbelleği)      muzik/      sfx/ (efekt kütüphanesi)      out/ (mp4, srt)
```

Başka bir klasördeki projeler için her komuta `--root <klasör>` ekle ya da `KURGU_ROOT` ortam değişkenini ayarla:

```bash
bun run editor bolum-03 --root "D:/Videolarim"
```

## Lisanslar

Kod: kişisel kullanım (özel depo). `assets/fonts/` altındaki yazı tipleri SIL Open Font License 1.1 ile dağıtılır
(lisans metinleri yanlarında; Anton ve Rakkas da OFL'dir). Kullandığın video, görsel ve müziklerin lisansı senin
sorumluluğundadır.
