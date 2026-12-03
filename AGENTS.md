# editbay: guide for the AI assistant

This repository is a local video editor that renders the user's video from a JSON file you write. The user watches it
in the browser (`bun run editor <id>`) and leaves time-stamped comments; you write `episode.json` and close the
comments. The editor shows file changes immediately, no restart needed.

## Rules

1. **Write episode.json only with `bun run save <id> <file.json>`.** It validates (id, unique shot ids, the edit
   fitting the timeline), keeps a backup in `_history/` and preserves the spelling of unchanged numbers (`1.0` stays
   `1.0`; the ElevenLabs cache key depends on it). Flow: read the file → edit a copy in a temporary file → `save`.
   The `backup` name in the output is the `--before` value of your comment reply.
2. **Do not spend credits.** In an ElevenLabs project, show the user the output of `bun run build <id> --cost` and get
   their approval before producing new narration. Without approval run only `bun run build <id> --offline` (if a chunk
   is not cached it stops without producing anything). In Kokoro projects `--offline` is always fine.
3. **Rebuild when the timing changes.** If `save` prints `timingChanged: true` (`vo`, `lead`, `hold`, `min`,
   `dialogue`, `sfx`, `voice`, `music` or `outro` changed), run `bun run build <id> --offline`; the timeline and the
   audio update after that.
4. **Do not invent media.** Use only files that exist under `videos/<folder>/<media_dir>/` (`src` is relative to that
   folder). Get durations with `ffprobe`: a clip part cannot run past its source (`in + part length × rate`); the same
   file may be reused in an episode only in non-overlapping ranges (the render fails otherwise).
5. **Check your work.** After a visual change, render frames with `bun run render <id> --stills 3.5,12`
   (`build/<id>/stills/`) and look at them; the editor's red markers (`build/<id>/editor/lint.json`) are edit errors.

## Comment loop

```bash
bun run comments <id>                  # open comments: {id, t0, t1 (video seconds), shot, text, replies, ...}
# fix the shots involved → bun run save <id> /tmp/ep.json → (if needed) bun run build <id> --offline
bun run reply <id> <comment-id> --text "what changed" --before <backup-name>      # status: done
bun run reply <id> <comment-id> --text "did you mean: ...?" --status question     # ask when unsure
```

Touch only the shots the comment points at. `t0`/`t1` are video times; `build/<id>/timeline.json`
(`shots[].start/end`) tells you which shot they fall into.

## Files

| Path | Contents |
| --- | --- |
| `videos/<folder>/episode.json` | what is on screen (written by you) |
| `videos/<folder>/media/` | the user's clips and images (`media_dir`) |
| `videos/<folder>/comments.json` | comments (change them through the CLI) |
| `build/<id>/timeline.json` | start/end of every shot, narration and word times (written by the build) |
| `build/<id>/narration.json` | sentence times |
| `out/<id>.mp4`, `out/<id>.srt` | render and subtitles |

For another workspace add `--root <folder>` to every command (or set `EDITBAY_ROOT`).

## episode.json

Example: `videos/example/episode.json`.

```jsonc
{
  "id": "my-video", "title": "Title", "fps": 30, "width": 1920, "height": 1080,
  "media_dir": "media",
  "look": "modern",            // colour palette and look of the title cards
  "transitions": "cut",        // hard cuts; a shot with "dip": true opens from black
  "voice": {"engine": "kokoro", "voice": "af_heart", "speed": 1.0},
  "music": [ ... ],            // optional; see the docstring at the top of tools/build_essay.py
  "outro": {"fade": 9, "lift": 1.2, "hold": 1.5},   // optional; music swells and fades after the last sentence (needs narration)
  "shots": [
    {
      "id": "s01",                          // unique, never changes
      "vo": "Narration sentence. [pause:0.6] More.",   // without it the shot lasts "min" seconds
      "lead": 0.1, "hold": 0.3,             // silence before / after the narration (s)
      "min": 3.0,                           // minimum length (s)
      "sfx": "boom",                        // boom | sting | keys (optional)
      "source": "Source · 2026",            // small source line at the bottom left (optional)
      "shot": { "type": "clip", "src": "clip.mp4", "in": 4.2, "zoom": "push" }
    }
  ]
}
```

Shot length = `lead + narration + hold` (at least `min`). To time something to a word of the narration, use
`{"word": "word", "delay": 0.1, "nth": 1}` in place of any number.

### Cuts inside a shot

```json
"shot": { "type": "clip", "src": "a.mp4", "in": 2.0,
  "cuts": [ { "at": 1.6, "shot": { "type": "photo", "src": "b.jpg" }, "fx": "whip" } ] }
```

`at` = seconds from the start of the shot; `fx`: `punchIn` | `punchOut` | `whip` | `flash` | `null`. Details: the
comment at the top of `src/render/compose.js` (kinetic text, ink marks, card titles, show dialogue `dialogue`).

### Shot types

The fields are the parameters of the function of the same name in `src/render/essay_shots.js` and
`src/render/shots.js` (read it together with the comment above it).

| Type | Fields |
| --- | --- |
| `clip` | `src`, `in` (source second), `rate`, `zoom` (`push` `pull` `in` `out` `snap`), `from`/`to` `{x, y, z}` (camera; 0–1 of the frame, z ≥ 1), `matte`, `grade` |
| `photo` | `src`, `from`/`to` `{x, y, z}` (slow camera) |
| `title` | `lines` [text], `accent` (index of the highlighted line), `at` [seconds per line], `case` (`asis`) |
| `stat` | `value` / `display`, `prefix`, `suffix`, `decimals`, `label`, `sub`, `was`, `from` |
| `quote` | `text`, `by`, `source`, `mark` [highlighted words] |
| `points` | `title`, `items` [text], `at` [seconds] |
| `bars` | `title`, `items` [{label, value}], `unit`, `source` |
| `lineChart` | `title`, `series` [{label, color, points [[x, y]]}], `xTicks`, `yMin`, `yMax`, `yFormat`, `annotate` |
| `newsCard` | `outlet`, `date`, `headline`, `deck`, `quote`, `by`, `mark` |
| `comments` | `header`, `items` |
| `chat` | `prompt`, `reply`, `outputs`, `cps` |
| `feed`, `inbox`, `ladder`, `split`, `columns`, `clock`, `hookWall` | see the function signature |
| `questionCard`, `dateCard`, `headline`, `counter`, `list`, `drawing`, `black` | `shots.js` |
| `stick` (`stick.js`), `myth`, `desk`, `welcomeWall` `chalkboard` `gazeRoom` `trolley` `ledger` `door` (`scene_shots.js`), `sis*` (`sisyphus_shots.js`), `an*` (`animatic_shots.js`) | the comment at the top of the file |

Before using a type you are not sure about, render a single frame with `bun run render <id> --stills <t>` and look.

## Commands

```bash
bun run list | new <id> [--title ".."] | build <id> [--offline|--cost] | render <id> [--stills t1,t2|--shots s1,s2]
bun run comments <id> | save <id> <file> | reply <id> <comment-id> --text ".." [--status ..] [--before ..]
bun run analyze <id> | fix <id> [--apply]
```
