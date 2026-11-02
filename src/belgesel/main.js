// Renders a video essay from videolar/<folder>/episode.json (what is on screen),
// build/<id>/timeline.json (when) and build/<id>/audio.wav (the mix). Media lives in the episode's media_dir.
// Usage (from the repository; `bun run render ...` is the same):
//   bun src/belgesel/main.js <id> [--out file.mp4]        -> <workspace>/out/<id>.mp4
//   bun src/belgesel/main.js <id> --stills 12.5,40        -> build/<id>/stills/still-<t>.png
//   bun src/belgesel/main.js <id> --shots s05,s06 [--out file.mp4]   (only those shots, audio sliced to match)
//   <id> is the episode.json "id"; its folder under videolar/ is found automatically.
//   optional: --root <workspace> (src/lib/workspace.js); --episode-dir <dir> --build-dir <dir> override the episode
//   folder and build/<id>
//   episode.json "media_dir" (relative to the episode dir, default "media") is where photos and clips are loaded from
//   What is drawn at each time (shot types, cuts, transitions, overlays) is compose.js; this file decodes media
//   (clip_node.js, media_node.js) and writes frames.
// Checks before frame 0: every clip span (base and cuts) must fit its file (in + span x rate <= duration); a media file
// may be reused only in non-overlapping source ranges (photos: once), except directly continuing or `"callback": true`.
import { createCanvas } from '@napi-rs/canvas';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { findEpisodeDir, ROOT } from '../lib/workspace.js';
import { prepareClip, releaseClip } from './clip_node.js';
import { createComposition, MEDIA_TYPES } from './compose.js';
import { loadMedia } from './media_node.js';
import { setVoicePeaks } from './stick.js';
import { loadToonAssets } from './toon/load_node.js';

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[++i];
    else out._.push(argv[i]);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const id = args._[0];
if (!id) throw new Error('usage: bun src/belgesel/main.js <episode-id> [--stills t1,t2 | --shots s1,s2] [--out file] [--root dir]');
const epDir = resolve(args['episode-dir'] ?? findEpisodeDir(id));
const buildDir = resolve(args['build-dir'] ?? join(ROOT, 'build', id));

const readJson = (file) => {
  if (!existsSync(file)) throw new Error(`Missing file: ${file}`);
  return JSON.parse(readFileSync(file, 'utf8'));
};
const ep = readJson(join(epDir, 'episode.json'));
const tl = readJson(join(buildDir, 'timeline.json'));
const { fps, width: W, height: H, shots, segs, segIndexAt, renderAt } = createComposition(ep, tl); // frame: 16:9 or 9:16
const mediaDir = resolve(epDir, ep.media_dir ?? 'media'); // relative to the episode folder, or absolute
// stick shots open their mouths from the narration / dialogue envelope (build_essay's peaks.json)
if (existsSync(join(buildDir, 'peaks.json'))) setVoicePeaks(readJson(join(buildDir, 'peaks.json')));

// Media checks (modern look: errors). Clip spans must fit their file; a file is reused only in non-overlapping source
// ranges (photos/drawings: once), unless the segment directly continues the previous one or the shot is a callback.
{
  const durations = new Map();
  const duration = (src) => {
    if (!durations.has(src)) {
      const file = join(mediaDir, src);
      if (!existsSync(file)) throw new Error(`Missing media file: ${file}`);
      const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`ffprobe failed for ${file}: ${r.stderr}`);
      durations.set(src, parseFloat(r.stdout));
    }
    return durations.get(src);
  };
  const uses = new Map(), dups = [], overruns = [];
  const use = (src, a, b, who, free) => {
    const list = uses.get(src) ?? [];
    const clash = free ? null : list.find((u) => a < u.b - 0.05 && b > u.a + 0.05);
    if (clash) dups.push(`  ${src}: ${clash.who} [${clash.a.toFixed(2)}-${clash.b.toFixed(2)}s] and ${who} [${a.toFixed(2)}-${b.toFixed(2)}s]`);
    list.push({ a, b, who });
    uses.set(src, list);
  };
  segs.forEach((g, k) => {
    const { p, s } = g;
    if (!MEDIA_TYPES.has(p.type)) return;
    const src = p.props.src;
    const who = p === s.parts[0] && s.parts.length === 1 ? s.id : `${s.id}@${p.at}s`;
    const free = s.callback || segs[k - 1]?.p.props.src === src;
    if (p.type !== 'clip') return use(src, 0, Infinity, who, free);
    const a = p.props.in ?? 0, b = a + (g.end - g.start) * (p.props.rate ?? 1);
    if (b > duration(src) + 1 / fps) overruns.push(`  ${who}: ${src} ${a.toFixed(2)} + ${(b - a).toFixed(2)}s > ${duration(src).toFixed(2)}s`);
    use(src, a, b, who, free);
  });
  // dialogue audio taken from a range that no visual of the same shot already covers
  for (const s of shots) {
    const dl = s.dialogue;
    if (!dl) continue;
    if (dl.out > duration(dl.src) + 1e-3) overruns.push(`  ${s.id} (dialogue): ${dl.src} out ${dl.out}s > ${duration(dl.src).toFixed(2)}s`);
    const own = segs.filter((g) => g.s === s && g.p.props.src === dl.src);
    if (!own.length) use(dl.src, dl.in, dl.out, `${s.id} (dialogue)`, s.callback);
  }
  if (ep.look === 'modern') {
    const msg = [];
    if (overruns.length) msg.push(`Clip overruns (${overruns.length}): the span runs past the end of the file:\n${overruns.join('\n')}`);
    if (dups.length) msg.push(`Duplicate visuals (${dups.length}): overlapping source ranges; use another range/file or mark the later shot "callback": true:\n${dups.join('\n')}`);
    if (msg.length) throw new Error(msg.join('\n'));
  } else if (overruns.length) console.warn(`WARNING: clip overruns:\n${overruns.join('\n')}`);
  console.log(`visuals: ${uses.size} media files in ${segs.filter((g) => MEDIA_TYPES.has(g.p.type)).length} segments, ` +
    `${segs.filter((g) => !MEDIA_TYPES.has(g.p.type)).length} code-drawn segments`);
}

await loadMedia(
  mediaDir,
  segs.filter((g) => g.p.type === 'photo' || g.p.type === 'drawing')
    .map((g) => ({ kind: g.p.type, src: g.p.props.src, shot: g.s.id, grade: g.p.props.grade })),
);
await loadToonAssets(mediaDir, segs.filter((g) => g.p.type === 'toon').map((g) => ({ shot: g.s.id, props: g.p.props })));

/** Async per-frame preparation: decode the clip frame for time T, stop decoders of clips that are off screen. */
let liveProps = null;
async function prepareAt(T) {
  const g = segs[segIndexAt(T)];
  if (liveProps && liveProps !== g.p.props) { releaseClip(liveProps); liveProps = null; }
  if (g.p.type !== 'clip') return;
  liveProps = g.p.props;
  await prepareClip(mediaDir, g.p.props, Math.max(0, T - g.start), fps, g.s.id);
}

const canvas = createCanvas(W, H);
const ctx = canvas.getContext('2d');

if (args.stills) {
  const dir = join(buildDir, 'stills');
  mkdirSync(dir, { recursive: true });
  for (const T of args.stills.split(',')) {
    await prepareAt(Number(T));
    renderAt(ctx, Number(T));
    const file = join(dir, `still-${T}.png`);
    writeFileSync(file, canvas.toBuffer('image/png'));
    console.log(file);
  }
  if (liveProps) releaseClip(liveProps);
} else {
  let pick = shots;
  if (args.shots) {
    pick = args.shots.split(',').map((sid) => {
      const s = shots.find((x) => x.id === sid);
      if (!s) throw new Error(`--shots: no such shot in timeline: ${sid}`);
      return s;
    });
  }
  const start = Math.min(...pick.map((s) => s.start)), end = Math.max(...pick.map((s) => s.end));
  const f0 = Math.ceil(start * fps - 1e-6);
  const f1 = args.shots ? Math.ceil(end * fps - 1e-6) : (tl.frames ?? Math.ceil(tl.duration * fps - 1e-6));
  const audio = join(buildDir, 'audio.wav');
  if (!existsSync(audio)) throw new Error(`Missing file: ${audio}`);
  const out = resolve(args.out ?? join(ROOT, 'out', args.shots ? `${id}-shots.mp4` : `${id}.mp4`));
  mkdirSync(dirname(out), { recursive: true });
  if (!args.shots) { // thumbnail: the first question card at 70 % of its length
    const q = shots.find((s) => s.type === 'questionCard');
    if (q) {
      await prepareAt(q.start + 0.7 * q.d);
      renderAt(ctx, q.start + 0.7 * q.d);
      const thumb = out.replace(/\.mp4$/, '') + '-thumbnail.jpg';
      writeFileSync(thumb, canvas.toBuffer('image/jpeg', 90));
      console.log(thumb);
    } else console.warn('no questionCard shot: no thumbnail written');
  }
  const ff = spawn('ffmpeg', [
    '-y', '-v', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(fps), '-i', 'pipe:0',
    '-ss', String(f0 / fps), '-t', String((f1 - f0) / fps), '-i', audio,
    '-map', '0:v', '-map', '1:a',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const t0 = performance.now();
  for (let f = f0; f < f1; f++) {
    await prepareAt(f / fps);
    renderAt(ctx, f / fps);
    const px = ctx.getImageData(0, 0, W, H).data;
    if (!ff.stdin.write(Buffer.from(px.buffer, px.byteOffset, px.byteLength))) await once(ff.stdin, 'drain');
    if ((f - f0) % 60 === 0) process.stdout.write(`\rframe ${f - f0}/${f1 - f0}`);
  }
  if (liveProps) releaseClip(liveProps);
  ff.stdin.end();
  const [code] = await once(ff, 'close');
  if (code !== 0) throw new Error(`ffmpeg exited with ${code}`);
  console.log(`\n${out} (${f1 - f0} frames, ${((performance.now() - t0) / 1000).toFixed(1)} s)`);
}
