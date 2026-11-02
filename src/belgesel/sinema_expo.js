// Suggested "expo" (EV stops) for every clip part of an episode, for the "sinema" grade (clip_node.js): the
// prototype's exposure normalisation measured once instead of per frame.
// One frame per clip part, sampled mid-span (source time in + span / 2 x rate), cover-cropped like the render:
//   key  = log-average linear luminance  exp(mean(log(Y + 1e-4)))
//   gain = clamp(0.12 / key, 0.40, 1.6),  expo = log2(gain)
// Usage (from the repository):
//   bun src/belgesel/sinema_expo.js <episode-id> [--root <workspace>] [--episode-dir d] [--build-dir d]
// Output: one line per clip part (tab separated), then nothing else:
//   <shot>[@<cut at>s]  <src>@<source s>  key=<0.0000>  expo=<+0.00>  [now=<expo set in episode.json>]  [grade=<grade>]
// `grade=` is shown when the part is not graded "sinema" (the suggestion only applies to sinema).
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { findEpisodeDir, ROOT } from '../lib/workspace.js';
import { createComposition } from './compose.js';

const SW = 480, SH = 270; // the key is a mean over the picture: a quarter-size frame measures the same

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
const id = argv.find((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));
if (!id) throw new Error('usage: bun src/belgesel/sinema_expo.js <episode-id> [--root dir] [--episode-dir d] [--build-dir d]');

const epDir = resolve(opt('episode-dir') ?? findEpisodeDir(id));
const buildDir = resolve(opt('build-dir') ?? join(ROOT, 'build', id));
const ep = JSON.parse(readFileSync(join(epDir, 'episode.json'), 'utf8'));
const tl = JSON.parse(readFileSync(join(buildDir, 'timeline.json'), 'utf8'));
const { segs } = createComposition(ep, tl);
const mediaDir = resolve(epDir, ep.media_dir ?? 'media');

const srgb2lin = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const LIN = Float64Array.from({ length: 256 }, (_, i) => srgb2lin(i / 255));

/** Log-average linear luminance of the frame at source time `at`. */
function key(file, at) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', at.toFixed(3), '-i', file, '-frames:v', '1',
    '-vf', `scale=${SW}:${SH}:force_original_aspect_ratio=increase,crop=${SW}:${SH}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
  { maxBuffer: SW * SH * 3 * 2 });
  if (r.status !== 0 || r.stdout.length < SW * SH * 3) throw new Error(`ffmpeg could not read ${file} at ${at}s: ${r.stderr}`);
  const b = r.stdout;
  let s = 0;
  for (let i = 0; i < SW * SH * 3; i += 3) s += Math.log(0.2126 * LIN[b[i]] + 0.7152 * LIN[b[i + 1]] + 0.0722 * LIN[b[i + 2]] + 1e-4);
  return Math.exp(s / (SW * SH));
}

for (const g of segs) {
  if (g.p.type !== 'clip') continue;
  const p = g.p.props;
  const at = (p.in ?? 0) + ((g.end - g.start) / 2) * (p.rate ?? 1);
  const k = key(join(mediaDir, p.src), at);
  const expo = Math.log2(Math.min(1.6, Math.max(0.4, 0.12 / k)));
  const who = g.s.parts.length > 1 ? `${g.s.id}@${+g.p.at.toFixed(2)}s` : g.s.id;
  const cols = [who, `${p.src}@${at.toFixed(2)}`, `key=${k.toFixed(4)}`, `expo=${expo >= 0 ? '+' : ''}${expo.toFixed(2)}`];
  if (p.expo !== undefined) cols.push(`now=${p.expo}`);
  if (p.grade !== 'sinema') cols.push(`grade=${p.grade ?? 'bw'}`);
  console.log(cols.join('\t'));
}
