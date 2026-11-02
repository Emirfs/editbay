// Lab for the "stick" shot type (stick.js): renders one spec without an episode.
// Usage (from the repository; --root <workspace> picks the workspace whose build/ gets the output):
//   bun src/belgesel/stick_lab.js <spec.json> [--stills S1,S2] [--video out.mp4 --dur N] [--audio wav]
// spec.json = a stick shot spec ({ "set": ..., "actors": [...] }); optional "dur" (seconds) is the part length used
// for the camera move (default: --dur, else 6); optional "font" = the note font (like episode "stick": {"font"}).
// Stills are part times t (scene time = clock + t), written to
// build/stick-lab/<spec>-<t>.png; --video writes build/stick-lab/<out> (a bare file name) or the given path.
// --audio: a wav whose envelope drives talk:true / talk:'dlg' mouths (T0 = 0) and is muxed into the video.
import { createCanvas } from '@napi-rs/canvas';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { ROOT } from '../lib/workspace.js';
import { H, W } from './look.js';
import { setStickStyle, setVoicePeaks, STICK_SHOT_TYPES } from './stick.js';

const OUT = join(ROOT, 'build/stick-lab');
const argv = process.argv.slice(2), opt = {}, pos = [];
for (let i = 0; i < argv.length; i++) argv[i].startsWith('--') ? (opt[argv[i].slice(2)] = argv[++i]) : pos.push(argv[i]);
if (!pos[0]) throw new Error('usage: bun src/belgesel/stick_lab.js <spec.json> [--stills S1,S2] [--video out.mp4 --dur N] [--audio wav]');
const specFile = resolve(pos[0]);
const spec = JSON.parse(readFileSync(specFile, 'utf8'));
const name = basename(specFile).replace(/\.json$/, '');
const fps = 30;
const dur = Number(opt.dur ?? spec.dur ?? 6);
setStickStyle({ font: spec.font });
mkdirSync(OUT, { recursive: true });

if (opt.audio) { // 100 Hz peak envelope like build/<id>/peaks.json
  const pcm = spawnSync('ffmpeg', ['-v', 'error', '-i', resolve(opt.audio), '-f', 'f32le', '-ac', '1', '-ar', '48000', '-'], { maxBuffer: 1 << 29 }).stdout;
  const smp = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4);
  const n = Math.ceil(smp.length / 480), track = new Array(n);
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let j = i * 480, e = Math.min(smp.length, j + 480); j < e; j++) m = Math.max(m, Math.abs(smp[j]));
    track[i] = Math.min(255, Math.round(m * 255));
  }
  setVoicePeaks({ rate: 100, tracks: { vo: track, dlg: track } });
}

const canvas = createCanvas(W, H), ctx = canvas.getContext('2d');
const draw = (t) => {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  STICK_SHOT_TYPES.stick(ctx, t, dur, spec, 0);
};

if (opt.stills) {
  for (const s of opt.stills.split(',')) {
    const t0 = performance.now();
    draw(Number(s));
    const file = join(OUT, `${name}-${s}.png`);
    writeFileSync(file, canvas.toBuffer('image/png'));
    console.log(file, `${(performance.now() - t0).toFixed(0)} ms`);
  }
}
if (opt.video) {
  const out = isAbsolute(opt.video) || opt.video.includes('/') ? resolve(opt.video) : join(OUT, opt.video);
  const audio = opt.audio ? ['-i', resolve(opt.audio)] : [];
  const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(fps), '-i', 'pipe:0',
    ...audio, '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
    ...(opt.audio ? ['-c:a', 'aac', '-b:a', '192k', '-t', String(dur)] : []), out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const n = Math.round(dur * fps), t0 = performance.now();
  for (let f = 0; f < n; f++) {
    draw(f / fps);
    const px = ctx.getImageData(0, 0, W, H).data;
    if (!ff.stdin.write(Buffer.from(px.buffer, px.byteOffset, px.byteLength))) await once(ff.stdin, 'drain');
  }
  ff.stdin.end();
  const [code] = await once(ff, 'close');
  if (code !== 0) throw new Error(`ffmpeg exited with ${code}`);
  console.log(out, `${n} frames, ${((performance.now() - t0) / n).toFixed(1)} ms/frame`);
}
if (!opt.stills && !opt.video) console.log('nothing to do: pass --stills and/or --video');
