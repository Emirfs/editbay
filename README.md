# editbay

**A local video editor where your AI assistant writes the edit as JSON and you review it in the browser.**

![The editbay editor: live preview, comment thread with AI replies, and a multi-track timeline](docs/images/editor-comments.png)

A video in editbay is a single file, `episode.json`: which shot runs how long, which second of which clip is on screen,
title cards, charts, transitions, narration text. Your own coding assistant (Claude Code, Codex, Cursor, ...) writes
that file. You watch the result in a browser editor, leave comments pinned to moments in the video and make small
fixes by hand. The assistant reads the comments, edits the file, replies, and the editor updates live.

```
add media  ──►  AI writes episode.json  ──►  watch, leave comments  ──►  AI fixes  ──►  render (mp4)
```

## What makes it different

- **The edit is code, not a project file.** Everything on screen is drawn by JavaScript from `episode.json`. An LLM can
  read and write it, diff it, and reason about it; you can version it with git.
- **The human reviews, the AI edits.** Comments are time-stamped (a point or an I/O range) and tied to a shot. The
  assistant picks them up from the command line, fixes the shots involved and answers in the thread (`done` or a
  `question`). A **Before** button shows the edit as it was before the AI's change.
- **The preview is the render.** The browser preview runs the same drawing code as the final mp4 render, so what you
  see in the editor is what ends up in the video. No proxy timeline, no export surprises.
- **Local and private.** Bun + FFmpeg + Python on your machine. Narration can use the free local Kokoro voice;
  ElevenLabs is optional and never spends credits behind your back.
- **Edit checks.** A built-in linter marks problems on the timeline (shots that are too short or held too long, fast
  zooms, zooms that miss a face, dialogue cut mid-word, out-of-sync lips) and `bun run fix` can apply automatic fixes.

<table>
  <tr>
    <td><img src="docs/images/editor-part.png" alt="Part inspector: source clip, in point, speed, zoom and camera fields of the selected part"></td>
    <td><img src="docs/images/editor-media.png" alt="Media tab: the project's clips and images with proxy status"></td>
  </tr>
  <tr>
    <td>Part tab: hand-tune the selected part (source, in point, speed, zoom, camera, cut transition).</td>
    <td>Media tab: drop files on the page; 540p proxies are prepared in the background.</td>
  </tr>
</table>

## Quick start

Requirements:

- [Bun](https://bun.sh) 1.1+
- [FFmpeg](https://ffmpeg.org) (`ffmpeg` and `ffprobe` on your PATH)
- Python 3.10+ (builds the audio and the timeline)

```bash
git clone https://github.com/Emirfs/editbay.git
cd editbay
bun install          # if it leaves an empty folder on some Windows setups: npm install
pip install -r requirements.txt
bun run editor example
```

Open `http://127.0.0.1:5170`. On the first start the audio and timeline are built in a few seconds, then the editor
appears. The example project uses short synthetic clips generated with FFmpeg (no copyrighted footage).

If Python lives somewhere else (a virtual environment, for example), point `EDITBAY_PYTHON` at it.

### Your own video

```bash
bun run new my-video --title "My video"   # videos/my-video/episode.json + media/
bun run editor my-video
```

1. **Add media.** Drag videos and images onto the editor page or use **Add files** in the Media tab. Files are copied
   into `videos/my-video/media/`; files you copy there by hand show up too.
2. **Point your AI at the repo.** Open your assistant in this folder and say what you want ("cut a 2-minute intro
   from the clips in the media folder and write the narration"). It reads [`AGENTS.md`](AGENTS.md), which documents
   the file format, the shot types, the commands and the comment loop. Claude Code picks it up through `CLAUDE.md`.
3. **Watch and comment.** Press `C` while playing (or set a range with `I`/`O` first), type what should change. Then
   tell the assistant to "handle the open comments".
4. **Fix by hand when it's faster.** Split with `S`, drag a cut edge, change camera/zoom/in point in the Part tab, or
   put a file from the Media tab into the selected part. Every save keeps a backup in `_history/`.
5. **Render.** `bun run render my-video` writes `out/my-video.mp4` and `out/my-video.srt`.

## How episode.json works

```jsonc
{
  "id": "my-video", "title": "My video", "fps": 30, "width": 1920, "height": 1080,
  "media_dir": "media",
  "look": "modern",                  // colour palette and title-card style
  "voice": {"engine": "kokoro", "voice": "af_heart", "speed": 1.0},
  "shots": [
    {
      "id": "s01",
      "vo": "Narration for this shot. [pause:0.6] More.",   // optional; without it the shot lasts `min` seconds
      "lead": 0.1, "hold": 0.3, "min": 3.0,                // silence before/after the narration, minimum length
      "shot": { "type": "clip", "src": "intro.mp4", "in": 4.2, "zoom": "push",
                "cuts": [ { "at": 1.6, "shot": { "type": "photo", "src": "map.jpg" }, "fx": "whip" } ] }
    },
    { "id": "s02", "min": 4, "shot": { "type": "stat", "display": "3", "label": "steps to a video" } }
  ]
}
```

- A video is a list of **shots**. Shot length = `lead + narration + hold`, at least `min`.
- Each shot has one visual (`shot`) and optional **cuts** inside it (`at` seconds in, with an `fx` such as `whip`,
  `flash`, `punchIn`).
- Visual types include footage (`clip`, `photo`) and code-drawn graphics: `title`, `stat`, `quote`, `points`, `bars`,
  `lineChart`, `newsCard`, `chat`, kinetic text, ink marks, stick-figure scenes and more. The full table is in
  [`AGENTS.md`](AGENTS.md); each type is a function in `src/render/`.
- Any number can be tied to a word of the narration: `{"word": "forever", "delay": 0.1}`.
- Narration engines: Kokoro (local, free) or ElevenLabs (`ELEVENLABS_API_KEY`). The editor only ever builds with
  `--offline`; `bun run build <id> --cost` shows what new narration would cost before you generate it.
- Optional music cues go in `music` (tracks in `music/tracks.json`); the music ducks under narration automatically.

See [`videos/example/episode.json`](videos/example/episode.json) for a complete small project.

## How the AI loop works

```bash
bun run comments my-video                         # open comments as JSON: {id, t0, t1, shot, text, replies, ...}
# the assistant edits a copy of episode.json, then:
bun run save my-video /tmp/ep.json                # validates, backs up to _history/, prints timingChanged
bun run build my-video --offline                  # only if the timing changed
bun run reply my-video <comment-id> --text "Moved the cut to 2.2 s" --before <backup>
bun run reply my-video <comment-id> --text "Shorter, or a different quote?" --status question
```

The editor watches the files: a saved episode, a new timeline or a reply appears in the browser right away. Your own
unsaved edits are never overwritten silently; the editor asks whether to keep yours or take theirs.

## Commands

| Command | What it does |
| --- | --- |
| `bun run editor <id> [--port 5170]` | open the editor (without an id it lists the projects) |
| `bun run list` | list projects |
| `bun run new <id> [--title "..."]` | create a project |
| `bun run build <id> [--offline \| --cost]` | build audio, timeline and subtitles |
| `bun run render <id> [--stills 3,12.5 \| --shots s02,s03]` | render the mp4 (or still frames / only some shots) |
| `bun run comments <id> [--all]` | open comments as JSON |
| `bun run save <id> <file.json>` | write an edited episode with a backup and validation |
| `bun run reply <id> <comment-id> --text "..." [--status done\|question] [--before <backup>]` | AI reply to a comment |
| `bun run analyze <id>` | source cuts / faces / dialogue analysis (needs `opencv-python`, `faster-whisper`) |
| `bun run fix <id> [--apply]` | automatic edit fixes based on the analysis |

## Workspace

Projects live in this repository folder by default (ignored by git, except the example):

```
videos/<folder>/episode.json   videos/<folder>/media/   videos/<folder>/comments.json   videos/<folder>/_history/
build/<id>/    (timeline.json, audio.wav, preview caches)
cache/         (TTS cache)      music/      out/ (mp4, srt)
```

For projects elsewhere add `--root <folder>` to any command or set `EDITBAY_ROOT`:

```bash
bun run editor episode-03 --root "D:/Videos"
```

## License

Code: [Apache License 2.0](LICENSE), copyright 2026 Emir Furkan Sarı. The fonts in `assets/fonts/` are distributed
under the SIL Open Font License 1.1 (license texts next to them; Anton and Rakkas are OFL too). You are responsible
for the licenses of the videos, images and music you use.
