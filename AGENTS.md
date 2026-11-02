# Kurgu Masası: AI asistan rehberi

Bu depo, kullanıcının videosunu senin yazdığın bir JSON dosyasından üreten yerel bir video editörüdür. Kullanıcı
tarayıcıda (`bun run editor <id>`) izler, zamana yorum bırakır; sen `episode.json`'u yazar ve yorumları
kapatırsın. Editör dosya değişikliklerini anında gösterir, yeniden başlatmak gerekmez.

## Kurallar

1. **episode.json'u yalnızca `bun run kaydet <id> <dosya.json>` ile yaz.** Doğrular (id, benzersiz çekim id'leri,
   kurgunun timeline'a oturması), `_gecmis/`'e yedek alır ve değişmeyen sayıların yazımını korur (`1.0` → `1.0`;
   ElevenLabs önbellek anahtarı buna bağlı). Akış: dosyayı oku → kopyasını geçici bir dosyada düzenle → `kaydet`.
   Çıktıdaki `backup` adı, yorum yanıtındaki `--once` değeridir.
2. **Kredi harcama.** ElevenLabs projesinde yeni anlatım üretmeden önce `bun run kur <id> --cost` çıktısını kullanıcıya
   göster ve onay al. Onaysız yalnızca `bun run kur <id> --offline` çalıştır (önbellekte olmayan parça varsa hiçbir
   şey üretmeden durur). Kokoro projelerinde `--offline` serbesttir.
3. **Zamanlama değişince kur.** `kaydet` çıktısında `timingChanged: true` ise (`vo`, `lead`, `hold`, `min`,
   `dialogue`, `sfx`, `voice`, `music`, `outro` değişti) `bun run kur <id> --offline` çalıştır; timeline ve ses
   ondan sonra güncellenir.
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
| `build/<id>/timeline.json` | her çekimin başlangıç/bitişi, anlatım ve kelime zamanları (derleme üretir) |
| `build/<id>/narration.json` | cümle zamanları |
| `out/<id>.mp4`, `out/<id>.srt` | render ve altyazı |

Başka bir çalışma alanında her komuta `--root <klasör>` eklenir (ya da `KURGU_ROOT`).

## episode.json

Örnek: `videolar/ornek/episode.json`.

```jsonc
{
  "id": "benim-videom", "title": "Başlık", "fps": 30, "width": 1920, "height": 1080,
  "media_dir": "medya",
  "look": "modern",            // renk paleti ve yazı kartlarının görünümü
  "transitions": "cut",        // sert kesme; "dip": true olan çekim karartmayla açılır
  "voice": {"engine": "kokoro", "voice": "af_heart", "speed": 1.0},
  "music": [ ... ],            // isteğe bağlı; araclar/build_essay.py başındaki açıklama
  "outro": {"fade": 9, "lift": 1.2, "hold": 1.5},   // isteğe bağlı; son cümleden sonra müzik açılıp söner (anlatım gerekir)
  "shots": [
    {
      "id": "s01",                          // benzersiz, değişmez
      "vo": "Anlatım cümlesi. [pause:0.6] Devamı.",   // yoksa çekim "min" saniye sürer
      "lead": 0.1, "hold": 0.3,             // anlatımdan önce / sonra sessizlik (s)
      "min": 3.0,                           // en kısa süre (s)
      "sfx": "boom",                        // boom | sting | keys (isteğe bağlı)
      "source": "Kaynak · 2026",            // sol altta küçük kaynak satırı (isteğe bağlı)
      "shot": { "type": "clip", "src": "klip.mp4", "in": 4.2, "zoom": "push" }
    }
  ]
}
```

Çekim süresi = `lead + anlatım + hold` (en az `min`). Anlatım cümlesinde geçen bir kelimeye zamanlama:
herhangi bir sayı yerine `{"word": "kelime", "delay": 0.1, "nth": 1}`.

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

Emin olmadığın bir türü kullanmadan önce `bun run render <id> --stills <t>` ile tek kare üretip bak.

## Komutlar

```bash
bun run liste | yeni <id> [--baslik ".."] | kur <id> [--offline|--cost] | render <id> [--stills t1,t2|--shots s1,s2]
bun run yorumlar <id> | kaydet <id> <dosya> | yanitla <id> <yorum-id> --metin ".." [--durum ..] [--once ..]
bun run analiz <id> | duzelt <id> [--apply]
```
