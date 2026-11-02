// Toon rig lab: model sheet + motion test for one rig JSON, or stills / video of any toon scene spec, without an
// episode. Usage (bun run toon-lab ...):
//   bun src/belgesel/toon/lab.js <rig.json> [--out dir] [--bg image] [--no-video]
//       -> <out>/<rig>-sheet.png (turnaround-ish front poses, every expression, every mouth shape, eyes / hands)
//          <out>/<rig>-test.mp4 (1080x1920, 4 s: walk in, stop, talk on a test mouth-cue track, blink, expression
//          change) and <out>/<rig>-test-<t>.png key frames
//   bun src/belgesel/toon/lab.js --scene spec.json --media <media_dir> [--stills 0.5,2] [--video out.mp4 --dur 4]
//       [--timeline timeline.json] [--out dir]   (spec = a toon shot spec; rigs / bg paths relative to --media)
// Default out: <workspace>/build/toon-lab/. The rig's media_dir is the folder above its rigs/ folder.
import { createCanvas } from '@napi-rs/canvas';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { ROOT } from '../../lib/workspace.js';
import { H, setFrame, W } from '../look.js';
import { actorState, compileActor } from './actor.js';
import { drawItems, mul, rigItems, S, solvePose, T } from './rig.js';
import { loadToonAssets } from './load_node.js';
import { registerToonAsset, setToonTimeline, toon, toonRig } from './toon.js';

const argv = process.argv.slice(2), opt = {}, pos = [];
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith('--')) pos.push(argv[i]);
  else if (argv[i] === '--no-video') opt['no-video'] = true;
  else opt[argv[i].slice(2)] = argv[++i];
}
const OUT = resolve(opt.out ?? join(ROOT, 'build/toon-lab'));
mkdirSync(OUT, { recursive: true });
setFrame(1080, 1920);
const FPS = 30;

async function video(spec, dur, file, T0 = 0) {
  const canvas = createCanvas(W, H), ctx = canvas.getContext('2d');
  const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', 'pipe:0',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', file], { stdio: ['pipe', 'inherit', 'inherit'] });
  const n = Math.round(dur * FPS), t0 = performance.now();
  for (let f = 0; f < n; f++) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    toon(ctx, f / FPS, dur, spec, T0);
    const px = ctx.getImageData(0, 0, W, H).data;
    if (!ff.stdin.write(Buffer.from(px.buffer, px.byteOffset, px.byteLength))) await once(ff.stdin, 'drain');
  }
  ff.stdin.end();
  const [code] = await once(ff, 'close');
  if (code !== 0) throw new Error(`ffmpeg exited with ${code}`);
  console.log(file, `${n} frames, ${((performance.now() - t0) / n).toFixed(1)} ms/frame`);
}

function still(spec, t, dur, file) {
  const canvas = createCanvas(W, H), ctx = canvas.getContext('2d');
  toon(ctx, t, dur, spec, 0);
  writeFileSync(file, canvas.toBuffer('image/png'));
  console.log(file);
}

if (opt.scene) {
  const spec = JSON.parse(readFileSync(resolve(opt.scene), 'utf8'));
  if (!opt.media) throw new Error('--scene needs --media <media_dir>');
  await loadToonAssets(resolve(opt.media), [{ shot: 'lab', props: spec }]);
  if (opt.timeline) setToonTimeline(JSON.parse(readFileSync(resolve(opt.timeline), 'utf8')));
  const name = basename(opt.scene).replace(/\.json$/, ''), dur = Number(opt.dur ?? spec.dur ?? 4);
  for (const s of (opt.stills ?? '').split(',').filter(Boolean)) still(spec, Number(s), dur, join(OUT, `${name}-${s}.png`));
  if (opt.video) await video(spec, dur, opt.video.includes('/') || opt.video.includes('\\') ? resolve(opt.video) : join(OUT, opt.video));
  process.exit(0);
}

if (!pos[0]) throw new Error('usage: bun src/belgesel/toon/lab.js <rig.json> [--out dir] [--bg image] [--no-video] | --scene spec.json --media dir ...');
const rigFile = resolve(pos[0]);
const name = basename(rigFile).replace(/\.json$/, '');
const media = dirname(dirname(rigFile));
const src = `rigs/${basename(rigFile)}`;
registerToonAsset(src, JSON.parse(readFileSync(rigFile, 'utf8')));
const rig = toonRig(src);

// ---------- model sheet ----------
const SW = 2400, SH = 3300;
const sheet = createCanvas(SW, SH), g = sheet.getContext('2d');
g.fillStyle = '#efe7d8';
g.fillRect(0, 0, SW, SH);
const env = { boilAmp: 0, tick: 0, light: [-0.6, -0.8], misreg: 1.3, alpha: 1 };
const label = (text, x, y, size = 30) => {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#4a3a30';
  g.font = `${size}px Fredoka`;
  g.textAlign = 'center';
  g.fillText(text, x, y);
  g.textAlign = 'left';
};
const heading = (text, y) => {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#2b1d18';
  g.font = '44px Fredoka';
  g.fillText(text, 40, y);
  g.fillStyle = 'rgba(43,29,24,0.25)';
  g.fillRect(40, y + 14, SW - 80, 3);
};
/** Draw the rig posed by `spec` (actor fields) with root at (x, y) frame px, scale s; clip = [x, y, w, h]. */
function posed(spec, x, y, s, clip, t = 0.4) {
  const c = compileActor(spec, rig, `lab ${JSON.stringify(spec).slice(0, 40)}`);
  const o = actorState(c, t, 100 + t, null);
  o.st.spring = {};
  const pose = solvePose(rig, o.st);
  const items = rigItems(rig, pose, o.st, mul(T(x, y), S(s * (spec.face ?? 1), s)));
  g.save();
  if (clip) { g.beginPath(); g.rect(...clip); g.clip(); }
  g.setTransform(1, 0, 0, 1, 0, 0);
  drawItems(g, items, { ...env, seed: c.seed });
  g.restore();
  return pose;
}
const headY = (() => { // rest head pivot (rig units) for close-ups; rigs without a head bone (props): the root
  const c = compileActor({ blink: 0 }, rig, 'lab head');
  const o = actorState(c, 0, 0, null);
  const pose = solvePose(rig, o.st);
  const m = pose.byId(rig.controls.head) ?? pose.byId(rig.bones[0].id);
  return [m[4], m[5]];
})();

heading(`${rig.name}: turn -0.8 · -0.4 · 0 · 0.4 · 0.8 · walk`, 70);
const turns = [-0.8, -0.4, 0, 0.4, 0.8];
turns.forEach((tn, i) => { posed({ turn: tn, walk: 0 }, 220 + i * 400, 1120, 1.0); label(`turn ${tn}`, 220 + i * 400, 1170); });
posed({ x: 0.5, walk: 1, keys: [[0, { x: 0.3 }], [2, { x: 0.7, ease: 'linear' }]] }, 2220, 1120, 1.0, null, 0.55);
label('walk', 2220, 1170);

const exprs = Object.keys(rig.expressions);
heading(`expressions: ${exprs.join(' · ')}`, 1250);
const ew = (SW - 80) / Math.max(1, exprs.length);
exprs.forEach((e, i) => {
  const cx = 40 + ew * (i + 0.5), s = 1.15;
  posed({ expr: e, blink: 0 }, cx - headY[0] * s, 1550 - (headY[1] - 110) * s, s, [40 + ew * i, 1290, ew, 520]);
  label(e, cx, 1860);
});

const mouths = Object.keys(rig.swaps.mouth?.shapes ?? {});
heading(`mouth shapes: ${mouths.join(' ')}`, 1950);
const per = Math.ceil(mouths.length / 2), mw = (SW - 80) / per;
mouths.forEach((m, i) => {
  const row = Math.floor(i / per), col = i % per;
  const cx = 40 + mw * (col + 0.5), top = 1990 + row * 640, s = 1.5;
  posed({ mouth: m, blink: 0 }, cx - headY[0] * s, top + 300 - (headY[1] - 110) * s, s, [40 + mw * col, top, mw, 580]);
  label(m, cx, top + 610, 36);
});
writeFileSync(join(OUT, `${name}-sheet.png`), sheet.toBuffer('image/png'));
console.log(join(OUT, `${name}-sheet.png`));

// ---------- motion test ----------
if (!opt['no-video']) {
  const cues = [[1.6, 'X'], [1.66, 'B'], [1.74, 'D'], [1.9, 'C'], [2.0, 'A'], [2.08, 'X'], [2.3, 'B'], [2.38, 'C'], [2.5, 'E'],
    [2.62, 'F'], [2.72, 'B'], [2.82, 'G'], [2.92, 'C'], [3.04, 'H'], [3.14, 'D'], [3.3, 'B'], [3.42, 'C'], [3.56, 'X']];
  const words = [['Hey!', 1.66, 1.98], ['I', 2.3, 2.4], ['made', 2.4, 2.62], ['this,', 2.62, 2.9], ['look!', 3.04, 3.56]];
  setToonTimeline({ shots: [{ id: 'lab', start: 0, end: 4, lines: [{ who: 'lab', text: 'Hey! I made this, look!', start: 1.6, end: 3.6, mouth: cues }],
    words: words.map(([w, start, end]) => ({ w, start, end, who: 'lab' })) }] });
  const bg = opt.bg ? 'lab/bg' : null;
  if (bg) registerToonAsset(bg, await (await import('@napi-rs/canvas')).loadImage(readFileSync(resolve(opt.bg))));
  const spec = {
    bg: bg ?? undefined, bgColor: '#e9dcc4', onTwos: true, status: 'TOON LAB · ' + rig.name.toUpperCase(),
    cam: { from: { x: 0.5, y: 0.55, z: 1 }, to: { x: 0.52, y: 0.5, z: 1.12 }, ease: 'inOut' },
    actors: [{ who: 'lab', rig: src, y: 0.86, keys: (() => {
      // only fields this rig supports: expressions and arm presets are optional (quadrupeds, props)
      const ex = (n) => (rig.expressions[n] ? { expr: n } : {});
      const armR = rig.limbs.some((l) => l.group === 'arms' && l.side === 'r');
      const arms = (r, l) => (armR ? { arms: rig.limbs.some((x) => x.group === 'arms' && x.side === 'l') ? { l, r } : { r } } : {});
      return [
        [0, { x: -0.15, ...ex('neutral'), lean: 0, ...arms('down', 'down') }],
        [1.5, { x: 0.5, ease: 'out' }],
        [2.3, { ...(armR ? { arms: { r: 'down' } } : {}), look: [0, 0] }],
        [2.6, { ...ex('happy'), ...(armR ? { arms: { r: 'raise' } } : {}), look: [-0.6, -0.5], ease: 'back' }],
        [3.3, { lean: -4 }],
      ];
    })() }],
    fx: [{ kind: 'sparkle', at: 2.6, on: 'lab', x: -150, y: -140, dur: 1.4 }],
  };
  await video(spec, 4, join(OUT, `${name}-test.mp4`));
  for (const t of [0.6, 1.2, 1.8, 2.75, 3.4]) still(spec, t, 4, join(OUT, `${name}-test-${t}.png`));
}
