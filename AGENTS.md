# Kurgu Masası: AI asistan rehberi

Bu depo, kullanıcının videosunu senin yazdığın bir JSON dosyasından üreten yerel bir video editörüdür. Kullanıcı
tarayıcıda (`bun run editor <id>`) izler, zamana yorum bırakır; sen `episode.json`'u yazar ve yorumları
kapatırsın. Editör dosya değişikliklerini anında gösterir, yeniden başlatmak gerekmez.

## Kurallar

1. **episode.json'u yalnızca `bun run kaydet <id> <dosya.json>` ile yaz.** Doğrular (id, benzersiz çekim id'leri,
   kurgunun timeline'a oturması), `_gecmis/`'e yedek alır ve değişmeyen sayıların yazımını korur (`1.0` → `1.0`;
   ElevenLabs önbellek anahtarı buna bağlı). Akış: dosyayı oku → kopyasını geçici bir dosyada düzenle → `kaydet`.
   Çıktıdaki `backup` adı, yorum yanıtındaki `--once` değeridir.
2. **Kredi harcama.** ElevenLabs projesinde yeni anlatım/replik üretmeden önce `bun run kur <id> --cost` çıktısını
   (ses başına kredi) kullanıcıya göster ve onay al. Onaysız yalnızca `bun run kur <id> --offline` çalıştır (hangi
   seste olursa olsun önbellekte olmayan parça varsa hiçbir şey üretmeden durur). Kokoro projelerinde `--offline`
   serbesttir. `bun run sfx` de kredi harcar: `--onay`'ı yalnızca kullanıcı tahmini krediyi onaylayınca ekle.
3. **Zamanlama değişince kur.** `kaydet` çıktısında `timingChanged: true` ise (`vo`, `lines`, `lead`, `hold`, `min`,
   `dialogue`, `sfx`, `voice`, `voices`, `music`, `outro`, `width`, `height` değişti) `bun run kur <id> --offline`
   çalıştır; timeline ve ses ondan sonra güncellenir.
4. **Medyayı uydurma.** Yalnızca `videolar/<klasör>/<media_dir>/` altında var olan dosyaları kullan (`src` bu klasöre
   göre yoldur). Süreleri `ffprobe` ile öğren: bir klip parçası `in + parça süresi × rate` kaynak süresini aşamaz;
   aynı dosya bir bölümde yalnızca çakışmayan aralıklarla tekrar kullanılabilir (render hata verir).
5. **Kontrol et.** Görsel değişiklikten sonra `bun run render <id> --stills 3.5,12` ile kareleri üret
   (`build/<id>/stills/`) ve bak; editörün kırmızı işaretleri (`build/<id>/editor/lint.json`) kurgu hatalarıdır.

## Yorum döngüsü

```bash
bun run yorumlar <id>                  # açık yorumlar: {id, t0, t1 (video saniyesi), shot, text, replies, ...}
# ilgili çekimleri düzelt → bun run kaydet <id> /tmp/ep.json → (gerekirse) bun run kur <id> --offline
bun run yanitla <id> <yorum-id> --metin "ne değişti" --once <backup-adı>        # durum: yapildi
bun run yanitla <id> <yorum-id> --metin "şunu mu kastettin: ...?" --durum soru  # emin değilsen sor
```

Yalnızca yorumun işaret ettiği çekimlere dokun. `t0`/`t1` video zamanıdır; hangi çekime düştüğünü
`build/<id>/timeline.json` (`shots[].start/end`) söyler.

## Dosyalar

| Yol | İçerik |
| --- | --- |
| `videolar/<klasör>/episode.json` | ekranda ne var (senin yazdığın) |
| `videolar/<klasör>/medya/` | kullanıcının klipleri ve görselleri (`media_dir`) |
| `videolar/<klasör>/yorumlar.json` | yorumlar (CLI ile değiştir) |
| `build/<id>/timeline.json` | her çekimin başlangıç/bitişi, anlatım ve kelime zamanları, repliklerin ağız şekilleri (derleme üretir) |
| `build/<id>/narration.json` | cümle zamanları |
| `out/<id>.mp4`, `out/<id>.srt` | render ve altyazı |

Başka bir çalışma alanında her komuta `--root <klasör>` eklenir (ya da `KURGU_ROOT`).

## episode.json

Örnek: `videolar/ornek/episode.json`.

```jsonc
{
  "id": "benim-videom", "title": "Başlık", "fps": 30, "width": 1920, "height": 1080,   // ya da 1080x1920 (9:16 Shorts)
  "media_dir": "medya",
  "look": "modern",            // renk paleti ve yazı kartlarının görünümü
  "transitions": "cut",        // sert kesme; "dip": true olan çekim karartmayla açılır
  "voice": {"engine": "kokoro", "voice": "af_heart", "speed": 1.0},
  "music": [ ... ],            // isteğe bağlı; araclar/build_essay.py başındaki açıklama
  "outro": {"fade": 9, "lift": 1.2, "hold": 1.5},   // isteğe bağlı; son cümleden sonra müzik açılıp söner (anlatım gerekir)
  "captions": {"style": "pop", "y": 0.62, "colors": {"<who>": "#ffd23f"}},   // isteğe bağlı; gömülü kelime vurgulu altyazı
  "shots": [
    {
      "id": "s01",                          // benzersiz, değişmez
      "vo": "Anlatım cümlesi. [pause:0.6] Devamı.",   // yoksa çekim "min" saniye sürer
      "lead": 0.1, "hold": 0.3,             // anlatımdan önce / sonra sessizlik (s)
      "min": 3.0,                           // en kısa süre (s)
      "sfx": "boom",                        // boom | sting | keys, dosya adı ya da liste (aşağıda; isteğe bağlı)
      "source": "Kaynak · 2026",            // sol altta küçük kaynak satırı (isteğe bağlı)
      "captions": false,                    // bu çekimde altyazı yok (isteğe bağlı)
      "shot": { "type": "clip", "src": "klip.mp4", "in": 4.2, "zoom": "push" }
    }
  ]
}
```

Çekim süresi = `lead + anlatım + hold` (en az `min`). Anlatım cümlesinde geçen bir kelimeye zamanlama:
herhangi bir sayı yerine `{"word": "kelime", "delay": 0.1, "nth": 1}`.

Boyut: 1920x1080 (varsayılan) ya da 1080x1920; eski çekim türleri 16:9 için çizilir, dikeyde kareyi doldurmayabilir.
`captions`: anlatımı olan her çekimde (`timeline.json` `shots[].words`) en fazla 3 kelimelik parçalar, söylenen kelime
`colors[who]` renginde (varsayılan sarı); `y` = metin merkezinin kare yüksekliğine oranı. Metin Shorts güvenli alanında
kalır (1080x1920: üst 288, alt 672, sol 48, sağ 192 px). Ayrıntı: `src/belgesel/captions.js` başındaki açıklama.

### Replikler (çok sesli) ve efektler

```jsonc
"voices": {                                  // üst düzey; her ses `voice` ile aynı alanlar (kokoro | elevenlabs)
  "anlatici": {"engine": "elevenlabs", "voice_id": "...", "model_id": "eleven_v4", "settings": {...}},
  "cirak":    {"engine": "elevenlabs", "voice_id": "...", "model_id": "eleven_v4"}
},
"shots": [{ "id": "s01",
  "lines": [                                 // "vo" yerine (ikisi ya da dialogue ile birlikte olmaz)
    {"who": "cirak", "text": "I built a shelter!"},
    {"who": "anlatici", "text": "[sighs] That's not a shelter. [pause:0.3] [deadpan] That's a pile of sticks.", "gap": 0.15}
  ],
  "sfx": ["boom", {"name": "squish.wav", "at": 1.2, "gain": -6}, {"name": "pop", "at": {"word": "soap", "delay": 0}}],
  "shot": { ... } }]
```

- Her replik kendi sesiyle ayrı seslendirilir; çekim süresi = `lead` + replikler (aralarında `gap` sn sessizlik,
  vars. 0,12; ilk replikte yok sayılır) + `hold` (en az `min`). `[pause:N]` replik içinde de çalışır.
- Ses etiketleri (ElevenLabs `eleven_v4` / `eleven_v3`): `[sighs]`, `[deadpan]`, `[whispers]`, `[screaming]` gibi
  `[pause:N]` dışındaki her `[..]` `vo` ve replik metninde TTS'e gider; kelimelerde, altyazıda, SRT'de ve
  `lines[].text`'te görünmez. Etiket karakterleri krediye sayılır (`--cost` sayar). Kokoro'da etiketler atılır.
- Tempo: ses ayarında `"tempo": 1.12` (0,8-1,3; replikte `"tempo"` onu ezer) sesi perdeyi koruyarak hızlandırır.
  Yereldir: TTS isteğine ve önbelleğe girmez, kredi harcamaz; değiştirdikten sonra `kur --offline` yeter. Kelime
  zamanları ve ağız şekilleri gerilmiş sesten gelir; `[pause:N]` ve `gap` aynı kalır.
- timeline.json: çekimin `words` öğeleri konuşanı (`who`) taşır; `lines` = [{`who`, `text`, `start`, `end`,
  `mouth`: [[t, şekil]]}] (mutlak video saniyesi, Rhubarb şekilleri A-H, X). Rhubarb kurulu değilse (`python -X utf8
  araclar/rhubarb_kur.py`) derleme uyarır ve şekilleri ses yüksekliğinden kabaca tahmin eder.
- `sfx` öğesi: yerleşik (`boom`, `sting`, `keys`) ya da dosya; dosya önce `<media_dir>/sfx/`, sonra çalışma alanı
  `sfx/` klasöründe aranır (uzantısız ad `.wav`/`.mp3`/`.ogg` ile). `at` = çekim başından saniye ya da kelime
  referansı; `gain` dB (efektler arası göreli). Olmayan dosyayı yazma: ad bulunamazsa `kur` hata verir. Yeni efekt:
  `bun run sfx <id> "<istem>" <ad.wav> [--sure s]` tahmini krediyi basar, `--onay` ile üretir.

### Bir çekimin içinde kesmeler

```json
"shot": { "type": "clip", "src": "a.mp4", "in": 2.0,
  "cuts": [ { "at": 1.6, "shot": { "type": "photo", "src": "b.jpg" }, "fx": "whip" } ] }
```

`at` = çekim başından saniye; `fx`: `punchIn` | `punchOut` | `whip` | `flash` | `null`. Ayrıntı: `src/belgesel/compose.js`
başındaki açıklama (kinetic yazı, ink işaretleri, card başlıkları, dizi diyaloğu `dialogue`).

### Çekim türleri

Alanlar, `src/belgesel/essay_shots.js` ve `src/belgesel/shots.js` içindeki aynı adlı fonksiyonun parametreleridir
(üstündeki açıklamayla birlikte oku).

| Tür | Alanlar |
| --- | --- |
| `clip` | `src`, `in` (kaynak saniyesi), `rate`, `zoom` (`push` `pull` `in` `out` `snap`), `from`/`to` `{x, y, z}` (kamera; 0–1 kare oranı, z ≥ 1), `matte`, `grade` |
| `photo` | `src`, `from`/`to` `{x, y, z}` (yavaş kamera) |
| `title` | `lines` [metin], `accent` (vurgulu satır indeksi), `at` [satır başına saniye], `case` (`asis`) |
| `stat` | `value` / `display`, `prefix`, `suffix`, `decimals`, `label`, `sub`, `was`, `from` |
| `quote` | `text`, `by`, `source`, `mark` [vurgulu kelimeler] |
| `points` | `title`, `items` [metin], `at` [saniye] |
| `bars` | `title`, `items` [{label, value}], `unit`, `source` |
| `lineChart` | `title`, `series` [{label, color, points [[x, y]]}], `xTicks`, `yMin`, `yMax`, `yFormat`, `annotate` |
| `newsCard` | `outlet`, `date`, `headline`, `deck`, `quote`, `by`, `mark` |
| `comments` | `header`, `items` |
| `chat` | `prompt`, `reply`, `outputs`, `cps` |
| `feed`, `inbox`, `ladder`, `split`, `columns`, `clock`, `hookWall` | fonksiyon imzasına bak |
| `questionCard`, `dateCard`, `headline`, `counter`, `list`, `drawing`, `black` | `shots.js` |
| `stick` (`stick.js`), `myth`, `desk`, `welcomeWall` `chalkboard` `gazeRoom` `trolley` `ledger` `door` (`scene_shots.js`), `sis*` (`sisyphus_shots.js`), `an*` (`animatik_shots.js`) | ilgili dosyanın başındaki açıklama |
| `toon` | `bg` (görsel veya `[{src, depth, front}]` paralaks), `cam`, `shake`, `actors` `[{id, who, rig, x, y, s, keys}]`, `props`, `fx`, `status`, `onTwos`; rig JSON ve sahne biçimi: `src/belgesel/toon/toon.js` başındaki açıklama |

Emin olmadığın bir türü kullanmadan önce `bun run render <id> --stills <t>` ile tek kare üretip bak.

`toon`: rigler `media_dir/rigs/*.json`, arka planlar `media_dir/bg/` içindedir; aynı seri medyası için `media_dir`
`../seri/medya` olabilir. Aktörün `who` değeri replikteki konuşanı eşler; ağız `timeline.shots[].lines[].mouth`
fonemlerinden gelir. Konumlar kare oranı; rig koordinatları ayaklar arasında (0,0), yukarı negatif. Kemikler,
iki parçalı IK kollar/bacaklar (dört bacak da olur), SVG parçaları, ağız/göz/kaş swap setleri, ifadeler, poz anahtarları
ve yay hareketi veriyle tanımlanır. Motor karakter adı içermez; bütün karakter/nesne tasarımları bölüm medyasıdır.
`bun run toon-lab <rig.json> [--out dir] [--bg resim] [--no-video]`: model sayfası + 1080x1920, 4 sn yürüyüş/konuşma
testi (`build/toon-lab/`). Özel sahne: `bun run toon-lab --scene spec.json --media <media_dir> --stills 0.5,2`
veya `--video test.mp4 --dur 4`; `--timeline timeline.json` gerçek ağız/kelime ipuçlarını kullanır.

## Komutlar

```bash
bun run liste | yeni <id> [--baslik ".."] | kur <id> [--offline|--cost] | render <id> [--stills t1,t2|--shots s1,s2]
bun run yorumlar <id> | kaydet <id> <dosya> | yanitla <id> <yorum-id> --metin ".." [--durum ..] [--once ..]
bun run analiz <id> | duzelt <id> [--apply] | sfx <id> "<istem>" <ad.wav> [--sure s] [--onay]
```
