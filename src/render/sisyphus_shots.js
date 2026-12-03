// Code-drawn scenes for episode 04 "Sisyphus Had a 9-to-5" (animated opening): one illustrated world — flat 2D vector,
// warm dawn/dusk palette, soft gradients, a printed grain — with one recurring character, a faceless office worker who
// is also Sisyphus, and his boulder (the channel accent is the rock's light). Every shot is draw(ctx, t, d, props) with
// t = seconds into the shot and d = its length; randomness is seeded (no Math.random) and motion never stops (camera
// float, parallax, character cycles, particles). Word-timed props ("at") are seconds from the shot start, read from the
// word times in build/<id>/timeline.json. Camera props as in scene_shots.js: from / to {x, y, z} (frame fractions,
// zoom); "move": "drift" (default) | "out" (fast ease-out over "moveDur" s, for match cuts) | "inOut".
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { clamp, ease, lerp, rng, seg, TAU } from '../lib/util.js';
import { H, PM, W } from './look.js';

const smooth = ease.smooth;
const F = (w, s) => `${w} ${s}px Inter`;
const ACC = PM.accent;

const rgb3 = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
const rgba = (hex, a) => {
  const [r, g, b] = rgb3(hex);
  return `rgba(${r},${g},${b},${clamp(a)})`;
};
/** Linear mix of two hex colours, returned as "rgb(r,g,b)". */
const mix = (a, b, u) => {
  const p = rgb3(a), q = rgb3(b);
  return `rgb(${Math.round(lerp(p[0], q[0], u))},${Math.round(lerp(p[1], q[1], u))},${Math.round(lerp(p[2], q[2], u))})`;
};
const hash = (n) => {
  let x = Math.imul(n | 0, 0x9e3779b1) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b) >>> 0;
  return ((x ^ (x >>> 13)) >>> 0) / 4294967296;
};
/** 0 -> 1 -> 0 envelope: fade in over [a, a + i], out over [b - o, b]. */
const env = (t, a, b, i = 0.3, o = 0.3) => Math.min(seg(t, a, a + i), 1 - seg(t, b - o, b));

const cache = new WeakMap();
/** Per-props memo (props objects live for the whole shot). */
function memo(p, key, build) {
  let m = cache.get(p);
  if (!m) { m = {}; cache.set(p, m); }
  return (m[key] ??= build());
}
const shared = new Map();
/** Prop-independent layouts (ridges, skylines), built once. */
const once = (key, build) => {
  if (!shared.has(key)) shared.set(key, build());
  return shared.get(key);
};

// ---- validation ------------------------------------------------------------------------------------------------

function oneOf(type, name, v, list) {
  if (!list.includes(v)) throw new Error(`${type}: ${name} must be one of ${list.join(', ')} (got ${JSON.stringify(v)})`);
  return v;
}
function optNum(type, name, v, lo = 0, hi = 1e9) {
  if (v === undefined) return v;
  if (typeof v !== 'number' || !(v >= lo && v <= hi)) throw new Error(`${type}: ${name} must be a number ${lo}..${hi} (got ${JSON.stringify(v)})`);
  return v;
}
/** beats: [{at, ...}] with increasing at (s from the shot start); each entry checked by `each(b, where)`. */
function beatList(type, name, list, each, { min = 1, max = 99 } = {}) {
  if (!Array.isArray(list) || list.length < min || list.length > max) throw new Error(`${type}: ${name} must be an array of ${min}..${max} entries`);
  list.forEach((b, i) => {
    const where = `${type}: ${name}[${i}]`;
    if (typeof b?.at !== 'number' || b.at < 0) throw new Error(`${where}: "at" (seconds from the shot start) is required`);
    if (i && b.at <= list[i - 1].at) throw new Error(`${where}: "at" must increase (${list[i - 1].at} -> ${b.at})`);
    each?.(b, where);
  });
  return list;
}

// ---- camera ------------------------------------------------------------------------------------------------------

/** Camera of a shot (see header); a slow float is always added so no frame is ever still. */
function cam(t, d, p, def = {}) {
  const a = { x: 0.5, y: 0.5, z: 1, ...def.from, ...p.from };
  const b = { ...a, z: a.z + (def.dz ?? 0.05), ...def.to, ...p.to };
  const move = p.move ?? def.move ?? 'drift';
  let u;
  if (move === 'out') u = ease.out(seg(t, 0, p.moveDur ?? def.moveDur ?? 1.2));
  else if (move === 'inOut') u = ease.inOut(seg(t, 0, d));
  else { const s = seg(t, 0, d); u = lerp(s, smooth(s), 0.4); }
  const z = Math.max(1, lerp(a.z, b.z, u)) * (1 + 0.006 * t);
  const cx = clamp(lerp(a.x, b.x, u), 0.5 / z, 1 - 0.5 / z) * W + Math.sin(t * 0.37 + 1) * 5 + Math.sin(t * 0.83) * 2;
  const cy = clamp(lerp(a.y, b.y, u), 0.5 / z, 1 - 0.5 / z) * H + Math.cos(t * 0.29) * 3;
  return { z, cx, cy };
}
/** Apply the camera; layer factor k > 1 is nearer than the subject plane, k < 1 further away (parallax). */
function applyCam(ctx, c, k = 1) {
  const zl = 1 + (c.z - 1) * k;
  ctx.translate(W / 2, H / 2);
  ctx.scale(zl, zl);
  ctx.translate(-(W / 2 + (c.cx - W / 2) * k), -(H / 2 + (c.cy - H / 2) * k));
}
function layer(ctx, c, k, draw) {
  ctx.save();
  applyCam(ctx, c, k);
  draw();
  ctx.restore();
}

// ---- finishing -------------------------------------------------------------------------------------------------

let GRAIN_TEX = null;
/** Printed-paper grain, re-seeded 12 times a second (a soft boil on top of the frame grain of the look). */
function paperGrain(ctx, t, a = 0.08) {
  GRAIN_TEX ??= (() => {
    const c = createCanvas(320, 320), g = c.getContext('2d'), img = g.createImageData(320, 320), r = rng(4404);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 128 + (r() + r() - 1) * 120;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  })();
  const f = Math.floor(t * 12);
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = a;
  ctx.fillStyle = ctx.createPattern(GRAIN_TEX, 'repeat');
  ctx.translate(-((f * 53) % 320), -((f * 97) % 320));
  ctx.fillRect(0, 0, W + 320, H + 320);
  ctx.restore();
}

/** Soft edge falloff in the scene's own dark tone (the look's vignette is black and lighter). */
function tint(ctx, color, a) {
  const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 1.0);
  g.addColorStop(0, rgba(color, 0));
  g.addColorStop(1, rgba(color, a));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

// ---- palette & sky -----------------------------------------------------------------------------------------------

const C = {
  ink: '#1c1830', night: '#141a38', indigo: '#29295a', plum: '#4c2e62', mauve: '#7a4a7e', rose: '#c2566e',
  coral: '#ec7a62', peach: '#f9a86f', gold: '#ffd393', cream: '#fff1dc', teal: '#2e6e74', tealDeep: '#1f4c58',
  sage: '#86b19c', wood: '#7b4152', woodDark: '#552c43', stone: '#6b5568', stoneDark: '#3b2a40', paper: '#f6e7cf',
};
const SKIES = {
  dawn: [[0, '#262a5e'], [0.42, '#5f3c78'], [0.72, '#d46d70'], [0.9, '#f8a273'], [1, '#ffd29a']],
  dusk: [[0, '#151a3c'], [0.4, '#3a2a5e'], [0.72, '#a84a6c'], [0.9, '#e9845f'], [1, '#f6b073']],
  night: [[0, '#0c1030'], [0.55, '#1c1f4e'], [0.85, '#3a2a60'], [1, '#5a3666']],
  day: [[0, '#7fb2c9'], [0.55, '#b9cfc9'], [0.85, '#f2d3a6'], [1, '#f9c48e']],
  old: [[0, '#3a3a66'], [0.45, '#7a5476'], [0.75, '#d88a72'], [1, '#f6c991']],
};
/** Sky gradient from y0 (top colour) to y1 (horizon colour), drawn over-wide for camera moves. */
function sky(ctx, name, y0 = -300, y1 = H) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  for (const [s, c] of SKIES[name]) g.addColorStop(s, c);
  ctx.fillStyle = g;
  ctx.fillRect(-W, y0 - 600, W * 3, y1 - y0 + 1800);
}
function glow(ctx, x, y, r, color, a) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(color, a));
  g.addColorStop(0.4, rgba(color, a * 0.35));
  g.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}
function sun(ctx, x, y, r, a = 1, core = C.cream, rim = C.gold) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  glow(ctx, x, y, r * 4.5, C.peach, 0.28 * a);
  glow(ctx, x, y, r * 2, C.gold, 0.3 * a);
  ctx.restore();
  const g = ctx.createRadialGradient(x, y - r * 0.3, r * 0.1, x, y, r);
  g.addColorStop(0, rgba(core, a));
  g.addColorStop(1, rgba(rim, a));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}
/** Stars that twinkle (fixed positions, seeded). */
function stars(ctx, t, n, y1, a = 1, seed = 7) {
  for (let i = 0; i < n; i++) {
    const x = hash(seed * 1000 + i * 3) * W * 1.6 - W * 0.3, y = hash(seed * 1000 + i * 3 + 1) * y1 - 200;
    const tw = 0.5 + 0.5 * Math.sin(t * (1 + hash(i * 7) * 2) + i);
    ctx.fillStyle = `rgba(255,240,220,${0.15 + 0.6 * tw * a * (1 - y / y1) ** 0.5})`;
    ctx.fillRect(x, y, 2 + hash(i) * 2, 2 + hash(i) * 2);
  }
}
/** A few birds crossing (two-stroke wings flapping). */
function birds(ctx, t, n, { x0 = -100, y0 = 300, speed = 70, color = C.ink, scale = 1, seed = 3 } = {}) {
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < n; i++) {
    const s = scale * (0.6 + hash(seed + i * 5) * 0.6);
    const x = x0 + t * speed * (0.8 + hash(seed + i) * 0.4) + hash(seed + i * 9) * 260;
    const y = y0 + hash(seed + i * 13) * 120 + Math.sin(t * 1.3 + i) * 8;
    const f = Math.sin(t * 9 + i * 1.7) * 7 * s;
    ctx.lineWidth = 2.6 * s;
    ctx.beginPath();
    ctx.moveTo(x - 12 * s, y - f);
    ctx.quadraticCurveTo(x - 5 * s, y - 2 * s, x, y + 2 * s);
    ctx.quadraticCurveTo(x + 5 * s, y - 2 * s, x + 12 * s, y - f);
    ctx.stroke();
  }
}
/** Closed hill silhouette (seeded noise along x), cached; filled below the line. */
function ridge(key, { y, amp, seed, x0 = -W, x1 = W * 2, step = 30, oct = [[900, 1], [380, 0.45], [140, 0.15]] }) {
  return once(`ridge:${key}`, () => {
    const r = rng(seed), ph = oct.map(() => r() * TAU);
    const path = new Path2D();
    path.moveTo(x0, H + 900);
    for (let x = x0; x <= x1; x += step) {
      let v = 0;
      oct.forEach(([wl, a], i) => { v += Math.sin((x / wl) * TAU + ph[i]) * a; });
      path.lineTo(x, y - v * amp);
    }
    path.lineTo(x1, H + 900);
    path.closePath();
    return path;
  });
}
function fillGrad(ctx, path, y0, y1, c0, c1) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, c0);
  g.addColorStop(1, c1);
  ctx.fillStyle = g;
  ctx.fill(path);
}
/** Dust motes / pollen drifting through a light, seeded; `box` = [x, y, w, h] in the current space. */
function motes(ctx, t, n, [bx, by, bw, bh], color = C.gold, a = 0.5, seed = 11) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < n; i++) {
    const h1 = hash(seed + i * 11), h2 = hash(seed + i * 23), h3 = hash(seed + i * 37);
    const x = bx + ((h1 * bw + t * (8 + h3 * 14) + Math.sin(t * 0.6 + i) * 20) % bw + bw) % bw;
    const y = by + ((h2 * bh - t * (5 + h3 * 10)) % bh + bh) % bh;
    ctx.fillStyle = rgba(color, a * (0.3 + 0.7 * Math.sin(t * (0.7 + h3) + i) ** 2));
    ctx.beginPath();
    ctx.arc(x, y, 1.2 + h3 * 2.4, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

// ---- the worker ------------------------------------------------------------------------------------------------

const FIG = {
  skin: '#eaa47e', skinShade: '#cf8565', hair: '#2a2034', shirt: '#e3ebf6', shirtShade: '#b4c1d8',
  pants: '#2e3456', pantsShade: '#232843', shoe: '#17151f', robe: '#f1e3c6', robeShade: '#d2bf9c',
};
// limb lengths (s = 1 is ~190 px tall)
const THIGH = 46, SHIN = 46, UARM = 33, FARM = 31;

/**
 * Poses as numbers so they blend: lean (torso, rad, + = forward), legs [[thigh, knee bend]] and arms [[upper, elbow]]
 * in world angles (0 = straight down, + = forward). Index 0 is the near limb.
 */
function poseOf(kind, ph = 0, o = {}) {
  const sinp = (i) => Math.sin(ph + i * Math.PI), cosp = (i) => Math.cos(ph + i * Math.PI);
  if (kind === 'walk') {
    const sw = o.stride ?? 0.42;
    return {
      lean: o.lean ?? 0.07,
      legs: [0, 1].map((i) => [sw * sinp(i), 0.06 + 0.7 * Math.max(0, cosp(i)) ** 1.4]),
      arms: [0, 1].map((i) => [-0.62 * sw * sinp(i), 0.22 + 0.25 * Math.max(0, -sinp(i))]),
    };
  }
  if (kind === 'push') {
    return {
      lean: 0.72 + 0.03 * Math.sin(ph * 2),
      legs: [0, 1].map((i) => [-0.5 + 0.4 * sinp(i), 0.15 + 0.85 * Math.max(0, cosp(i)) ** 1.3]),
      arms: [[1.3 + 0.04 * Math.sin(ph), 0.5], [1.22 + 0.04 * Math.sin(ph + 1), 0.55]],
    };
  }
  if (kind === 'sit') {
    return { lean: o.lean ?? -0.05, legs: [[1.45, 1.5], [1.38, 1.45]], arms: o.arms ?? [[0.5, 1.0], [0.4, 1.1]] };
  }
  // stand (breathing sway)
  const b = Math.sin(ph) * 0.02;
  return { lean: (o.lean ?? 0.02) + b, legs: [[0.06, 0.05], [-0.05, 0.03]], arms: o.arms ?? [[0.08 + b, 0.12], [-0.06 - b, 0.16]] };
}
function blendPose(a, b, u) {
  const l = (x, y) => x.map((v, i) => [lerp(v[0], y[i][0], u), lerp(v[1], y[i][1], u)]);
  return { lean: lerp(a.lean, b.lean, u), legs: l(a.legs, b.legs), arms: l(a.arms, b.arms) };
}

/**
 * The worker, side view facing +x (dir -1 mirrors), feet on (x, y) at scale s. pose from poseOf; o: { dir, sil (one
 * colour silhouette), robe (Greek tunic, bare arms), slope (ground rise per px towards +x, so both feet find it),
 * hip (for sit: (x, y) is the seat point instead of the feet) }.
 */
function worker(ctx, x, y, s, pose, o = {}) {
  const sil = o.sil;
  const col = (k) => sil ?? (o.robe && (k === 'shirt' || k === 'shirtShade') ? FIG[k === 'shirt' ? 'robe' : 'robeShade'] : FIG[k]);
  const armCol = o.robe ? ['skin', 'skinShade'] : ['shirt', 'shirtShade'];
  const legCol = o.robe ? ['skin', 'skinShade'] : ['pants', 'pantsShade'];
  const { lean, legs, arms } = pose;
  const legPts = legs.map(([a, k]) => {
    const kx = Math.sin(a) * THIGH, ky = Math.cos(a) * THIGH;
    return { kx, ky, fx: kx + Math.sin(a - k) * SHIN, fy: ky + Math.cos(a - k) * SHIN };
  });
  let hipY;
  if (o.hip) hipY = 0;
  else {
    const m = o.slope ?? 0; // ground y = -m * x (screen y up for m > 0 means uphill to +x)
    hipY = -Math.max(...legPts.map((p) => p.fy + m * p.fx));
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s * (o.dir ?? 1), s);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const hx = 0, hy = hipY;
  const up = [Math.sin(lean), -Math.cos(lean)];
  const sh = [hx + up[0] * 54, hy + up[1] * 54];
  const drawLeg = (i, shade) => {
    const p = legPts[i];
    ctx.strokeStyle = col(shade ? legCol[1] : legCol[0]);
    ctx.lineWidth = 19;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(hx + p.kx, hy + p.ky);
    ctx.lineTo(hx + p.fx, hy + p.fy);
    ctx.stroke();
    ctx.fillStyle = col('shoe');
    ctx.beginPath();
    ctx.roundRect(hx + p.fx - 9, hy + p.fy - 6, 29, 12, 6);
    ctx.fill();
  };
  const drawArm = (i, shade) => {
    const [b, e] = arms[i];
    const ex = sh[0] + Math.sin(b) * UARM, ey = sh[1] + Math.cos(b) * UARM;
    const wx = ex + Math.sin(b + e) * FARM, wy = ey + Math.cos(b + e) * FARM;
    ctx.strokeStyle = col(shade ? armCol[1] : armCol[0]);
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(sh[0], sh[1]);
    ctx.lineTo(ex, ey);
    ctx.lineTo(wx, wy);
    ctx.stroke();
    ctx.fillStyle = col(shade ? 'skinShade' : 'skin');
    ctx.beginPath();
    ctx.arc(wx + Math.sin(b + e) * 3, wy + Math.cos(b + e) * 3, 7.5, 0, TAU);
    ctx.fill();
  };
  drawArm(1, true);
  drawLeg(1, true);
  // torso (in its own leaned frame)
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(lean);
  ctx.fillStyle = col('pants');
  ctx.beginPath();
  ctx.roundRect(-18, -8, 36, 20, 9);
  ctx.fill();
  if (o.robe) {
    ctx.fillStyle = col('shirt');
    ctx.beginPath();
    ctx.moveTo(-19, -6);
    ctx.lineTo(19, -6);
    ctx.lineTo(27, 42);
    ctx.lineTo(-25, 42);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = col('shirt');
  ctx.beginPath();
  ctx.roundRect(-18, -63, 37, 64, [17, 17, 9, 9]);
  ctx.fill();
  if (!sil) {
    ctx.fillStyle = col('shirtShade');
    ctx.beginPath();
    ctx.roundRect(-18, -63, 12, 64, [17, 0, 0, 9]);
    ctx.fill();
    if (!o.robe) { // collar
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(2, -63);
      ctx.lineTo(16, -62);
      ctx.lineTo(8, -52);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.fillStyle = col('skin');
  ctx.fillRect(0, -72, 10, 12);
  // head (no face): skin disc, hair cap over the back and top; bowed forward with the lean
  ctx.translate(7, -86);
  ctx.rotate(-lean * 0.25);
  ctx.beginPath();
  ctx.arc(0, 0, 18, 0, TAU);
  ctx.fill();
  ctx.fillStyle = col('hair');
  ctx.beginPath();
  ctx.arc(0, 0, 19, Math.PI * 0.78, Math.PI * 1.82);
  ctx.quadraticCurveTo(-1, -9, -6, 1);
  ctx.quadraticCurveTo(-9, 8, -14, 13);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  drawLeg(0, false);
  drawArm(0, false);
  ctx.restore();
}

// ---- the boulder -------------------------------------------------------------------------------------------------

const ROCK_SHAPE = Array.from({ length: 18 }, (_, i) => 1 + 0.03 * Math.sin(i * 2.1) + 0.02 * Math.sin(i * 5.3 + 1) + 0.03 * (hash(i + 77) - 0.5));
/** Rounded, slightly lumpy outline: quadratic curves through the midpoints of an 18-gon. */
function rockPath(ctx, x, y, r, rot, irregular = 1) {
  const n = ROCK_SHAPE.length;
  const pt = (i) => {
    const a = rot + (i / n) * TAU, rr = r * lerp(1, ROCK_SHAPE[((i % n) + n) % n], irregular);
    return [x + Math.cos(a) * rr, y + Math.sin(a) * rr];
  };
  ctx.beginPath();
  let prev = pt(0), first = null;
  for (let i = 1; i <= n + 1; i++) {
    const cur = pt(i), mid = [(prev[0] + cur[0]) / 2, (prev[1] + cur[1]) / 2];
    if (!first) { first = mid; ctx.moveTo(mid[0], mid[1]); } else ctx.quadraticCurveTo(prev[0], prev[1], mid[0], mid[1]);
    prev = cur;
  }
  ctx.closePath();
}
/**
 * Boulder at (x, y), radius r, rolled by rot; o: { light: [lx, ly] direction of the light, glow 0..1 (accent rim),
 * sil (one colour), body / dark (colours), irregular 0..1 }.
 */
function boulder(ctx, x, y, r, rot, o = {}) {
  const [lx, ly] = o.light ?? [0.7, -0.7];
  const g0 = o.glow ?? 1;
  ctx.save();
  rockPath(ctx, x, y, r, rot, o.irregular ?? 1);
  if (o.sil) {
    ctx.fillStyle = o.sil;
    ctx.fill();
  } else {
    const g = ctx.createRadialGradient(x + lx * r * 0.35, y + ly * r * 0.35, r * 0.1, x, y, r * 1.05);
    g.addColorStop(0, o.body ?? '#86697c');
    g.addColorStop(1, o.dark ?? C.stoneDark);
    ctx.fillStyle = g;
    ctx.fill();
  }
  ctx.clip();
  if (!o.sil) {
    // speckles and cracks that turn with the roll
    ctx.fillStyle = 'rgba(30,20,40,0.16)';
    for (let i = 0; i < 14; i++) {
      const a = rot + i * 2.4, d = r * (0.15 + 0.75 * hash(i + 5));
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, r * (0.015 + 0.03 * hash(i + 9)), 0, TAU);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(30,20,40,0.3)';
    ctx.lineWidth = Math.max(1.5, r * 0.022);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = rot + i * 2.3 + 0.4;
      ctx.moveTo(x + Math.cos(a) * r * 0.35, y + Math.sin(a) * r * 0.35);
      ctx.quadraticCurveTo(x + Math.cos(a + 0.3) * r * 0.65, y + Math.sin(a + 0.3) * r * 0.65, x + Math.cos(a + 0.12) * r * 1.02, y + Math.sin(a + 0.12) * r * 1.02);
    }
    ctx.stroke();
    // core shadow away from the light
    const sg = ctx.createLinearGradient(x + lx * r, y + ly * r, x - lx * r, y - ly * r);
    sg.addColorStop(0.45, 'rgba(20,12,30,0)');
    sg.addColorStop(1, 'rgba(20,12,30,0.45)');
    ctx.fillStyle = sg;
    ctx.fillRect(x - r * 1.2, y - r * 1.2, r * 2.4, r * 2.4);
  }
  // the accent light: a rim crescent on the lit edge (a wide stroke of the outline, clipped inside) plus a soft bloom
  if (g0 > 0) {
    const rim = ctx.createLinearGradient(x + lx * r, y + ly * r, x - lx * r * 0.2, y - ly * r * 0.2);
    rim.addColorStop(0, rgba(ACC, g0));
    rim.addColorStop(0.35, rgba(ACC, 0.55 * g0));
    rim.addColorStop(0.75, rgba(ACC, 0));
    ctx.strokeStyle = rim;
    ctx.lineWidth = r * 0.16;
    rockPath(ctx, x, y, r, rot, o.irregular ?? 1);
    ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    const hx = x + lx * r * 0.9, hy = y + ly * r * 0.9;
    const rg = ctx.createRadialGradient(hx, hy, 0, hx, hy, r * 0.7);
    rg.addColorStop(0, rgba(ACC, 0.45 * g0));
    rg.addColorStop(1, rgba(ACC, 0));
    ctx.fillStyle = rg;
    ctx.fillRect(x - r * 1.2, y - r * 1.2, r * 2.4, r * 2.4);
  }
  ctx.restore();
  if (g0 > 0 && !o.noBloom) { // light spilling past the edge
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, x + lx * r * 0.95, y + ly * r * 0.95, r * 0.9, ACC, 0.22 * g0);
    ctx.restore();
  }
}

// ===============================================================================================================
// sisAlarm: bedside alarm clock ringing at dawn; with morphAt it rounds into the boulder (match cut to sisHill).
// ===============================================================================================================

function sisAlarm(ctx, t, d, p) {
  const morphAt = optNum('sisAlarm', 'morphAt', p.morphAt);
  const dark = optNum('sisAlarm', 'dark', p.dark ?? 0, 0, 1);
  const time = p.time ?? '06:30';
  const m = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!m) throw new Error(`sisAlarm: time must be "HH:MM" (got ${JSON.stringify(time)})`);
  const u = morphAt === undefined ? 0 : ease.inOut(seg(t, morphAt, morphAt + 0.75));
  const c = cam(t, d, p, { dz: 0.1 });
  const ring = 1 - u;

  ctx.fillStyle = C.night;
  ctx.fillRect(0, 0, W, H);
  // wall and window (far plane)
  layer(ctx, c, 0.6, () => {
    const wg = ctx.createLinearGradient(0, -200, 0, 900);
    wg.addColorStop(0, mix('#2b2959', '#16173a', dark));
    wg.addColorStop(1, mix('#4a3266', '#25204a', dark));
    ctx.fillStyle = wg;
    ctx.fillRect(-600, -400, W + 1200, 1500);
    const wx = 1290, wy = 90, ww = 470, wh = 560;
    ctx.save();
    ctx.beginPath();
    ctx.rect(wx, wy, ww, wh);
    ctx.clip();
    sky(ctx, dark > 0.5 ? 'night' : 'dawn', wy - 100, wy + wh + 40);
    if (dark < 0.5) sun(ctx, wx + ww * 0.62, wy + wh * 0.96, 46, 0.9);
    ctx.fillStyle = mix('#3b2a55', '#1b1838', dark);
    const sk = ridge('alarmRoofs', { y: wy + wh - 60, amp: 0, seed: 5, x0: wx - 40, x1: wx + ww + 40, step: 40 });
    ctx.fill(sk);
    for (let i = 0; i < 7; i++) {
      const bx = wx + i * 72 - 20 + hash(i) * 20, bh = 60 + hash(i + 4) * 140;
      ctx.fillRect(bx, wy + wh - bh, 58, bh);
    }
    birds(ctx, t, 3, { x0: wx - 60, y0: wy + 120, speed: 45, color: '#3a2a50', scale: 0.8 });
    ctx.restore();
    ctx.strokeStyle = '#e9d7c2';
    ctx.lineWidth = 16;
    ctx.strokeRect(wx, wy, ww, wh);
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(wx + ww / 2, wy);
    ctx.lineTo(wx + ww / 2, wy + wh);
    ctx.moveTo(wx, wy + wh * 0.45);
    ctx.lineTo(wx + ww, wy + wh * 0.45);
    ctx.stroke();
    // light shaft from the window across the wall
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const sg = ctx.createLinearGradient(wx, wy, wx - 900, wy + 900);
    sg.addColorStop(0, `rgba(255,180,130,${0.16 * (1 - dark)})`);
    sg.addColorStop(1, 'rgba(255,180,130,0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.moveTo(wx, wy + 40);
    ctx.lineTo(wx + 60, wy + wh);
    ctx.lineTo(wx - 520, wy + wh + 600);
    ctx.lineTo(wx - 900, wy + 500);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // lamp on the left (off), a plant
    ctx.fillStyle = '#3a2b55';
    ctx.beginPath();
    ctx.moveTo(250, 300);
    ctx.lineTo(430, 300);
    ctx.lineTo(470, 450);
    ctx.lineTo(210, 450);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(332, 450, 16, 300);
  });
  // nightstand top (mid plane)
  layer(ctx, c, 0.9, () => {
    const ty = 770;
    const tg = ctx.createLinearGradient(0, ty, 0, H + 200);
    tg.addColorStop(0, '#8d4b58');
    tg.addColorStop(1, '#4e2840');
    ctx.fillStyle = tg;
    ctx.fillRect(-500, ty, W + 1000, H);
    ctx.fillStyle = 'rgba(255,190,150,0.35)';
    ctx.fillRect(-500, ty, W + 1000, 4);
    // book + glass
    ctx.fillStyle = C.tealDeep;
    ctx.beginPath();
    ctx.roundRect(330, ty - 70, 360, 46, 6);
    ctx.fill();
    ctx.fillStyle = C.teal;
    ctx.beginPath();
    ctx.roundRect(350, ty - 30, 380, 36, 6);
    ctx.fill();
    ctx.fillStyle = C.paper;
    ctx.fillRect(360, ty - 24, 360, 8);
    const gx = 1460, wob = ring * Math.sin(t * 40) * 3;
    ctx.fillStyle = 'rgba(220,235,255,0.22)';
    ctx.beginPath();
    ctx.roundRect(gx, ty - 150, 90, 150, [6, 6, 12, 12]);
    ctx.fill();
    ctx.fillStyle = 'rgba(140,190,230,0.35)';
    ctx.beginPath();
    ctx.moveTo(gx + 4, ty - 92 + wob);
    ctx.lineTo(gx + 86, ty - 92 - wob);
    ctx.lineTo(gx + 86, ty - 6);
    ctx.lineTo(gx + 4, ty - 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(30,15,35,0.35)';
    ctx.beginPath();
    ctx.ellipse(960, ty + 18, 250 * (1 + u * 0.3), 26, 0, 0, TAU);
    ctx.fill();
  });
  // the clock (subject plane)
  layer(ctx, c, 1, () => {
    const cx = 960, cy = 520, R = 200 * (1 + u * 0.35);
    const shake = ring * (Math.sin(t * 61) * 0.035 + Math.sin(t * 37 + 1) * 0.02);
    const jx = ring * Math.sin(t * 53) * 4, jy = ring * Math.abs(Math.sin(t * 47)) * -5;
    ctx.save();
    ctx.translate(cx + jx, cy + jy);
    ctx.rotate(shake + u * 0.9);
    // legs, bells, handle, hammer shrink away as it rounds
    if (ring > 0.01) {
      ctx.save();
      ctx.globalAlpha = ring;
      ctx.fillStyle = '#2b2133';
      for (const sx of [-1, 1]) {
        ctx.save();
        ctx.translate(sx * R * 0.62, R * 0.78);
        ctx.rotate(sx * 0.5);
        ctx.beginPath();
        ctx.roundRect(-12, 0, 24, 70 * ring, 10);
        ctx.fill();
        ctx.restore();
      }
      const hammer = Math.sin(t * 70) * 0.5;
      for (const sx of [-1, 1]) {
        ctx.save();
        ctx.rotate(sx * 0.62);
        ctx.translate(0, -R * 1.08);
        ctx.fillStyle = '#d64027';
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.42 * ring, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,220,190,0.45)';
        ctx.beginPath();
        ctx.arc(-R * 0.12, -R * 0.2 * ring, R * 0.08 * ring, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      ctx.save();
      ctx.translate(0, -R * 1.05);
      ctx.rotate(hammer);
      ctx.fillStyle = '#2b2133';
      ctx.fillRect(-4, -R * 0.42, 8, R * 0.42);
      ctx.beginPath();
      ctx.arc(0, -R * 0.42, 14, 0, TAU);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = '#2b2133';
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.arc(0, -R * 0.9, R * 0.55, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    // the body: accent case -> boulder
    const body = mix(ACC, '#86697c', u), dark2 = mix('#c13a22', C.stoneDark, u);
    ctx.save();
    ctx.translate(jx, jy);
    boulder(ctx, cx, cy, R, shake + u * 0.9, { body, dark: dark2, irregular: u, glow: 0.25 + 0.75 * u, light: [0.75, -0.65] });
    ctx.restore();
    // the face fades as the case closes
    if (ring > 0.01) {
      ctx.save();
      ctx.translate(cx + jx, cy + jy);
      ctx.rotate(shake);
      ctx.globalAlpha = ring;
      const fr = R * 0.76 * (1 - 0.3 * u);
      ctx.fillStyle = C.cream;
      ctx.beginPath();
      ctx.arc(0, 0, fr, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(43,33,51,0.75)';
      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * TAU, big = i % 5 === 0;
        ctx.lineWidth = big ? 6 : 2.5;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * fr * (big ? 0.8 : 0.87), Math.sin(a) * fr * (big ? 0.8 : 0.87));
        ctx.lineTo(Math.cos(a) * fr * 0.93, Math.sin(a) * fr * 0.93);
        ctx.stroke();
      }
      const hh = +m[1] % 12, mm = +m[2] + t / 60;
      const hand = (ang, len, w) => {
        ctx.lineWidth = w;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-Math.sin(ang) * len * 0.15, Math.cos(ang) * len * 0.15);
        ctx.lineTo(Math.sin(ang) * len, -Math.cos(ang) * len);
        ctx.stroke();
      };
      ctx.strokeStyle = '#2b2133';
      hand(((hh + mm / 60) / 12) * TAU, fr * 0.5, 14);
      hand((mm / 60) * TAU, fr * 0.74, 9);
      ctx.strokeStyle = ACC;
      hand(((t * 1) % 60 / 60) * TAU * 6, fr * 0.8, 4);
      ctx.fillStyle = '#2b2133';
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, TAU);
      ctx.fill();
      ctx.restore();
      // ring lines around the bells
      ctx.save();
      ctx.globalAlpha = ring;
      ctx.strokeStyle = C.gold;
      ctx.lineCap = 'round';
      for (const sx of [-1, 1]) {
        for (let k = 0; k < 3; k++) {
          const ph = (t * 3 + k / 3) % 1;
          ctx.globalAlpha = ring * (1 - ph) * 0.9;
          ctx.lineWidth = 8 - ph * 4;
          ctx.beginPath();
          ctx.arc(cx + sx * R * 0.9, cy - R * 0.95, R * (0.55 + ph * 0.55), sx < 0 ? Math.PI * 1.05 : Math.PI * 1.65, sx < 0 ? Math.PI * 1.35 : Math.PI * 1.95);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  });
  motes(ctx, t, 26, [0, 0, W, H], C.gold, 0.35);
  tint(ctx, C.night, 0.5);
  paperGrain(ctx, t);
}

// ===============================================================================================================
// sisHill: the worker pushing the boulder up a long slope at dawn ("push"), or Sisyphus on the summit against the
// sun, the rock rolling back at rollAt ("summit").
// ===============================================================================================================

/** Long dawn slope: ground y at x. */
const slopeY = (x) => 1060 - 0.3 * x - 50 * Math.sin(x / 620);
/** Summit hill: a gaussian peak. */
const PEAK = { x: 1180, y: 430 };
const peakY = (x) => 1100 - (1100 - PEAK.y) * Math.exp(-(((x - PEAK.x) / 540) ** 2));

function slopePath(f, x0, x1) {
  const path = new Path2D();
  path.moveTo(x0, H + 900);
  for (let x = x0; x <= x1; x += 20) path.lineTo(x, f(x));
  path.lineTo(x1, H + 900);
  path.closePath();
  return path;
}

function sisHill(ctx, t, d, p) {
  const view = oneOf('sisHill', 'view', p.view ?? 'push', ['push', 'summit']);
  if (view === 'summit') return hillSummit(ctx, t, d, p);
  const x0 = optNum('sisHill', 'x0', p.x0 ?? 760, -500, 2400);
  const c = cam(t, d, p, { from: { x: 0.5, y: 0.5, z: 1.05 }, dz: 0.05 });
  const R = 125, speed = 16;
  const rx = x0 + 150 + t * speed, ry = slopeY(rx) - R;
  const wx = rx - 250;
  ctx.fillStyle = C.night;
  ctx.fillRect(0, 0, W, H);
  layer(ctx, c, 0.15, () => {
    sky(ctx, 'dawn', -250, 820);
    stars(ctx, t, 50, 300, 0.4);
    sun(ctx, 1580, 520 - t * 6, 70);
  });
  layer(ctx, c, 0.3, () => {
    ctx.fillStyle = rgba('#8a5a86', 0.75);
    ctx.fill(ridge('dawnFar', { y: 690, amp: 70, seed: 21 }));
    birds(ctx, t, 4, { x0: 600, y0: 330, speed: 40, color: '#4a3060', scale: 0.9 });
  });
  layer(ctx, c, 0.5, () => {
    fillGrad(ctx, ridge('dawnMid', { y: 780, amp: 60, seed: 22 }), 650, 1000, '#6a3f6e', '#3d2a55');
  });
  layer(ctx, c, 1, () => {
    const hill = once('slope', () => slopePath(slopeY, -800, 3200));
    fillGrad(ctx, hill, 300, 1100, '#4a2e5e', '#241a3c');
    // sunlit crest line and a worn path along the slope
    ctx.strokeStyle = rgba(C.peach, 0.55);
    ctx.lineWidth = 5;
    ctx.beginPath();
    for (let x = -800; x <= 3200; x += 20) (x === -800 ? ctx.moveTo(x, slopeY(x)) : ctx.lineTo(x, slopeY(x)));
    ctx.stroke();
    ctx.strokeStyle = rgba('#8a5577', 0.6);
    ctx.lineWidth = 12;
    ctx.beginPath();
    for (let x = -800; x <= 3200; x += 20) (x === -800 ? ctx.moveTo(x, slopeY(x) + 26) : ctx.lineTo(x, slopeY(x) + 26));
    ctx.stroke();
    // pebbles and grass on the slope
    for (let i = 0; i < 70; i++) {
      const gx = -400 + i * 50 + hash(i) * 30, gy = slopeY(gx) + 8 + hash(i + 3) * 120;
      if (hash(i + 8) < 0.5) {
        ctx.fillStyle = 'rgba(20,14,36,0.5)';
        ctx.beginPath();
        ctx.ellipse(gx, gy, 6 + hash(i) * 8, 4 + hash(i) * 3, 0, 0, TAU);
        ctx.fill();
      } else {
        ctx.strokeStyle = rgba('#a06386', 0.6);
        ctx.lineWidth = 3;
        const sway = Math.sin(t * 1.6 + i) * 3;
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(gx - 4 + sway, gy - 18);
        ctx.moveTo(gx, gy);
        ctx.lineTo(gx + 5 + sway, gy - 14);
        ctx.stroke();
      }
    }
    // long shadow of the pair down the slope
    ctx.fillStyle = 'rgba(15,10,30,0.35)';
    ctx.beginPath();
    ctx.ellipse(rx - 160, slopeY(rx - 160) + 4, 220, 12, -0.28, 0, TAU);
    ctx.fill();
    boulder(ctx, rx, ry, R, (t * speed) / R, { light: [0.85, -0.5] });
    worker(ctx, wx, slopeY(wx), 1.5, poseOf('push', t * 3.2), { slope: 0.3 });
    // dust kicked off the back foot
    for (let i = 0; i < 10; i++) {
      const ph = (t * 1.2 + i / 10) % 1;
      ctx.fillStyle = rgba(C.peach, 0.3 * (1 - ph));
      ctx.beginPath();
      ctx.arc(wx - 50 - ph * 70 + hash(i) * 20, slopeY(wx - 50) - 6 - ph * 30 * hash(i + 2), 3 + ph * 8, 0, TAU);
      ctx.fill();
    }
  });
  layer(ctx, c, 1.5, () => {
    // foreground grass tufts in the dark
    ctx.fillStyle = '#140f24';
    for (let i = 0; i < 9; i++) {
      const gx = -200 + i * 290 + hash(i + 40) * 80, gy = H + 40;
      ctx.beginPath();
      ctx.moveTo(gx - 40, gy);
      for (let k = 0; k < 5; k++) {
        const sway = Math.sin(t * 1.4 + i + k) * 6;
        ctx.lineTo(gx - 30 + k * 15 + sway, gy - 50 - hash(i * 5 + k) * 70);
        ctx.lineTo(gx - 24 + k * 15, gy);
      }
      ctx.closePath();
      ctx.fill();
    }
  });
  motes(ctx, t, 30, [0, 100, W, 800], C.gold, 0.4);
  tint(ctx, C.night, 0.4);
  paperGrain(ctx, t);
}

function hillSummit(ctx, t, d, p) {
  const rollAt = optNum('sisHill', 'rollAt', p.rollAt, 0, 60);
  const c = cam(t, d, p, { dz: 0.06 });
  const SIL = '#1d1531', R = 52;
  // the rock creeps up, then (rollAt) rolls back down the left slope, accelerating
  const climb = (tt) => 990 + Math.min(tt, rollAt ?? 99) * 7;
  const xTop = climb(t);
  let rx = xTop, roll = 0;
  if (rollAt !== undefined && t > rollAt) {
    const tr = t - rollAt;
    roll = Math.min(tr, 2.2);
    rx = climb(rollAt) - 30 * tr - 260 * tr * tr;
  }
  const ry = peakY(rx) - R;
  const wx = climb(Math.min(t, rollAt ?? t)) - 76;
  ctx.fillStyle = C.night;
  ctx.fillRect(0, 0, W, H);
  layer(ctx, c, 0.15, () => {
    sky(ctx, 'dusk', -200, 820);
    stars(ctx, t, 70, 380, 0.7, 9);
    sun(ctx, PEAK.x + 40, 520, 250, 1, '#fff0d8', '#ffb470');
  });
  layer(ctx, c, 0.35, () => {
    ctx.fillStyle = rgba('#9b4f6c', 0.8);
    ctx.fill(ridge('duskFar', { y: 860, amp: 50, seed: 31 }));
    birds(ctx, t, 5, { x0: 200, y0: 300, speed: 55, color: '#2a1d3e', scale: 1 });
  });
  layer(ctx, c, 1, () => {
    const hill = once('peak', () => slopePath(peakY, -800, 3200));
    ctx.fillStyle = SIL;
    ctx.fill(hill);
    ctx.strokeStyle = rgba(C.gold, 0.55);
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let x = 500; x <= 1900; x += 15) (x === 500 ? ctx.moveTo(x, peakY(x) + 1) : ctx.lineTo(x, peakY(x) + 1));
    ctx.stroke();
    const rolling = rollAt !== undefined && t > rollAt;
    const rot = rolling ? (climb(rollAt) - rx) / -R + (climb(rollAt) - 990) / R : (xTop - 990) / R;
    boulder(ctx, rx, ry, R, rot, { sil: '#22193a', light: [0.6, -0.8], glow: 1 });
    // the figure: pushing, then letting go and standing as it rolls away
    const u = rolling ? ease.out(seg(t, rollAt, rollAt + 0.6)) : 0;
    const pose = blendPose(poseOf('push', t * 2.4), poseOf('stand', t * 1.5, { lean: -0.05, arms: [[0.5, 0.4], [0.3, 0.3]] }), u);
    worker(ctx, wx, peakY(wx), 0.78, pose, { robe: true, sil: SIL, slope: 0.62 * (1 - u) });
    if (rolling) {
      for (let i = 0; i < 14; i++) {
        const age = (i / 14) * roll;
        const px = climb(rollAt) - 30 * (roll - age) - 260 * (roll - age) ** 2;
        ctx.fillStyle = rgba('#e7a07a', 0.25 * (1 - age / 2.2));
        ctx.beginPath();
        ctx.arc(px + hash(i) * 30, peakY(px) - 8 - age * 40, 10 + age * 18, 0, TAU);
        ctx.fill();
      }
    }
  });
  motes(ctx, t, 24, [0, 100, W, 700], C.gold, 0.35, 5);
  tint(ctx, C.night, 0.35);
  paperGrain(ctx, t);
}

// ===============================================================================================================
// sisVase: Sisyphus as a black-figure painting on a turning amphora (terracotta, meander bands, his name in Greek).
// ===============================================================================================================

const TERRA = { light: '#e08a4e', mid: '#c8662f', dark: '#8f3f1d', black: '#1e1416', line: '#e9a46e' };

function meander(ctx, y, h, off) {
  // Greek key band: one unit every 2h, scrolled by off
  const u = h * 2;
  ctx.strokeStyle = TERRA.black;
  ctx.lineWidth = h * 0.16;
  ctx.lineCap = 'square';
  const start = -u + (((off % u) + u) % u) - u * 2;
  ctx.beginPath();
  for (let x = start; x < W + u * 3; x += u) {
    const a = h * 0.12, b = h * 0.88;
    ctx.moveTo(x, y + b);
    ctx.lineTo(x, y + a);
    ctx.lineTo(x + u * 0.62, y + a);
    ctx.lineTo(x + u * 0.62, y + b * 0.72);
    ctx.lineTo(x + u * 0.28, y + b * 0.72);
    ctx.lineTo(x + u * 0.28, y + h * 0.42);
    ctx.moveTo(x, y + b);
    ctx.lineTo(x + u, y + b);
  }
  ctx.stroke();
  ctx.fillStyle = TERRA.black;
  ctx.fillRect(-W, y - h * 0.18, W * 3, h * 0.1);
  ctx.fillRect(-W, y + h * 1.08, W * 3, h * 0.1);
}

function sisVase(ctx, t, d, p) {
  const c = cam(t, d, p, { from: { x: 0.46, y: 0.52, z: 1.08 }, to: { x: 0.54, y: 0.5, z: 1.16 } });
  const turn = t * 38; // the vase turning: everything painted slides left
  ctx.fillStyle = TERRA.mid;
  ctx.fillRect(0, 0, W, H);
  layer(ctx, c, 1, () => {
    ctx.fillStyle = TERRA.mid;
    ctx.fillRect(-400, -300, W + 800, H + 600);
    // black glaze above and below the frieze
    ctx.fillStyle = TERRA.black;
    ctx.fillRect(-400, -300, W + 800, 330);
    ctx.fillRect(-400, 930, W + 800, 500);
    meander(ctx, 70, 70, -turn);
    // tongue pattern under the lower glaze edge
    ctx.fillStyle = TERRA.mid;
    for (let x = -400 - (turn % 60); x < W + 400; x += 60) {
      ctx.beginPath();
      ctx.ellipse(x, 930, 22, 40, 0, 0, Math.PI);
      ctx.fill();
    }
    ctx.fillStyle = TERRA.black;
    ctx.fillRect(-400, 880, W + 800, 14);
    // ground line of the scene: a hill drawn as on the pots
    const gx = (x) => x - turn;
    const hillY = (x) => (x < 300 ? 860 : x < 1500 ? 860 - 0.42 * (x - 300) : 356 + (x - 1500) * 0.9);
    ctx.fillStyle = TERRA.black;
    ctx.beginPath();
    ctx.moveTo(gx(-400), 900);
    for (let x = -400; x <= 2400; x += 30) ctx.lineTo(gx(x), Math.min(880, hillY(x) + 30));
    ctx.lineTo(gx(2400), 900);
    ctx.closePath();
    ctx.fill();
    // incised lines on the hill
    ctx.strokeStyle = TERRA.line;
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 9; i++) {
      const x = 420 + i * 120;
      ctx.beginPath();
      ctx.moveTo(gx(x), hillY(x) + 60);
      ctx.quadraticCurveTo(gx(x + 30), hillY(x) + 75, gx(x + 70), hillY(x + 70) + 62);
      ctx.stroke();
    }
    // the figure and the rock (black figure with incised details)
    const climb = 640 + t * 22;
    const fy = hillY(climb) + 30;
    const rx = climb + 128, rr = 96, ry = hillY(rx) + 30 - rr;
    boulder(ctx, gx(rx), ry, rr, t * 0.25, { sil: TERRA.black, glow: 0 });
    ctx.strokeStyle = TERRA.line;
    ctx.lineWidth = 3;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.arc(gx(rx), ry, rr * (0.3 + i * 0.16), t * 0.25 + i * 1.3, t * 0.25 + i * 1.3 + 1.1);
      ctx.stroke();
    }
    worker(ctx, gx(climb), fy, 1.55, poseOf('push', t * 2.6), { robe: true, sil: TERRA.black, slope: 0.42 });
    // name painted beside him, as on the pots
    ctx.fillStyle = TERRA.black;
    ctx.font = F(600, 44);
    ctx.save();
    ctx.translate(gx(climb) - 200, 420);
    ctx.rotate(Math.PI / 2);
    ctx.fillText('ΣΙΣΥΦΟΣ', 0, 0);
    ctx.restore();
    // palmettes at the frieze ends
    for (const px of [gx(80), gx(2100)]) {
      ctx.fillStyle = TERRA.black;
      for (let k = -3; k <= 3; k++) {
        ctx.save();
        ctx.translate(px, 640);
        ctx.rotate(k * 0.28);
        ctx.beginPath();
        ctx.ellipse(0, -110, 16, 90, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }
  });
  // the vase's curve: shade at both sides, a soft vertical highlight
  const sh = ctx.createLinearGradient(0, 0, W, 0);
  sh.addColorStop(0, 'rgba(40,12,8,0.75)');
  sh.addColorStop(0.22, 'rgba(40,12,8,0.05)');
  sh.addColorStop(0.36, 'rgba(255,220,180,0.12)');
  sh.addColorStop(0.48, 'rgba(255,220,180,0)');
  sh.addColorStop(0.8, 'rgba(40,12,8,0.15)');
  sh.addColorStop(1, 'rgba(40,12,8,0.8)');
  ctx.fillStyle = sh;
  ctx.fillRect(0, 0, W, H);
  paperGrain(ctx, t, 0.14);
}

// ===============================================================================================================
// Shared city: skyline layers, facades with windows, the street; the 1940s tram and the modern train (one vehicle
// that morphs between them).
// ===============================================================================================================

const STREET_Y = 860; // top of the pavement (subject plane)
const ERA = {
  1942: { mid: ['#c98a6b', '#a0697a', '#d9a585', '#8a6f8d', '#5d8384', '#b77b5f'], far: '#8a6488', h: [240, 520], farH: [120, 330] },
  modern: { mid: ['#5b6c90', '#7c86a5', '#46557a', '#a3788f', '#5f8a8c', '#8d7aa0'], far: '#6d5b8a', h: [300, 620], farH: [180, 500] },
};
function cityLayout(era) {
  return once(`city:${era}`, () => {
    const E = ERA[era], r = rng(era === '1942' ? 1942 : 2026);
    const far = [], mid = [];
    for (let x = -1100; x < W + 1100;) {
      const w = 80 + r() * 150;
      far.push({ x, w, h: E.farH[0] + r() * (E.farH[1] - E.farH[0]), spire: era === '1942' && r() < 0.12, dome: era === '1942' && r() < 0.1 });
      x += w + r() * 14;
    }
    for (let x = -1100, i = 0; x < W + 1100; i++) {
      const w = 190 + r() * 210;
      mid.push({ x, w, h: E.h[0] + r() * (E.h[1] - E.h[0]), col: E.mid[Math.floor(r() * E.mid.length)], seed: Math.floor(r() * 1e6), chim: era === '1942' && r() < 0.6 });
      x += w + 8 + r() * 26;
    }
    return { far, mid };
  });
}

/**
 * The skyline + facades for one era. o: { tone (0 = dawn light, 1 = dusk), lit (fraction of windows lit), off (time
 * window k switches off: (k) => s | null), alpha }.
 */
function cityLayers(ctx, c, t, era, o = {}) {
  const L = cityLayout(era), tone = o.tone ?? 0, a = o.alpha ?? 1;
  ctx.save();
  ctx.globalAlpha = a;
  layer(ctx, c, 0.35, () => {
    ctx.fillStyle = mix(ERA[era].far, '#3a2c5c', tone * 0.6);
    for (const b of L.far) {
      ctx.fillRect(b.x, STREET_Y - 120 - b.h, b.w, b.h + 140);
      if (b.spire) {
        ctx.beginPath();
        ctx.moveTo(b.x + b.w * 0.3, STREET_Y - 120 - b.h);
        ctx.lineTo(b.x + b.w * 0.5, STREET_Y - 120 - b.h - 160);
        ctx.lineTo(b.x + b.w * 0.7, STREET_Y - 120 - b.h);
        ctx.fill();
      }
      if (b.dome) {
        ctx.beginPath();
        ctx.arc(b.x + b.w / 2, STREET_Y - 120 - b.h, b.w * 0.4, Math.PI, 0);
        ctx.fill();
      }
    }
    // haze over the far row
    const hz = ctx.createLinearGradient(0, STREET_Y - 500, 0, STREET_Y);
    hz.addColorStop(0, rgba(tone > 0.5 ? '#c45a70' : '#f2a07a', 0));
    hz.addColorStop(1, rgba(tone > 0.5 ? '#c45a70' : '#f2a07a', 0.45));
    ctx.fillStyle = hz;
    ctx.fillRect(-1200, STREET_Y - 500, W + 2400, 520);
  });
  layer(ctx, c, 0.65, () => {
    let k = 0;
    for (const b of L.mid) {
      const top = STREET_Y - 30 - b.h;
      const fg = ctx.createLinearGradient(0, top, 0, STREET_Y);
      fg.addColorStop(0, mix(b.col, '#ffd0a0', 0.25 * (1 - tone)));
      fg.addColorStop(1, mix(b.col, '#2a2048', 0.45 + 0.25 * tone));
      ctx.fillStyle = fg;
      ctx.fillRect(b.x, top, b.w, b.h + 60);
      // shaded side
      ctx.fillStyle = 'rgba(30,20,50,0.22)';
      ctx.fillRect(b.x + b.w - 26, top, 26, b.h + 60);
      if (era === '1942') {
        ctx.fillStyle = mix(b.col, '#2a2048', 0.55);
        ctx.beginPath();
        ctx.moveTo(b.x - 8, top);
        ctx.lineTo(b.x + 26, top - 60);
        ctx.lineTo(b.x + b.w - 26, top - 60);
        ctx.lineTo(b.x + b.w + 8, top);
        ctx.fill();
        if (b.chim) {
          const chx = b.x + b.w * (0.25 + 0.5 * hash(b.seed));
          ctx.fillRect(chx, top - 100, 26, 50);
          for (let i = 0; i < 6; i++) { // smoke
            const ph = (t * 0.25 + i / 6 + hash(b.seed + i)) % 1;
            ctx.fillStyle = `rgba(240,215,220,${0.22 * (1 - ph)})`;
            ctx.beginPath();
            ctx.arc(chx + 13 + ph * 70 + Math.sin(ph * 6 + i) * 8, top - 110 - ph * 160, 10 + ph * 30, 0, TAU);
            ctx.fill();
          }
          ctx.fillStyle = mix(b.col, '#2a2048', 0.55);
        }
      }
      // windows
      const cols = Math.max(2, Math.floor((b.w - 30) / (era === '1942' ? 52 : 40)));
      const rows = Math.max(2, Math.floor((b.h - 50) / (era === '1942' ? 78 : 56)));
      const ww = era === '1942' ? 22 : 24, wh = era === '1942' ? 40 : 30;
      const gx = (b.w - 30) / cols;
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++, k++) {
          const wx = b.x + 15 + i * gx + (gx - ww) / 2, wy = top + 30 + j * (era === '1942' ? 78 : 56);
          const hl = hash(b.seed + j * 31 + i * 7);
          let on = hl < (o.lit ?? 0.35);
          if (on && o.off) {
            const tOff = o.off(hl / (o.lit ?? 0.35));
            if (tOff != null && t > tOff) on = false;
          }
          ctx.fillStyle = on ? (hl < 0.12 ? '#ffe2a8' : '#ffc77e') : mix(b.col, '#1e1838', 0.6);
          ctx.fillRect(wx, wy, ww, wh);
          if (on) {
            ctx.fillStyle = 'rgba(255,200,130,0.12)';
            ctx.fillRect(wx - 6, wy - 6, ww + 12, wh + 12);
          }
        }
      }
    }
  });
  ctx.restore();
}

/** Pavement, kerb, road with tram rails (subject plane). */
function street(ctx, tone = 0, scroll = 0) {
  ctx.fillStyle = mix('#6a4c6e', '#3a2c50', tone);
  ctx.fillRect(-1200, STREET_Y - 30, W + 2400, 60);
  ctx.fillStyle = mix('#8e6a84', '#4f3d66', tone);
  ctx.fillRect(-1200, STREET_Y - 30, W + 2400, 6);
  const rg = ctx.createLinearGradient(0, STREET_Y + 30, 0, H + 300);
  rg.addColorStop(0, mix('#4a3558', '#2a2244', tone));
  rg.addColorStop(1, mix('#2a1f3c', '#151228', tone));
  ctx.fillStyle = rg;
  ctx.fillRect(-1200, STREET_Y + 30, W + 2400, H);
  ctx.fillStyle = 'rgba(255,200,170,0.25)';
  for (const ry of [STREET_Y + 96, STREET_Y + 126]) ctx.fillRect(-1200, ry, W + 2400, 4);
  ctx.fillStyle = 'rgba(20,14,36,0.3)';
  for (let x = -1200 - (scroll % 90); x < W + 1200; x += 90) ctx.fillRect(x, STREET_Y - 24, 3, 50);
}
function lampPost(ctx, x, on = 1) {
  ctx.fillStyle = '#231a36';
  ctx.fillRect(x - 5, STREET_Y - 420, 10, 420);
  ctx.beginPath();
  ctx.roundRect(x - 26, STREET_Y - 452, 52, 40, [14, 14, 4, 4]);
  ctx.fill();
  if (on > 0) {
    ctx.fillStyle = rgba('#ffe0a8', on);
    ctx.fillRect(x - 18, STREET_Y - 418, 36, 8);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, x, STREET_Y - 410, 160, '#ffcf8a', 0.3 * on);
    ctx.restore();
  }
}

/**
 * Tram (u = 0, a 1940s streetcar) morphing into a modern commuter train (u = 1); (x, y) = rail level, centre.
 * o: { lights (window glow 0..1), wireY (overhead wire, screen y in the same space) }.
 */
function vehicle(ctx, x, y, s, u, t, o = {}) {
  const L = lerp(600, 1100, u), Hb = lerp(200, 185, u), top = -36 - Hb, nose = lerp(26, 120, u);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  // bogies and wheels
  ctx.fillStyle = '#1b1729';
  for (const bx of [-L * 0.3, L * 0.3]) {
    ctx.beginPath();
    ctx.roundRect(bx - 80, -40, 160, 28, 8);
    ctx.fill();
    for (const wx of [-45, 45]) {
      ctx.beginPath();
      ctx.arc(bx + wx, -12, 17, 0, TAU);
      ctx.fill();
    }
  }
  // roof gear: trolley pole (tram) / pantograph (train)
  ctx.strokeStyle = '#1b1729';
  ctx.lineWidth = 6;
  if (u < 1) {
    ctx.globalAlpha = 1 - u;
    ctx.beginPath();
    ctx.moveTo(-L * 0.15, top - 16);
    ctx.lineTo(L * 0.18, (o.wireY ?? top - 200) - 0);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  if (u > 0) {
    ctx.globalAlpha = u;
    ctx.beginPath();
    ctx.moveTo(-60, top - 6);
    ctx.lineTo(0, top - 70);
    ctx.lineTo(60, top - 6);
    ctx.moveTo(-40, top - 70);
    ctx.lineTo(40, top - 70);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  // body outline: blunt tram ends -> long nose
  const body = () => {
    ctx.beginPath();
    ctx.moveTo(-L / 2 + 18, -36);
    ctx.lineTo(L / 2 - 18, -36);
    ctx.quadraticCurveTo(L / 2, -36, L / 2, -56);
    ctx.lineTo(L / 2, top + nose * 0.9);
    ctx.quadraticCurveTo(L / 2 - nose * 0.1, top, L / 2 - nose, top);
    ctx.lineTo(-L / 2 + nose, top);
    ctx.quadraticCurveTo(-L / 2 + nose * 0.1, top, -L / 2, top + nose * 0.9);
    ctx.lineTo(-L / 2, -56);
    ctx.quadraticCurveTo(-L / 2, -36, -L / 2 + 18, -36);
    ctx.closePath();
  };
  body();
  ctx.fillStyle = mix(C.cream, '#e9edf3', u);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = mix(C.teal, '#c9d0dc', u);
  ctx.fillRect(-L / 2, top + Hb * 0.58, L, Hb);
  ctx.fillStyle = mix('#a8423a', C.teal, u); // belt line
  ctx.fillRect(-L / 2, top + Hb * lerp(0.56, 0.62, u), L, lerp(10, 16, u));
  if (u < 1) { // clerestory roof
    ctx.fillStyle = rgba('#3d2a45', 1 - u);
    ctx.fillRect(-L / 2, top, L, 14);
  }
  // windows: separate arched panes (tram) -> one band (train), lit from inside with passengers' heads
  const lights = o.lights ?? 0.6;
  const winCol = mix('#2d2440', '#2d2440', 0);
  const nW = 7;
  const wy0 = top + 36, wh = Hb * 0.38;
  if (u < 0.6) {
    ctx.globalAlpha = 1 - u / 0.6;
    for (let i = 0; i < nW; i++) {
      const wx = -L / 2 + 40 + i * ((L - 80) / nW);
      ctx.fillStyle = winCol;
      ctx.beginPath();
      ctx.roundRect(wx + 6, wy0, (L - 80) / nW - 12, wh, [14, 14, 3, 3]);
      ctx.fill();
      ctx.fillStyle = rgba('#ffc98a', 0.55 * lights);
      ctx.fill();
      ctx.fillStyle = 'rgba(40,28,56,0.75)';
      if (hash(i + 3) < 0.6) {
        ctx.beginPath();
        ctx.arc(wx + 26 + hash(i) * 20, wy0 + wh - 14, 13, 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
  if (u > 0.3) {
    ctx.globalAlpha = seg(u, 0.3, 1);
    ctx.fillStyle = '#2b3550';
    ctx.beginPath();
    ctx.roundRect(-L / 2 + nose * 0.8, wy0, L - nose * 1.6, wh, 10);
    ctx.fill();
    ctx.fillStyle = rgba('#ffe1b0', 0.5 * lights);
    ctx.fill();
    ctx.fillStyle = 'rgba(40,40,70,0.8)';
    for (let i = 0; i < 16; i++) {
      if (hash(i + 40) > 0.65) continue;
      ctx.beginPath();
      ctx.arc(-L / 2 + nose + 30 + i * ((L - nose * 2) / 16), wy0 + wh - 14, 12, 0, TAU);
      ctx.fill();
    }
    // doors
    ctx.fillStyle = 'rgba(60,70,100,0.35)';
    for (const dx of [-0.25, 0.08, 0.36]) ctx.fillRect(dx * L - 34, wy0 - 6, 68, Hb - 30);
    ctx.globalAlpha = 1;
  }
  // gloss
  const gl = ctx.createLinearGradient(0, top, 0, -36);
  gl.addColorStop(0, 'rgba(255,255,255,0.18)');
  gl.addColorStop(0.3, 'rgba(255,255,255,0)');
  gl.addColorStop(1, 'rgba(20,10,40,0.25)');
  ctx.fillStyle = gl;
  ctx.fillRect(-L / 2, top, L, Hb);
  ctx.restore();
  // headlight + its beam
  ctx.fillStyle = '#fff4d8';
  ctx.beginPath();
  ctx.arc(L / 2 - 14, -70, 9, 0, TAU);
  ctx.fill();
  ctx.globalCompositeOperation = 'lighter';
  glow(ctx, L / 2 - 10, -70, 90, '#ffe0a8', 0.45);
  ctx.restore();
}

// ===============================================================================================================
// sisCity: the city. era "1942" (Camus's Paris/Algiers-ish dawn, a tram crossing) or "modern"; time dawn / dusk;
// tram (crossing L->R from x = tramFrom), walker (the worker crossing the frame among commuters), dusk extras:
// darkFrom (windows go out from then on), balcony (the worker on a balcony in the foreground), headlightAt (a train
// light approaching on the elevated line).
// ===============================================================================================================

function sisCity(ctx, t, d, p) {
  const era = oneOf('sisCity', 'era', p.era ?? '1942', ['1942', 'modern']);
  const time = oneOf('sisCity', 'time', p.time ?? 'dawn', ['dawn', 'dusk']);
  const darkFrom = optNum('sisCity', 'darkFrom', p.darkFrom, 0, 600);
  const headlightAt = optNum('sisCity', 'headlightAt', p.headlightAt, 0, 600);
  const tone = time === 'dusk' ? 1 : 0;
  const c = cam(t, d, p, { dz: 0.05 });
  ctx.fillStyle = C.night;
  ctx.fillRect(0, 0, W, H);
  layer(ctx, c, 0.12, () => {
    sky(ctx, era === '1942' ? 'old' : time === 'dusk' ? 'dusk' : 'dawn', -300, STREET_Y - 80);
    stars(ctx, t, tone ? 90 : 30, 420, tone ? 0.9 : 0.3, 4);
    if (tone) sun(ctx, 1450, 760 + t * 4, 110, 0.7, '#ffd9b0', '#f08a62');
    else sun(ctx, 600, 690 - t * 5, 90);
    birds(ctx, t, 6, { x0: -100, y0: 220, speed: 60, color: tone ? '#1d1838' : '#4a3060', scale: 1 });
  });
  const off = darkFrom === undefined ? null : (h) => darkFrom + h * Math.max(0.5, d - darkFrom - 0.3);
  cityLayers(ctx, c, t, era, { tone, lit: tone ? 0.55 : 0.22, off });
  if (headlightAt !== undefined) { // elevated line in the mid plane; the light grows as the train comes
    layer(ctx, c, 0.7, () => {
      ctx.fillStyle = '#1f1838';
      ctx.fillRect(-1200, STREET_Y - 330, W + 2400, 26);
      for (let x = -1100; x < W + 1100; x += 260) ctx.fillRect(x, STREET_Y - 310, 22, 300);
      const u = ease.inOut(seg(t, headlightAt, d));
      if (t > headlightAt) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const hx = lerp(-100, 820, u);
        glow(ctx, hx, STREET_Y - 350, 70 + 230 * u, '#fff0c8', 0.3 + 0.4 * u);
        ctx.fillStyle = `rgba(255,248,225,${0.6 + 0.4 * u})`;
        ctx.beginPath();
        ctx.arc(hx, STREET_Y - 350, 5 + 16 * u, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    });
  }
  layer(ctx, c, 1, () => {
    street(ctx, tone, 0);
    ctx.strokeStyle = 'rgba(30,22,48,0.8)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-1200, STREET_Y - 330);
    ctx.lineTo(W + 1200, STREET_Y - 330);
    ctx.stroke();
    for (let x = -300; x < W + 600; x += 640) lampPost(ctx, x + 120, era === '1942' ? 0.8 : 0.5 + 0.5 * tone);
    if (p.tram) {
      const tx = optNum('sisCity', 'tramFrom', p.tramFrom ?? -400, -2000, 3000) + t * 480;
      vehicle(ctx, tx, STREET_Y + 110, 1, era === '1942' ? 0 : 1, t, { wireY: -440 + 110, lights: 0.7 });
    }
    if (p.walker) {
      // commuters (silhouettes) and the worker crossing among them
      for (let i = 0; i < 6; i++) {
        const dir = i % 2 ? -1 : 1, sp = 120 + hash(i) * 50;
        const x = dir > 0 ? -200 + hash(i + 9) * 900 + t * sp : W + 200 - hash(i + 9) * 900 - t * sp;
        worker(ctx, x, STREET_Y + 40 + (i % 3) * 8, 1.3, poseOf('walk', t * 6 + i), { dir, sil: mix('#2a2046', '#1a1430', tone) });
      }
      worker(ctx, 520 + t * 150, STREET_Y + 70, 1.6, poseOf('walk', t * 6.2));
    }
  });
  if (p.balcony) {
    layer(ctx, c, 1.6, () => {
      // his balcony: railing across the bottom, the worker leaning on it, looking at the city
      const bx = 1380;
      worker(ctx, bx, 1160, 2.3, poseOf('stand', t * 1.2, { lean: 0.12 }), { dir: -1, sil: '#120e22' });
      ctx.fillStyle = '#120e22';
      ctx.fillRect(-400, 905, W + 800, 18);
      ctx.fillRect(-400, 1000, W + 800, 400);
      for (let x = -380; x < W + 400; x += 46) ctx.fillRect(x, 915, 7, 100);
      ctx.fillStyle = 'rgba(255,170,130,0.35)';
      ctx.fillRect(-400, 905, W + 800, 3);
    });
  }
  motes(ctx, t, 20, [0, 200, W, 700], C.gold, 0.3, 21);
  tint(ctx, C.night, 0.45);
  paperGrain(ctx, t);
}

// ===============================================================================================================
// sisTram: a street stop. The 1940s tram rolls in (arriveAt), then morphs (morphAt) — with the street around it —
// into a modern train, which leaves at leaveAt. The worker waits on the platform.
// ===============================================================================================================

function sisTram(ctx, t, d, p) {
  const arriveAt = optNum('sisTram', 'arriveAt', p.arriveAt ?? 0, 0, 600);
  const morphAt = optNum('sisTram', 'morphAt', p.morphAt ?? d * 0.5, 0, 600);
  const leaveAt = optNum('sisTram', 'leaveAt', p.leaveAt ?? d, 0, 600);
  const u = ease.inOut(seg(t, morphAt, morphAt + 0.9));
  const c = cam(t, d, p, { dz: 0.06 });
  ctx.fillStyle = C.night;
  ctx.fillRect(0, 0, W, H);
  layer(ctx, c, 0.12, () => {
    ctx.save();
    sky(ctx, 'old', -300, STREET_Y - 80);
    ctx.globalAlpha = u;
    sky(ctx, 'dawn', -300, STREET_Y - 80);
    ctx.restore();
    sun(ctx, 420, 640 - t * 5, 80);
  });
  cityLayers(ctx, c, t, '1942', { alpha: 1 - u, lit: 0.25 });
  if (u > 0) cityLayers(ctx, c, t, 'modern', { alpha: u, lit: 0.25 });
  layer(ctx, c, 1, () => {
    street(ctx, 0, 0);
    ctx.strokeStyle = 'rgba(30,22,48,0.8)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-1200, STREET_Y - 330);
    ctx.lineTo(W + 1200, STREET_Y - 330);
    ctx.stroke();
    for (let x = -300; x < W + 600; x += 640) lampPost(ctx, x + 120, 0.6);
    // in: decelerate to the stop; out: accelerate away
    const stopX = 960;
    const ain = ease.out(seg(t, arriveAt, arriveAt + 1.4));
    const aout = seg(t, leaveAt, leaveAt + 2) ** 2;
    const vx = lerp(-900, stopX, ain) + aout * 2400 + Math.sin(t * 9) * (1 - ain) * 2;
    vehicle(ctx, vx, STREET_Y + 110, 1, u, t, { wireY: -440 + 110, lights: 0.7 });
  });
  layer(ctx, c, 1.35, () => {
    // platform edge and the waiting worker (back to us three-quarter: side view facing the tracks)
    ctx.fillStyle = '#2a1f3e';
    ctx.fillRect(-500, 1010, W + 1000, 200);
    ctx.fillStyle = rgba(C.gold, 0.6);
    ctx.fillRect(-500, 1010, W + 1000, 8);
    worker(ctx, 1500, 1040, 2.1, poseOf('stand', t * 1.4, { arms: [[0.15, 0.6], [-0.05, 0.2]] }), { dir: -1 });
  });
  motes(ctx, t, 20, [0, 200, W, 700], C.gold, 0.3, 31);
  tint(ctx, C.night, 0.4);
  paperGrain(ctx, t);
}

// ===============================================================================================================
// sisLoop: Camus's day as a loop. Eight badges round a ring appear on their words (beats [{at, icon, label, hours?,
// extra?: {at, icon}}]); the camera hops to each new badge, a small glowing boulder rolls along the ring behind them,
// and after the last one the camera pulls back and the loop closes onto the first badge again.
// ===============================================================================================================

const LOOP_ICONS = ['rise', 'tram', 'office', 'factory', 'meal', 'work', 'sleep'];
const RING = { x: 960, y: 535, rx: 600, ry: 300, r: 96 };

function badgeSky(ctx, r, top, bottom) {
  const g = ctx.createLinearGradient(0, -r, 0, r);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(-r, -r, r * 2, r * 2);
}
/** One mini-scene inside a badge (local coords, radius r), age = seconds since it appeared. */
function loopIcon(ctx, icon, r, age, t, evening) {
  const ground = (col) => {
    ctx.fillStyle = col;
    ctx.fillRect(-r, r * 0.42, r * 2, r);
  };
  if (icon === 'rise') {
    badgeSky(ctx, r, '#5c3d7a', '#ffb27a');
    sun(ctx, 0, r * 0.5 - ease.out(seg(age, 0, 1.2)) * r * 0.55 - age * 3, r * 0.26);
    ground('#3d2a55');
  } else if (icon === 'tram') {
    badgeSky(ctx, r, evening ? '#3a2a5e' : '#f2c7a0', evening ? '#d0707a' : '#f7dcc0');
    ground(evening ? '#2a2046' : '#7a5a7c');
    const x = lerp(-r * 1.6, r * 0.2, ease.out(seg(age, 0, 0.9))) + age * 6;
    vehicle(ctx, evening ? -x : x, r * 0.55, 0.3, 0, t, { wireY: -r * 4, lights: evening ? 1 : 0.3 });
  } else if (icon === 'office' || icon === 'factory') {
    badgeSky(ctx, r, '#9ec3d0', '#f5d8b0');
    ground('#6d5a7a');
    if (icon === 'office') {
      ctx.fillStyle = '#5b6c90';
      ctx.fillRect(-r * 0.45, -r * 0.6, r * 0.9, r * 1.1);
      ctx.fillStyle = '#ffd99a';
      for (let j = 0; j < 5; j++) for (let i = 0; i < 4; i++) if (hash(i + j * 5) < 0.6) ctx.fillRect(-r * 0.36 + i * r * 0.2, -r * 0.5 + j * r * 0.18, r * 0.11, r * 0.1);
    } else {
      ctx.fillStyle = '#8a5a6a';
      ctx.beginPath();
      ctx.moveTo(-r * 0.7, r * 0.45);
      for (let i = 0; i < 3; i++) {
        ctx.lineTo(-r * 0.7 + i * r * 0.45, -r * 0.05);
        ctx.lineTo(-r * 0.7 + (i + 1) * r * 0.45, -r * 0.3);
        ctx.lineTo(-r * 0.7 + (i + 1) * r * 0.45, -r * 0.05);
      }
      ctx.lineTo(r * 0.65, r * 0.45);
      ctx.fill();
      ctx.fillRect(r * 0.35, -r * 0.75, r * 0.14, r * 0.5);
      for (let i = 0; i < 4; i++) {
        const ph = (t * 0.5 + i / 4) % 1;
        ctx.fillStyle = `rgba(250,235,235,${0.6 * (1 - ph)})`;
        ctx.beginPath();
        ctx.arc(r * 0.42 + ph * r * 0.3, -r * 0.8 - ph * r * 0.5, r * (0.07 + ph * 0.1), 0, TAU);
        ctx.fill();
      }
    }
  } else if (icon === 'meal') {
    badgeSky(ctx, r, evening ? '#4c2e62' : '#f6c69a', evening ? '#b8506a' : '#fbe1c4');
    ctx.fillStyle = evening ? '#2a2046' : '#a86a6a';
    ctx.fillRect(-r, r * 0.25, r * 2, r);
    ctx.fillStyle = C.cream;
    ctx.beginPath();
    ctx.arc(0, r * 0.08, r * 0.48, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = C.coral;
    ctx.fillRect(-r * 0.48, r * 0.06, r * 0.96, r * 0.06);
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = r * 0.05;
    ctx.lineCap = 'round';
    for (let i = -1; i <= 1; i++) {
      const ph = (t * 0.8 + i * 0.3) % 1;
      ctx.globalAlpha = Math.sin(ph * Math.PI);
      ctx.beginPath();
      ctx.moveTo(i * r * 0.2, -r * 0.05 - ph * r * 0.2);
      ctx.bezierCurveTo(i * r * 0.2 + r * 0.1, -r * 0.2 - ph * r * 0.2, i * r * 0.2 - r * 0.1, -r * 0.3 - ph * r * 0.2, i * r * 0.2, -r * 0.45 - ph * r * 0.2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else if (icon === 'work') {
    badgeSky(ctx, r, '#e9b98f', '#f6dcc0');
    ctx.fillStyle = '#7b4152';
    ctx.fillRect(-r, r * 0.3, r * 2, r);
    ctx.fillStyle = '#2b3550';
    ctx.beginPath();
    ctx.roundRect(r * 0.05, -r * 0.3, r * 0.6, r * 0.42, 6);
    ctx.fill();
    ctx.fillStyle = rgba('#bfe0ff', 0.6 + 0.2 * Math.sin(t * 6));
    ctx.fillRect(r * 0.1, -r * 0.25, r * 0.5, r * 0.3);
    worker(ctx, -r * 0.3, r * 0.3, 0.55, poseOf('sit', t, { arms: [[1.2 + 0.1 * Math.sin(t * 14), 0.5], [1.1 + 0.1 * Math.sin(t * 14 + 2), 0.6]] }), { hip: true });
  } else if (icon === 'sleep') {
    badgeSky(ctx, r, '#141a3c', '#3a2a60');
    stars(ctx, t, 12, r, 1, 2);
    ctx.fillStyle = C.cream;
    ctx.beginPath();
    ctx.arc(r * 0.35, -r * 0.4, r * 0.2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#141a3c';
    ctx.beginPath();
    ctx.arc(r * 0.43, -r * 0.46, r * 0.18, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#5a3d6e';
    ctx.fillRect(-r * 0.75, r * 0.15, r * 1.5, r * 0.3);
    ctx.fillStyle = C.paper;
    ctx.beginPath();
    ctx.roundRect(-r * 0.7, r * 0.02, r * 0.35, r * 0.16, 6);
    ctx.fill();
    ctx.fillStyle = '#86b19c';
    ctx.beginPath();
    ctx.roundRect(-r * 0.32, r * 0.04 + Math.sin(t * 1.5) * 2, r * 1.0, r * 0.18, 8);
    ctx.fill();
    ctx.fillStyle = FIG.hair;
    ctx.beginPath();
    ctx.arc(-r * 0.46, -r * 0.02, r * 0.11, 0, TAU);
    ctx.fill();
  }
}

function sisLoop(ctx, t, d, p) {
  const beats = memo(p, 'beats', () => beatList('sisLoop', 'beats', p.beats, (b, where) => {
    oneOf(where, 'icon', b.icon, LOOP_ICONS);
    if (typeof b.label !== 'string' || !b.label) throw new Error(`${where}: label is required`);
    if (b.extra) {
      oneOf(`${where}.extra`, 'icon', b.extra.icon, LOOP_ICONS);
      if (!(b.extra.at > b.at)) throw new Error(`${where}: extra.at must come after at`);
    }
  }, { min: 3, max: 12 }));
  const n = beats.length;
  const pos = (i) => {
    const a = -Math.PI / 2 + (i / n) * TAU;
    return [RING.x + Math.cos(a) * RING.rx, RING.y + Math.sin(a) * RING.ry];
  };
  // camera: hop to the newest badge, pull back after the last
  let k = -1;
  beats.forEach((b, i) => { if (t >= b.at - 0.15) k = i; });
  const lastAt = beats[n - 1].at;
  // after the last badge: the trail closes, the camera pulls back, the first badge lights again — fitted to what is
  // left of the shot
  const tail = clamp(d - lastAt, 0.8, 1.6);
  const back = ease.inOut(seg(t, lastAt + 0.2 * tail, lastAt + 0.75 * tail));
  const target = (i) => {
    if (i < 0) return { x: pos(0)[0], y: pos(0)[1], z: 1.9 };
    const [x, y] = pos(i);
    return { x, y, z: 1.75 };
  };
  const kPrev = Math.max(-1, k - 1), hop = ease.inOut(seg(t, (beats[k]?.at ?? 0) - 0.15, (beats[k]?.at ?? 0) + 0.3));
  const A = target(kPrev), B = target(k);
  let cx = lerp(A.x, B.x, hop), cy = lerp(A.y, B.y, hop), z = lerp(A.z, B.z, hop);
  cx = lerp(cx, W / 2, back);
  cy = lerp(cy, H / 2 + 20, back);
  z = lerp(z, 1.02, back) * (1 + 0.01 * t);
  z = Math.max(1, z);
  const c = { z, cx: clamp(cx, W / (2 * z), W - W / (2 * z)) + Math.sin(t * 0.5) * 4, cy: clamp(cy, H / (2 * z), H - H / (2 * z)) + Math.cos(t * 0.4) * 3 };
  // the backdrop follows the day: dawn -> day -> dusk -> night
  const prog = k < 0 ? 0 : k / (n - 1);
  const bgTop = prog < 0.5 ? mix('#2b2a5a', '#3c4a7a', prog * 2) : mix('#3c4a7a', '#101432', (prog - 0.5) * 2);
  const bgBot = prog < 0.5 ? mix('#c4607a', '#d99a7a', prog * 2) : mix('#d99a7a', '#2a2050', (prog - 0.5) * 2);
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, bgTop);
  bg.addColorStop(1, bgBot);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  layer(ctx, c, 0.3, () => motes(ctx, t, 60, [-400, -300, W + 800, H + 600], C.gold, 0.35, 41));
  layer(ctx, c, 1, () => {
    // ring track: faint full ellipse, bright up to the newest badge (and all of it once the loop closes)
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(255,240,220,0.14)';
    ctx.setLineDash([2, 16]);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.ellipse(RING.x, RING.y, RING.rx, RING.ry, 0, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    const close = seg(t, lastAt + 0.1 * tail, lastAt + 0.6 * tail);
    const kk = k < 0 ? 0 : k + hop - 1;
    const trail = clamp((kk + (k === n - 1 ? close : 0)) / n, 0, 0.9999); // a full 2π arc would draw nothing
    if (trail > 0) {
      ctx.strokeStyle = rgba(C.gold, 0.85);
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.ellipse(RING.x, RING.y, RING.rx, RING.ry, 0, -Math.PI / 2, -Math.PI / 2 + trail * TAU);
      ctx.stroke();
    }
    const head = -Math.PI / 2 + (trail >= 0.9999 ? 1 + (t - lastAt - 0.6 * tail) * 0.12 : trail) * TAU;
    beats.forEach((b, i) => {
      const age = t - b.at + 0.06;
      if (age < 0) return;
      const [x, y] = pos(i);
      const pop = ease.outBack(seg(age, 0, 0.45));
      const r = RING.r * pop;
      // re-lit "rising" when the loop closes
      const again = i === 0 ? seg(t, lastAt + 0.6 * tail, lastAt + 0.8 * tail) * (1 - 0.6 * seg(t, lastAt + 0.9 * tail, lastAt + 2 * tail)) : 0;
      ctx.save();
      ctx.translate(x, y + Math.sin(t * 1.3 + i) * 4);
      ctx.fillStyle = 'rgba(15,10,30,0.35)';
      ctx.beginPath();
      ctx.ellipse(0, r * 1.05, r * 0.8, r * 0.14, 0, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.save();
      ctx.clip();
      loopIcon(ctx, b.icon, RING.r, age, t, i >= n / 2);
      if (b.extra && t >= b.extra.at) { // the second half slides in: "the office or the factory"
        const e = ease.out(seg(t, b.extra.at, b.extra.at + 0.4));
        ctx.beginPath();
        ctx.rect(RING.r * (1 - e * 1.0), -RING.r, RING.r * 2, RING.r * 2);
        ctx.clip();
        ctx.translate(RING.r * 0.5 * e, 0);
        loopIcon(ctx, b.extra.icon, RING.r, t - b.extra.at, t, false);
      }
      ctx.restore();
      if (b.extra && t >= b.extra.at) {
        const e = ease.out(seg(t, b.extra.at, b.extra.at + 0.4));
        ctx.strokeStyle = rgba(C.cream, 0.9);
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(RING.r * (1 - e), -r);
        ctx.lineTo(RING.r * (1 - e), r);
        ctx.stroke();
      }
      ctx.lineWidth = 7;
      ctx.strokeStyle = again > 0 ? mix(C.cream, ACC, again) : C.cream;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.stroke();
      // four hours: a third of a clock dial fills round the badge
      if (b.hours) {
        const h = ease.inOut(seg(age, 0, 0.7)) * (b.hours / 12);
        ctx.strokeStyle = C.gold;
        ctx.lineWidth = 12;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, r + 18, -Math.PI / 2, -Math.PI / 2 + h * TAU);
        ctx.stroke();
        ctx.font = F(800, 30);
        ctx.fillStyle = C.gold;
        ctx.textAlign = 'center';
        ctx.globalAlpha = seg(age, 0.2, 0.5);
        ctx.fillText(`${b.hours}H`, Math.cos(-Math.PI / 2 + h * TAU * 0.5) * (r + 52), Math.sin(-Math.PI / 2 + h * TAU * 0.5) * (r + 52) + 10);
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    });
    // the little boulder rolling along the trail head (keeps going round once the loop is closed)
    boulder(ctx, RING.x + Math.cos(head) * RING.rx, RING.y + Math.sin(head) * RING.ry, 24, head * 6, { light: [0.6, -0.8], glow: 1 });
    // labels last, so no badge covers its neighbour's
    beats.forEach((b, i) => {
      const age = t - b.at + 0.06;
      if (age < 0) return;
      const [x, y] = pos(i);
      ctx.globalAlpha = seg(age, 0.1, 0.4);
      ctx.font = F(800, 28);
      ctx.textAlign = 'center';
      ctx.fillStyle = C.cream;
      const r = RING.r * ease.outBack(seg(age, 0, 0.45));
      ctx.fillText(b.label + (b.extra && t >= b.extra.at ? b.extra.label ?? '' : ''), x, y + Math.sin(t * 1.3 + i) * 4 + r + 58);
      ctx.globalAlpha = 1;
    });
    // the day's centre: a clock that runs once round across the shot
    ctx.save();
    ctx.translate(RING.x, RING.y);
    const sweep = clamp(prog + (k === n - 1 ? close / n : 0)) * TAU;
    ctx.strokeStyle = 'rgba(255,240,220,0.25)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 120, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = C.cream;
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.sin(sweep * 2 + t * 0.4) * 95, -Math.cos(sweep * 2 + t * 0.4) * 95);
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.sin(sweep) * 65, -Math.cos(sweep) * 65);
    ctx.stroke();
    ctx.fillStyle = C.cream;
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, TAU);
    ctx.fill();
    ctx.restore();
  });
  paperGrain(ctx, t);
}

// ===============================================================================================================
// sisWeek: MON..SAT as cards on a conveyor that never stops (the week repeating), the worker walking on it in place;
// marks [{at, day}] light a card on its word.
// ===============================================================================================================

const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

function sisWeek(ctx, t, d, p) {
  const marks = memo(p, 'marks', () => (p.marks === undefined ? [] : beatList('sisWeek', 'marks', p.marks, (b, where) => oneOf(where, 'day', b.day, DAYS), { min: 1, max: 12 })));
  const c = cam(t, d, p, { dz: 0.05 });
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#2a2a5c');
  bg.addColorStop(1, '#c4607a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  layer(ctx, c, 0.3, () => {
    sun(ctx, 960, 640, 330, 0.7, '#ffe0b8', '#f7a070');
    motes(ctx, t, 50, [-300, -200, W + 600, H + 400], C.gold, 0.35, 51);
  });
  const CW = 250, CH = 320, GAP = 40, SP = 140; // card size, gap, conveyor speed px/s
  const cy = 640;
  layer(ctx, c, 1, () => {
    const period = (CW + GAP) * 6, off = (t * SP) % period;
    for (let rep = -2; rep <= 2; rep++) {
      DAYS.forEach((day, i) => {
        const x = 960 - 2.5 * (CW + GAP) + i * (CW + GAP) + rep * period - off + 80;
        if (x < -CW * 2 || x > W + CW * 2) return;
        const lit = marks.filter((m) => m.day === day).reduce((a, m) => Math.max(a, env(t, m.at - 0.05, m.at + 1.6, 0.15, 0.6)), 0);
        const flip = marks.filter((m) => m.day === day).reduce((a, m) => Math.max(a, 1 - Math.abs(seg(t, m.at - 0.05, m.at + 0.35) * 2 - 1)), 0);
        ctx.save();
        ctx.translate(x + CW / 2, cy);
        ctx.scale(1 - 0.9 * flip * 0.5, 1);
        ctx.translate(0, -18 * lit);
        ctx.fillStyle = 'rgba(20,12,40,0.3)';
        ctx.beginPath();
        ctx.roundRect(-CW / 2 + 10, -CH / 2 + 16, CW, CH, 22);
        ctx.fill();
        ctx.fillStyle = mix(C.paper, '#fff6ea', lit);
        ctx.beginPath();
        ctx.roundRect(-CW / 2, -CH / 2, CW, CH, 22);
        ctx.fill();
        ctx.fillStyle = mix('#3a2c5c', ACC, lit);
        ctx.beginPath();
        ctx.roundRect(-CW / 2, -CH / 2, CW, 78, [22, 22, 0, 0]);
        ctx.fill();
        ctx.font = F(800, 46);
        ctx.textAlign = 'center';
        ctx.fillStyle = C.cream;
        ctx.fillText(day, 0, -CH / 2 + 56);
        // the same day on every card: eight dots round a little ring, a tiny rock on it
        ctx.strokeStyle = 'rgba(60,40,80,0.35)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 50, 72, 0, TAU);
        ctx.stroke();
        for (let k = 0; k < 8; k++) {
          const a = -Math.PI / 2 + (k / 8) * TAU;
          ctx.fillStyle = k < 4 ? '#c4607a' : '#3a2c5c';
          ctx.beginPath();
          ctx.arc(Math.cos(a) * 72, 50 + Math.sin(a) * 72, 10, 0, TAU);
          ctx.fill();
        }
        const ra = -Math.PI / 2 + (t * 1.2 + i * 0.4) * TAU * 0.25;
        ctx.fillStyle = ACC;
        ctx.beginPath();
        ctx.arc(Math.cos(ra) * 72, 50 + Math.sin(ra) * 72, 13, 0, TAU);
        ctx.fill();
        ctx.restore();
      });
    }
    // the worker walking on top of the cards: the week slides away under his feet, he goes nowhere
    worker(ctx, 960, cy - CH / 2 + 2, 1.45, poseOf('walk', t * 7.5));
  });
  tint(ctx, C.night, 0.35);
  paperGrain(ctx, t);
}

// ---- front / back view and top view of the worker (for crowds, roads, the elevator) ----------------------------

/** Worker seen from the front (faceless) or the back (o.back), feet at (x, y); o: { walk 0..1, ph, sil, shirt }. */
function figureFront(ctx, x, y, s, o = {}) {
  const sil = o.sil, ph = o.ph ?? 0, walking = o.walk ?? 0;
  const col = (k) => sil ?? (k === 'shirt' && o.shirt ? o.shirt : FIG[k]);
  const bob = walking * Math.abs(Math.sin(ph)) * 4;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  for (const side of [-1, 1]) {
    const lift = walking * Math.max(0, side * Math.sin(ph)) * 16;
    ctx.fillStyle = col(side < 0 ? 'pantsShade' : 'pants');
    ctx.beginPath();
    ctx.roundRect(side * 11 - 9, -94 - bob, 18, 92 - lift + bob, 8);
    ctx.fill();
    ctx.fillStyle = col('shoe');
    ctx.beginPath();
    ctx.ellipse(side * 11, -4 - lift, 11, 7, 0, 0, TAU);
    ctx.fill();
  }
  for (const side of [-1, 1]) {
    const sw = walking * Math.sin(ph) * side * 0.16;
    ctx.save();
    ctx.translate(side * 23, -150 - bob);
    ctx.rotate(side * 0.1 + sw);
    ctx.fillStyle = col(side < 0 ? 'shirtShade' : 'shirt');
    ctx.beginPath();
    ctx.roundRect(-7, 0, 14, 62, 7);
    ctx.fill();
    ctx.fillStyle = col('skin');
    ctx.beginPath();
    ctx.arc(0, 66, 7.5, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = col('shirt');
  ctx.beginPath();
  ctx.roundRect(-24, -158 - bob, 48, 70, [18, 18, 8, 8]);
  ctx.fill();
  if (!sil) {
    ctx.fillStyle = col('shirtShade');
    ctx.beginPath();
    ctx.roundRect(-24, -158 - bob, 14, 70, [18, 0, 0, 8]);
    ctx.fill();
  }
  ctx.fillStyle = col('pants');
  ctx.beginPath();
  ctx.roundRect(-23, -96 - bob, 46, 14, 6);
  ctx.fill();
  ctx.fillStyle = col('skin');
  ctx.fillRect(-5, -170 - bob, 10, 14);
  ctx.beginPath();
  ctx.arc(0, -186 - bob, 18, 0, TAU);
  ctx.fill();
  ctx.fillStyle = col('hair');
  ctx.beginPath();
  if (o.back) ctx.arc(0, -187 - bob, 19, 0, TAU);
  else {
    ctx.arc(0, -186 - bob, 19, Math.PI * 1.02, Math.PI * 1.98);
    ctx.quadraticCurveTo(4, -194 - bob, -18, -184 - bob);
  }
  ctx.fill();
  ctx.restore();
}

/** A person seen from above: shadow, shoulders, swinging arms, head (hair); heading ang, gait phase ph. */
function personTop(ctx, x, y, s, ang, ph, col, hair = FIG.hair, moving = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(20,10,30,0.28)';
  ctx.beginPath();
  ctx.ellipse(16 * s, 12 * s, 20 * s, 12 * s, 0.6, 0, TAU);
  ctx.fill();
  ctx.rotate(ang);
  const sw = Math.sin(ph) * 7 * s * moving;
  ctx.fillStyle = mix(col, '#1c1830', 0.25);
  ctx.beginPath();
  ctx.ellipse(sw, -17 * s, 6 * s, 5 * s, 0, 0, TAU);
  ctx.ellipse(-sw, 17 * s, 6 * s, 5 * s, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.ellipse(0, 0, 10 * s, 17 * s, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = hair;
  ctx.beginPath();
  ctx.arc(1.5 * s, 0, 9 * s, 0, TAU);
  ctx.fill();
  ctx.restore();
}

// ===============================================================================================================
// sisBedroom: seen from the ceiling — the worker awake in bed, the alarm (ringing until ringUntil), light through
// the blinds sliding over the blanket, the fan's shadow turning. rubAt: he lifts a hand to his face.
// ===============================================================================================================

function sisBedroom(ctx, t, d, p) {
  const ringUntil = optNum('sisBedroom', 'ringUntil', p.ringUntil ?? 0, 0, 600);
  const rubAt = optNum('sisBedroom', 'rubAt', p.rubAt, 0, 600);
  const c = cam(t, d, p, { dz: 0.06 });
  ctx.fillStyle = '#2a1c36';
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  applyCam(ctx, c, 1);
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-0.12 + t * 0.012);
  ctx.translate(-W / 2, -H / 2);
  // floorboards
  ctx.fillStyle = '#4a2e48';
  ctx.fillRect(-800, -800, W + 1600, H + 1600);
  ctx.fillStyle = 'rgba(20,10,30,0.25)';
  for (let x = -800; x < W + 800; x += 110) ctx.fillRect(x, -800, 4, H + 1600);
  // rug
  ctx.fillStyle = '#7a4a7e';
  ctx.beginPath();
  ctx.roundRect(380, 200, 1160, 900, 30);
  ctx.fill();
  // bed frame, sheet, pillow
  const bx = 560, by = 40, bw = 800, bh = 1060;
  ctx.fillStyle = '#5c3346';
  ctx.beginPath();
  ctx.roundRect(bx - 26, by - 40, bw + 52, bh + 60, 18);
  ctx.fill();
  ctx.fillStyle = '#efe0cc';
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 12);
  ctx.fill();
  ctx.fillStyle = '#fff6ea';
  ctx.beginPath();
  ctx.roundRect(bx + 170, by + 40, 460, 170, 40);
  ctx.fill();
  // the worker: head on the pillow (faceless, hair round the top), body under the blanket
  const breath = Math.sin(t * 1.5) * 0.012;
  const hx = bx + bw / 2 - 20, hy = by + 150;
  ctx.fillStyle = FIG.skin;
  ctx.beginPath();
  ctx.arc(hx, hy, 54, 0, TAU);
  ctx.fill();
  ctx.fillStyle = FIG.hair;
  ctx.beginPath();
  ctx.arc(hx, hy, 57, Math.PI * 0.95, Math.PI * 2.05);
  ctx.quadraticCurveTo(hx, hy - 10, hx - 57, hy + 3);
  ctx.fill();
  ctx.fillStyle = FIG.shirt;
  ctx.beginPath();
  ctx.roundRect(hx - 110, hy + 50, 220, 120, 40);
  ctx.fill();
  // blanket
  ctx.save();
  ctx.translate(bx + bw / 2, by + 300);
  ctx.scale(1, 1 + breath);
  ctx.fillStyle = '#86b19c';
  ctx.beginPath();
  ctx.roundRect(-bw / 2 - 10, 0, bw + 20, bh - 260, [30, 30, 12, 12]);
  ctx.fill();
  ctx.fillStyle = '#9cc4b0';
  ctx.fillRect(-bw / 2 - 10, 0, bw + 20, 46);
  ctx.strokeStyle = 'rgba(40,70,70,0.25)';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  for (const [x0, y0, x1, y1] of [[-200, 140, -40, 420], [120, 200, 250, 560], [-60, 520, 60, 700]]) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo((x0 + x1) / 2 + 40, (y0 + y1) / 2, x1, y1);
    ctx.stroke();
  }
  ctx.restore();
  // arms on the blanket; the near one rises to the face at rubAt
  const rub = rubAt === undefined ? 0 : env(t, rubAt, rubAt + 2.2, 0.6, 0.6);
  ctx.strokeStyle = FIG.shirt;
  ctx.lineCap = 'round';
  ctx.lineWidth = 38;
  ctx.beginPath();
  ctx.moveTo(hx - 120, hy + 110);
  ctx.lineTo(hx - 160, hy + 280);
  ctx.lineTo(hx - 90, hy + 380);
  ctx.stroke();
  const ex = lerp(hx + 170, hx + 150, rub), ey = lerp(hy + 300, hy + 120, rub);
  const wx = lerp(hx + 110, hx + 30, rub), wy = lerp(hy + 400, hy + 10, rub);
  ctx.beginPath();
  ctx.moveTo(hx + 120, hy + 110);
  ctx.lineTo(ex, ey);
  ctx.lineTo(wx, wy);
  ctx.stroke();
  ctx.fillStyle = FIG.skin;
  for (const [x, y] of [[hx - 90, hy + 395], [wx + Math.sin(t * 3) * 6 * rub, wy + 8]]) {
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, TAU);
    ctx.fill();
  }
  // nightstand with the alarm clock (accent) and the phone
  const nx = bx + bw + 60, ny = by + 60;
  ctx.fillStyle = '#6b3a50';
  ctx.beginPath();
  ctx.roundRect(nx, ny, 260, 260, 14);
  ctx.fill();
  const ring = t < ringUntil ? 1 : 0;
  const jx = ring * Math.sin(t * 61) * 5, jy = ring * Math.sin(t * 47) * 5;
  ctx.fillStyle = ACC;
  ctx.beginPath();
  ctx.arc(nx + 90 + jx, ny + 100 + jy, 52, 0, TAU);
  ctx.fill();
  ctx.fillStyle = C.cream;
  ctx.beginPath();
  ctx.arc(nx + 90 + jx, ny + 100 + jy, 38, 0, TAU);
  ctx.fill();
  if (ring) {
    ctx.strokeStyle = C.gold;
    for (let k = 0; k < 3; k++) {
      const ph = (t * 2.5 + k / 3) % 1;
      ctx.globalAlpha = 1 - ph;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(nx + 90, ny + 100, 60 + ph * 120, 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = '#1c1830';
  ctx.beginPath();
  ctx.roundRect(nx + 150, ny + 150, 70, 120, 12);
  ctx.fill();
  // light through the blinds: warm stripes drifting across everything
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-0.6);
  for (let i = -8; i < 8; i++) {
    const y = i * 120 + ((t * 14) % 120);
    const g = ctx.createLinearGradient(-1200, 0, 1200, 0);
    g.addColorStop(0, 'rgba(255,190,130,0)');
    g.addColorStop(0.45, 'rgba(255,190,130,0.13)');
    g.addColorStop(1, 'rgba(255,190,130,0.02)');
    ctx.fillStyle = g;
    ctx.fillRect(-1400, y, 2800, 46);
  }
  ctx.restore();
  ctx.restore();
  // ceiling fan shadow turning above (nearest plane)
  ctx.save();
  applyCam(ctx, c, 1.4);
  ctx.translate(980, 560);
  ctx.rotate(t * 1.6);
  ctx.fillStyle = 'rgba(15,8,25,0.16)';
  for (let k = 0; k < 4; k++) {
    ctx.rotate(Math.PI / 2);
    ctx.beginPath();
    ctx.ellipse(0, -330, 60, 300, 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  motes(ctx, t, 26, [0, 0, W, H], C.gold, 0.3, 61);
  tint(ctx, '#140c22', 0.55);
  paperGrain(ctx, t);
}

// ===============================================================================================================
// sisTrain: the morning train. view "car": a carriage seen side-on, the city racing past the windows, passengers on
// their phones, the worker among them; view "phone": his hands and the feed scrolling by.
// ===============================================================================================================

function hand(ctx, x, y, s, rot, mirror = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s * mirror, s);
  ctx.rotate(rot);
  ctx.fillStyle = FIG.shirt;
  ctx.beginPath();
  ctx.roundRect(-60, 70, 120, 400, 40);
  ctx.fill();
  ctx.fillStyle = FIG.shirtShade;
  ctx.fillRect(-60, 70, 120, 26);
  ctx.fillStyle = FIG.skin;
  ctx.beginPath();
  ctx.roundRect(-52, -60, 104, 150, 44);
  ctx.fill();
  ctx.fillStyle = FIG.skinShade;
  ctx.beginPath();
  ctx.roundRect(-52, -10, 30, 90, 14);
  ctx.fill();
  ctx.restore();
}

function sisTrain(ctx, t, d, p) {
  const view = oneOf('sisTrain', 'view', p.view ?? 'car', ['car', 'phone']);
  const c = cam(t, d, p, { dz: 0.05 });
  const sway = Math.sin(t * 6.3) * 2 + Math.sin(t * 2.1) * 3;
  if (view === 'phone') return trainPhone(ctx, t, d, p, c, sway);
  ctx.fillStyle = '#1d1732';
  ctx.fillRect(0, 0, W, H);
  // outside: sky and the city racing by (behind the window band)
  layer(ctx, c, 0.9, () => {
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < 4; i++) ctx.roundRect(-200 + i * 600, 170, 480, 380, 40);
    ctx.clip();
    sky(ctx, 'dawn', 100, 620);
    sun(ctx, 1500, 520, 70);
    for (const [k, col, sp, hmin, hmax] of [[0, '#c48aa0', 160, 120, 300], [1, '#9a6a8d', 900, 160, 380]]) {
      const off = (t * sp) % 2400;
      ctx.fillStyle = col;
      for (let i = 0; i < 40; i++) {
        const x = ((i * 137 + k * 50) % 2400) - off;
        const xx = x < -400 ? x + 2400 : x;
        const h = hmin + hash(i + k * 99) * (hmax - hmin);
        ctx.fillRect(xx - 200, 560 - h, 90 + hash(i * 3 + k) * 60, h);
      }
    }
    // catenary poles flicking past
    ctx.fillStyle = '#2a1f3e';
    const po = (t * 2600) % 900;
    for (let x = -po; x < W + 900; x += 900) ctx.fillRect(x - 200, 150, 18, 420);
    ctx.restore();
  });
  layer(ctx, c, 1, () => {
    ctx.translate(0, sway);
    // carriage wall around the windows
    ctx.fillStyle = '#e8d9c6';
    ctx.beginPath();
    ctx.rect(-400, 0, W + 800, 700);
    for (let i = 0; i < 4; i++) ctx.roundRect(-200 + i * 600, 170, 480, 380, 40);
    ctx.fill('evenodd');
    ctx.fillStyle = 'rgba(80,50,90,0.18)';
    ctx.fillRect(-400, 0, W + 800, 120);
    // rail and hand straps swinging
    ctx.fillStyle = '#9a8a9e';
    ctx.fillRect(-400, 96, W + 800, 12);
    for (let x = -100; x < W + 200; x += 170) {
      ctx.save();
      ctx.translate(x, 104);
      ctx.rotate(Math.sin(t * 2.4 + x * 0.01) * 0.12 + sway * 0.01);
      ctx.fillStyle = '#7a6a80';
      ctx.fillRect(-3, 0, 6, 60);
      ctx.strokeStyle = '#3a2c50';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(0, 78, 18, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
    // seat bench
    ctx.fillStyle = C.teal;
    ctx.beginPath();
    ctx.roundRect(-300, 560, W + 600, 150, 30);
    ctx.fill();
    ctx.fillStyle = C.tealDeep;
    ctx.fillRect(-300, 720, W + 600, 70);
    ctx.fillStyle = '#3a2c50';
    ctx.fillRect(-400, 790, W + 800, 400);
    // passengers: muted silhouettes on phones, the worker in colour at the centre
    const seats = [180, 520, 960, 1400, 1740];
    seats.forEach((sx, i) => {
      const me = i === 2;
      const bob = Math.sin(t * 6.3 + i) * 1.5;
      const arms = [[0.95 + Math.sin(t * 3 + i) * 0.03, 1.75], [0.85, 1.85]];
      const sil = me ? undefined : ['#2f2747', '#3a2a4e', '#2a2a4a', '#3b2d52'][i % 4];
      const dir = i < 2 ? 1 : i > 2 ? -1 : 1;
      worker(ctx, sx, 715 + bob, 1.9, poseOf('sit', t, { lean: 0.12, arms }), { hip: true, sil, dir });
      // phone + its glow under the face
      const px = sx + dir * 78, py = 715 + bob - 150;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      glow(ctx, px, py - 10, me ? 150 : 90, '#cfe4ff', me ? 0.45 : 0.25);
      ctx.restore();
      ctx.fillStyle = '#e9f2ff';
      ctx.beginPath();
      ctx.roundRect(px - 9, py - 30, 18, 34, 4);
      ctx.fill();
    });
  });
  // light from the windows sliding over the interior as poles pass
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const lo = (t * 700) % 1300;
  for (let x = -lo; x < W + 1300; x += 1300) {
    const g = ctx.createLinearGradient(x, 0, x + 500, 0);
    g.addColorStop(0, 'rgba(255,190,140,0)');
    g.addColorStop(0.5, 'rgba(255,190,140,0.10)');
    g.addColorStop(1, 'rgba(255,190,140,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 500, H);
  }
  ctx.restore();
  tint(ctx, C.night, 0.45);
  paperGrain(ctx, t);
}

function trainPhone(ctx, t, d, p, c, sway) {
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#2b2550');
  bg.addColorStop(1, '#7a3f62');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  // the carriage out of focus: soft discs of window light drifting past
  layer(ctx, c, 0.5, () => {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 22; i++) {
      const x = ((hash(i) * 2600 - t * (300 + hash(i + 5) * 500)) % 2600 + 2600) % 2600 - 300;
      const y = 150 + hash(i + 9) * 800;
      glow(ctx, x, y, 80 + hash(i + 2) * 120, i % 3 ? '#ffb489' : '#ffd9a0', 0.25);
    }
    ctx.restore();
  });
  layer(ctx, c, 1, () => {
    ctx.translate(0, sway * 1.5);
    const px = 1010, py = 520, pw = 400, ph = 790;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-0.08 + Math.sin(t * 1.1) * 0.01);
    // glow of the screen
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, 0, 0, 650, '#cfe0ff', 0.22);
    ctx.restore();
    hand(ctx, -pw / 2 + 10, 150, 1.1, 0.25, 1);
    ctx.fillStyle = '#16131f';
    ctx.beginPath();
    ctx.roundRect(-pw / 2 - 16, -ph / 2 - 16, pw + 32, ph + 32, 56);
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(-pw / 2, -ph / 2, pw, ph, 42);
    ctx.clip();
    ctx.fillStyle = '#f4efe8';
    ctx.fillRect(-pw / 2, -ph / 2, pw, ph);
    // feed: cards flicked up in bursts, never read
    const flick = (tt) => { let y = 0; for (let k = 0; k < 12; k++) y += 900 * ease.out(seg(tt, k * 0.55, k * 0.55 + 0.45)); return y + tt * 60; };
    const off = flick(t);
    const blur = Math.min(1, (flick(t + 0.03) - off) / 30);
    const cardH = 300;
    for (let k = Math.floor(off / cardH) - 1; k < Math.floor(off / cardH) + 4; k++) {
      const y = -ph / 2 + 30 + k * cardH - off;
      const hk = hash(k * 13 + 1);
      ctx.globalAlpha = 1 - blur * 0.5;
      ctx.fillStyle = ['#f6b38a', '#9ec3d0', '#c79ac0', '#86b19c', '#ffd393'][Math.abs(k) % 5];
      ctx.beginPath();
      ctx.roundRect(-pw / 2 + 24, y, pw - 48, 170, 18);
      ctx.fill();
      ctx.fillStyle = 'rgba(40,30,60,0.5)';
      ctx.fillRect(-pw / 2 + 24, y + 190, (pw - 48) * (0.5 + hk * 0.45), 16);
      ctx.fillRect(-pw / 2 + 24, y + 220, (pw - 48) * (0.3 + hk * 0.3), 16);
      ctx.beginPath();
      ctx.arc(-pw / 2 + 50, y + 30, 14, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#f4efe8';
    ctx.fillRect(-pw / 2, -ph / 2, pw, 70);
    ctx.fillStyle = '#1c1830';
    ctx.font = F(700, 26);
    ctx.textAlign = 'left';
    ctx.fillText('07:42', -pw / 2 + 40, -ph / 2 + 48);
    ctx.restore();
    // the thumb flicking
    const th = (t % 0.55) / 0.55;
    const ty = 220 - Math.sin(Math.min(1, th / 0.8) * Math.PI) * 180;
    ctx.fillStyle = FIG.skin;
    ctx.save();
    ctx.translate(pw / 2 - 40, ty);
    ctx.rotate(-0.5);
    ctx.beginPath();
    ctx.roundRect(-34, -70, 68, 230, 34);
    ctx.fill();
    ctx.restore();
    hand(ctx, pw / 2 + 30, 260, 1.15, -0.35, -1);
    ctx.restore();
  });
  tint(ctx, C.night, 0.5);
  paperGrain(ctx, t);
}

// ===============================================================================================================
// sisSame: three identical panels (MON / TUE / WED) showing the same moment; beats [{at, item}] switch every panel
// to the next item: station, coffee, elevator, desk.
// ===============================================================================================================

const SAME_ITEMS = ['station', 'coffee', 'elevator', 'desk'];
const PANEL = { w: 520, h: 680, gap: 44, y: 150 };

function sameItem(ctx, item, t, w, h) {
  if (item === 'station') {
    ctx.fillStyle = '#2e6e74';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let y = 0; y < h; y += 40) for (let x = (y / 40) % 2 ? 0 : 30; x < w; x += 60) ctx.fillRect(x, y, 56, 36);
    ctx.fillStyle = '#ffd393';
    ctx.beginPath();
    ctx.roundRect(60, 70, w - 120, 70, 10);
    ctx.fill();
    ctx.fillStyle = '#1c1830';
    ctx.font = F(800, 34);
    ctx.textAlign = 'center';
    ctx.fillText('PLATFORM 2  →', w / 2, 118);
    ctx.fillStyle = '#3a2c50';
    ctx.fillRect(0, 520, w, h);
    for (const gx of [150, 360]) { // ticket gates
      ctx.fillStyle = '#d9dde6';
      ctx.beginPath();
      ctx.roundRect(gx - 40, 380, 80, 150, 10);
      ctx.fill();
      ctx.fillStyle = ACC;
      ctx.fillRect(gx - 20, 395, 40, 8);
    }
    const open = ease.inOut(seg(t % 1.6, 0.5, 0.8)) * (1 - seg(t % 1.6, 1.2, 1.5));
    ctx.fillStyle = '#c4607a';
    ctx.fillRect(190, 440, 60 * (1 - open), 22);
    ctx.fillRect(320 - 60 * (1 - open), 440, 60 * (1 - open), 22);
    worker(ctx, 60 + ((t * 120) % 520), 560, 1.55, poseOf('walk', t * 7));
  } else if (item === 'coffee') {
    ctx.fillStyle = '#f2c79a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#3a2c50';
    ctx.beginPath();
    ctx.roundRect(70, 70, w - 140, 200, 14);
    ctx.fill();
    ctx.fillStyle = C.cream;
    ctx.font = F(700, 28);
    ctx.textAlign = 'left';
    ['FLAT WHITE', 'AMERICANO', 'LATTE'].forEach((s, i) => ctx.fillText(s, 100, 125 + i * 50));
    ctx.fillStyle = '#7b4152';
    ctx.fillRect(0, 470, w, h);
    ctx.fillStyle = '#955063';
    ctx.fillRect(0, 470, w, 18);
    const cx = w / 2;
    ctx.fillStyle = C.cream;
    ctx.beginPath();
    ctx.moveTo(cx - 70, 300);
    ctx.lineTo(cx + 70, 300);
    ctx.lineTo(cx + 55, 480);
    ctx.lineTo(cx - 55, 480);
    ctx.fill();
    ctx.fillStyle = C.coral;
    ctx.fillRect(cx - 66, 360, 132, 60);
    ctx.fillStyle = '#e9dccb';
    ctx.beginPath();
    ctx.roundRect(cx - 80, 282, 160, 26, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    for (let i = -1; i <= 1; i++) {
      const ph = (t * 0.9 + i * 0.33 + 1) % 1;
      ctx.globalAlpha = Math.sin(ph * Math.PI);
      ctx.beginPath();
      ctx.moveTo(cx + i * 30, 270 - ph * 40);
      ctx.bezierCurveTo(cx + i * 30 + 20, 240 - ph * 40, cx + i * 30 - 20, 210 - ph * 40, cx + i * 30, 180 - ph * 40);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // the hand reaching in for it, every morning
    const reach = ease.inOut(env(t % 1.6, 0.2, 1.5, 0.5, 0.4));
    ctx.strokeStyle = FIG.shirt;
    ctx.lineWidth = 46;
    ctx.beginPath();
    ctx.moveTo(w + 40, 330);
    ctx.lineTo(lerp(w + 40, cx + 90, reach), 380);
    ctx.stroke();
    ctx.fillStyle = FIG.skin;
    ctx.beginPath();
    ctx.arc(lerp(w + 70, cx + 70, reach), 380, 30, 0, TAU);
    ctx.fill();
  } else if (item === 'elevator') {
    ctx.fillStyle = '#a3788f';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#2a1f3e';
    ctx.beginPath();
    ctx.roundRect(w / 2 - 70, 50, 140, 60, 10);
    ctx.fill();
    ctx.fillStyle = ACC;
    ctx.font = F(800, 40);
    ctx.textAlign = 'center';
    ctx.fillText(String(1 + (Math.floor(t * 5) % 12)), w / 2, 96);
    ctx.fillStyle = '#3a2c50';
    ctx.fillRect(70, 150, w - 140, 470);
    ctx.fillStyle = '#efe0cc';
    ctx.fillRect(80, 160, w - 160, 460);
    figureFront(ctx, w / 2, 600, 2.1, { ph: 0 });
    const shut = ease.inOut(seg(t, 0.75, 1.5));
    const dw = (w - 140) / 2;
    for (const side of [-1, 1]) {
      const x = side < 0 ? 70 - dw + shut * dw : w / 2 + dw - shut * dw;
      ctx.fillStyle = '#c9ced9';
      ctx.fillRect(x, 150, dw, 470);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(x + (side < 0 ? dw - 10 : 4), 150, 6, 470);
    }
    ctx.fillStyle = '#5c3346';
    ctx.fillRect(0, 620, w, h);
  } else {
    ctx.fillStyle = '#d9a585';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f6dcc0';
    ctx.fillRect(60, 60, 220, 260);
    ctx.fillStyle = '#9ec3d0';
    ctx.fillRect(72, 72, 196, 236);
    ctx.fillStyle = '#7b4152';
    ctx.fillRect(0, 470, w, 22);
    ctx.fillRect(w - 120, 490, 16, 200);
    ctx.fillStyle = '#2b3550';
    ctx.beginPath();
    ctx.roundRect(300, 300, 170, 120, 8);
    ctx.fill();
    ctx.fillRect(375, 420, 20, 50);
    ctx.fillStyle = rgba('#cfe4ff', 0.7 + 0.15 * Math.sin(t * 7));
    ctx.fillRect(310, 310, 150, 100);
    ctx.fillStyle = '#3a2c50';
    ctx.beginPath();
    ctx.roundRect(110, 470, 120, 20, 6);
    ctx.fill();
    ctx.fillRect(160, 490, 20, 160);
    worker(ctx, 175, 470, 1.6, poseOf('sit', t, { arms: [[1.25 + 0.08 * Math.sin(t * 16), 0.45], [1.15 + 0.08 * Math.sin(t * 16 + 2), 0.55]] }), { hip: true });
  }
}

function sisSame(ctx, t, d, p) {
  const beats = memo(p, 'beats', () => beatList('sisSame', 'beats', p.beats, (b, where) => oneOf(where, 'item', b.item, SAME_ITEMS), { min: 1, max: 8 }));
  const labels = p.labels ?? ['MON', 'TUE', 'WED'];
  if (!Array.isArray(labels) || labels.length !== 3) throw new Error('sisSame: labels must be 3 strings');
  const c = cam(t, d, p, { dz: 0.04 });
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#2a2a5c');
  bg.addColorStop(1, '#5c3a6e');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  layer(ctx, c, 0.4, () => motes(ctx, t, 40, [-200, -200, W + 400, H + 400], C.gold, 0.3, 71));
  const x0 = W / 2 - (PANEL.w * 3 + PANEL.gap * 2) / 2;
  layer(ctx, c, 1, () => {
    for (let i = 0; i < 3; i++) {
      const px = x0 + i * (PANEL.w + PANEL.gap), py = PANEL.y + Math.sin(t * 0.9 + i * 0.7) * 6;
      const lag = i * 0.07;
      let k = 0;
      beats.forEach((b, j) => { if (t - lag >= b.at - 0.2) k = j; });
      const sl = ease.inOut(seg(t - lag, beats[k].at - 0.2, beats[k].at + 0.15));
      ctx.fillStyle = 'rgba(15,8,30,0.35)';
      ctx.beginPath();
      ctx.roundRect(px + 14, py + 20, PANEL.w, PANEL.h, 26);
      ctx.fill();
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(px, py, PANEL.w, PANEL.h, 26);
      ctx.clip();
      const draw = (item, dy, tt) => {
        ctx.save();
        ctx.translate(px, py + dy);
        sameItem(ctx, item, tt, PANEL.w, PANEL.h);
        ctx.restore();
      };
      if (k > 0 && sl < 1) draw(beats[k - 1].item, -sl * PANEL.h, t - beats[k - 1].at);
      draw(beats[k].item, (k > 0 ? 1 - sl : 0) * PANEL.h, t - beats[k].at + 0.4);
      ctx.restore();
      ctx.font = F(800, 34);
      ctx.textAlign = 'center';
      ctx.fillStyle = rgba(C.cream, 0.85);
      ctx.fillText(labels[i], px + PANEL.w / 2, py + PANEL.h + 62);
    }
  });
  tint(ctx, C.night, 0.35);
  paperGrain(ctx, t);
}

// ===============================================================================================================
// sisDesk: lunch at the desk. view "side": the worker eating with one hand, typing with the other, mail icons
// popping out of the screen; view "screen": over his shoulder, the inbox filling (items [{from, subject}]).
// ===============================================================================================================

function sisDesk(ctx, t, d, p) {
  const view = oneOf('sisDesk', 'view', p.view ?? 'side', ['side', 'screen']);
  const c = cam(t, d, p, { dz: 0.05 });
  ctx.fillStyle = '#f2c79a';
  ctx.fillRect(0, 0, W, H);
  if (view === 'screen') return deskScreen(ctx, t, d, p, c);
  // window with the midday city, clouds drifting
  layer(ctx, c, 0.5, () => {
    ctx.fillStyle = '#e9b98f';
    ctx.fillRect(-500, -400, W + 1000, H + 800);
    ctx.save();
    ctx.beginPath();
    ctx.rect(240, 120, 1440, 520);
    ctx.clip();
    sky(ctx, 'day', 120, 640);
    for (let i = 0; i < 5; i++) {
      const x = ((hash(i) * 2000 + t * 30) % 2000) - 100;
      ctx.fillStyle = 'rgba(255,248,240,0.7)';
      ctx.beginPath();
      ctx.ellipse(x, 200 + hash(i + 3) * 120, 120, 30, 0, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = '#9a8aa8';
    for (let i = 0; i < 16; i++) ctx.fillRect(220 + i * 95, 640 - 120 - hash(i + 7) * 260, 80, 400);
    ctx.restore();
    ctx.fillStyle = '#f6dcc0';
    for (const x of [240, 720, 1200, 1680]) ctx.fillRect(x - 10, 110, 20, 540);
    ctx.fillRect(230, 110, 1460, 20);
    ctx.fillRect(230, 630, 1460, 24);
  });
  layer(ctx, c, 1, () => {
    // desk
    ctx.fillStyle = '#7b4152';
    ctx.fillRect(-300, 720, W + 600, 34);
    ctx.fillStyle = '#5c3346';
    ctx.fillRect(-300, 754, W + 600, 400);
    // monitor facing the worker (he sits left, faces right)
    ctx.fillStyle = '#2b3550';
    ctx.beginPath();
    ctx.roundRect(1080, 380, 60, 300, 10);
    ctx.fill();
    ctx.fillRect(1100, 680, 30, 40);
    ctx.fillRect(1050, 712, 120, 10);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, 1060, 520, 300, '#cfe4ff', 0.18 + 0.04 * Math.sin(t * 5));
    ctx.restore();
    // bowl and keyboard
    ctx.fillStyle = C.cream;
    ctx.beginPath();
    ctx.arc(860, 690, 70, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = C.coral;
    ctx.fillRect(790, 690, 140, 10);
    ctx.fillStyle = '#3a2c50';
    ctx.beginPath();
    ctx.roundRect(940, 704, 150, 16, 6);
    ctx.fill();
    // chair + the worker: fork to mouth (near arm), typing (far arm)
    ctx.fillStyle = '#3a2c50';
    ctx.beginPath();
    ctx.roundRect(560, 560, 40, 200, 12);
    ctx.fill();
    ctx.fillRect(600, 740, 160, 20);
    ctx.fillRect(670, 760, 20, 180);
    const eat = (Math.sin(t * 2.6) + 1) / 2;
    const arms = [[lerp(1.0, 0.2, eat), lerp(0.7, 2.6, eat)], [1.3 + 0.08 * Math.sin(t * 15), 0.4]];
    worker(ctx, 680, 740, 2.0, poseOf('sit', t, { lean: 0.15, arms }), { hip: true });
    // mail popping out of the screen and floating up
    for (let k = 0; k < 8; k++) {
      const ph = ((t * 0.7 + k / 8) % 1);
      const x = 1100 + Math.sin(k * 2.3 + ph * 3) * 80 + ph * 160, y = 420 - ph * 340;
      ctx.globalAlpha = Math.sin(ph * Math.PI);
      ctx.fillStyle = C.cream;
      ctx.beginPath();
      ctx.roundRect(x - 34, y - 22, 68, 46, 6);
      ctx.fill();
      ctx.strokeStyle = '#c4607a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x - 30, y - 18);
      ctx.lineTo(x, y + 4);
      ctx.lineTo(x + 30, y - 18);
      ctx.stroke();
      ctx.fillStyle = ACC;
      ctx.beginPath();
      ctx.arc(x + 32, y - 22, 9, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  });
  motes(ctx, t, 30, [0, 0, W, H], C.gold, 0.25, 81);
  tint(ctx, '#5c3346', 0.35);
  paperGrain(ctx, t);
}

function deskScreen(ctx, t, d, p, c) {
  const items = memo(p, 'items', () => {
    if (!Array.isArray(p.items) || !p.items.length) throw new Error('sisDesk: items [{from, subject}] is required for view "screen"');
    p.items.forEach((it, i) => { if (!it?.from || !it?.subject) throw new Error(`sisDesk: items[${i}] needs from and subject`); });
    return p.items;
  });
  layer(ctx, c, 0.6, () => {
    ctx.fillStyle = '#e9b98f';
    ctx.fillRect(-500, -400, W + 1000, H + 800);
    ctx.fillStyle = '#f6dcc0';
    ctx.fillRect(1500, 80, 500, 500);
  });
  layer(ctx, c, 1, () => {
    ctx.fillStyle = '#7b4152';
    ctx.fillRect(-300, 900, W + 600, 400);
    // monitor
    const mx = 330, my = 90, mw = 1260, mh = 760;
    ctx.fillStyle = '#2b3550';
    ctx.beginPath();
    ctx.roundRect(mx - 24, my - 24, mw + 48, mh + 48, 26);
    ctx.fill();
    ctx.fillRect(mx + mw / 2 - 40, my + mh + 20, 80, 70);
    ctx.fillStyle = '#f7efe4';
    ctx.fillRect(mx, my, mw, mh);
    ctx.save();
    ctx.beginPath();
    ctx.rect(mx, my, mw, mh);
    ctx.clip();
    ctx.fillStyle = '#3a2c50';
    ctx.fillRect(mx, my, mw, 90);
    ctx.font = F(800, 40);
    ctx.fillStyle = C.cream;
    ctx.textAlign = 'left';
    ctx.fillText('Inbox', mx + 40, my + 60);
    // arrivals speed up (like essay_shots inbox); fixed for the shot
    const arr = memo(p, `arr:${d}`, () => {
      const a = [];
      for (let k = 0, tk = 0.1; tk < d + 1; k++) { a.push(tk); tk += Math.max(0.14, 0.42 * 0.84 ** k); }
      return a;
    });
    const n = arr.filter((a) => a <= t).length;
    ctx.font = F(700, 30);
    ctx.fillStyle = C.gold;
    ctx.textAlign = 'right';
    ctx.fillText(`${n + 23} unread`, mx + mw - 40, my + 58);
    const rh = 112;
    for (let k = n - 1; k >= 0 && k >= n - 7; k--) {
      let slot = 0;
      for (let m = k + 1; m < n; m++) slot += ease.out(seg(t, arr[m], arr[m] + 0.22));
      const y = my + 90 + slot * rh;
      const ina = ease.out(seg(t, arr[k], arr[k] + 0.25));
      const it = items[k % items.length];
      ctx.save();
      ctx.globalAlpha = ina;
      ctx.translate((1 - ina) * -50, 0);
      ctx.fillStyle = k === n - 1 ? '#ffe9d6' : '#f7efe4';
      ctx.fillRect(mx, y, mw, rh);
      ctx.fillStyle = ACC;
      ctx.beginPath();
      ctx.arc(mx + 50, y + 44, 9, 0, TAU);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.font = F(700, 32);
      ctx.fillStyle = '#1c1830';
      ctx.fillText(it.from, mx + 84, y + 54);
      ctx.font = F(400, 28);
      ctx.fillStyle = '#6a5a74';
      ctx.fillText(it.subject, mx + 84, y + 92);
      ctx.fillStyle = 'rgba(60,40,80,0.12)';
      ctx.fillRect(mx + 40, y + rh - 2, mw - 80, 2);
      ctx.restore();
    }
    ctx.restore();
    // noodles + chopsticks, steam
    ctx.fillStyle = C.cream;
    ctx.beginPath();
    ctx.arc(1560, 930, 130, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = C.coral;
    ctx.fillRect(1430, 930, 260, 16);
    ctx.strokeStyle = '#7b4152';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(1500, 940);
    ctx.lineTo(1660, 760);
    ctx.moveTo(1530, 945);
    ctx.lineTo(1690, 780);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    for (let i = -1; i <= 1; i++) {
      const ph = (t * 0.8 + i * 0.33 + 1) % 1;
      ctx.globalAlpha = Math.sin(ph * Math.PI);
      ctx.beginPath();
      ctx.moveTo(1560 + i * 50, 900 - ph * 60);
      ctx.bezierCurveTo(1580 + i * 50, 860 - ph * 60, 1540 + i * 50, 830 - ph * 60, 1560 + i * 50, 790 - ph * 60);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
  // his head and shoulder in the foreground (back view), lit by the screen
  layer(ctx, c, 1.5, () => {
    figureFront(ctx, 300, 1500, 4.2, { back: true });
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, 320, 700, 300, '#cfe4ff', 0.12);
    ctx.restore();
  });
  tint(ctx, '#5c3346', 0.4);
  paperGrain(ctx, t);
}

// ===============================================================================================================
// sisClock: counting the hours. view "wall": the office wall clock over the worker, sunlight racing across the wall;
// view "face": the clock face up close, hands spinning, the day window flipping MON..FRI to land on the last at landAt.
// ===============================================================================================================

function clockFace(ctx, x, y, r, hours, days, di, land) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(20,10,30,0.3)';
  ctx.beginPath();
  ctx.arc(10, 16, r * 1.08, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#3a2c50';
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.08, 0, TAU);
  ctx.fill();
  ctx.fillStyle = C.cream;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#3a2c50';
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * TAU, big = i % 5 === 0;
    ctx.lineWidth = big ? r * 0.035 : r * 0.012;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * (big ? 0.8 : 0.87), Math.sin(a) * r * (big ? 0.8 : 0.87));
    ctx.lineTo(Math.cos(a) * r * 0.93, Math.sin(a) * r * 0.93);
    ctx.stroke();
  }
  // day window
  if (days) {
    const wx = r * 0.28, wy = -r * 0.11, ww = r * 0.42, wh = r * 0.22;
    ctx.fillStyle = land > 0 ? mix('#ffffff', ACC, land) : '#ffffff';
    ctx.strokeStyle = '#3a2c50';
    ctx.lineWidth = r * 0.015;
    ctx.beginPath();
    ctx.roundRect(wx, wy, ww, wh, r * 0.03);
    ctx.fill();
    ctx.stroke();
    ctx.save();
    ctx.beginPath();
    ctx.rect(wx, wy, ww, wh);
    ctx.clip();
    ctx.font = F(800, Math.round(r * 0.15));
    ctx.textAlign = 'center';
    const i0 = Math.floor(di), f = ease.inOut(di - i0);
    for (const [k, dy] of [[i0, -f], [i0 + 1, 1 - f]]) {
      if (k < 0 || k >= days.length) continue;
      ctx.fillStyle = land > 0.5 && k === days.length - 1 ? '#ffffff' : '#1c1830';
      ctx.fillText(days[k], wx + ww / 2, wy + wh * 0.74 + dy * wh);
    }
    ctx.restore();
  }
  const hand = (ang, len, w, col) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-Math.sin(ang) * len * 0.15, Math.cos(ang) * len * 0.15);
    ctx.lineTo(Math.sin(ang) * len, -Math.cos(ang) * len);
    ctx.stroke();
  };
  hand((hours / 12) * TAU, r * 0.5, r * 0.06, '#1c1830');
  hand((hours % 1) * TAU, r * 0.76, r * 0.035, '#1c1830');
  ctx.fillStyle = ACC;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.05, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function sisClock(ctx, t, d, p) {
  const view = oneOf('sisClock', 'view', p.view ?? 'face', ['wall', 'face']);
  const days = p.days ?? ['MON', 'TUE', 'WED', 'THU', 'FRI'];
  if (!Array.isArray(days) || days.length < 2) throw new Error('sisClock: days must be an array of 2+ labels');
  const landAt = optNum('sisClock', 'landAt', p.landAt ?? d - 0.6, 0, 600);
  const startAt = optNum('sisClock', 'startAt', p.startAt ?? 0, 0, 600);
  // the day index runs from startDay to the last over [startAt, landAt], then holds
  const startDay = optNum('sisClock', 'startDay', p.startDay ?? 0, 0, days.length - 1);
  const u = ease.inOut(seg(t, startAt, landAt));
  const di = lerp(startDay, days.length - 1, u);
  const hours = 13 + di * 24 * 0.25 + (t - landAt > 0 ? (t - landAt) / 60 : 0) + t * 0.05; // spins fast while counting
  const land = ease.out(seg(t, landAt, landAt + 0.3)) * (1 - 0.3 * seg(t, landAt + 0.8, landAt + 2));
  const c = cam(t, d, p, { dz: 0.06 });
  ctx.fillStyle = '#f2c79a';
  ctx.fillRect(0, 0, W, H);
  layer(ctx, c, 1, () => {
    const wg = ctx.createLinearGradient(0, 0, 0, H);
    wg.addColorStop(0, '#e9a985');
    wg.addColorStop(1, '#c97c74');
    ctx.fillStyle = wg;
    ctx.fillRect(-500, -400, W + 1000, H + 800);
    // the sun patch racing over the wall (time-lapse afternoon)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const sx = lerp(-400, 1900, (t * 0.35 + u * 0.6) % 1.2);
    ctx.fillStyle = 'rgba(255,220,170,0.16)';
    ctx.beginPath();
    ctx.moveTo(sx, 100);
    ctx.lineTo(sx + 420, 100);
    ctx.lineTo(sx + 220, 900);
    ctx.lineTo(sx - 200, 900);
    ctx.fill();
    ctx.restore();
    if (view === 'wall') {
      clockFace(ctx, 960, 330, 190, hours, null, 0, 0);
      ctx.fillStyle = '#7b4152';
      ctx.fillRect(-300, 850, W + 600, 30);
      ctx.fillStyle = '#5c3346';
      ctx.fillRect(-300, 880, W + 600, 400);
      ctx.fillStyle = '#2b3550';
      ctx.beginPath();
      ctx.roundRect(1060, 620, 240, 170, 10);
      ctx.fill();
      ctx.fillRect(1165, 790, 30, 60);
      // the worker looking up at the clock between keystrokes
      const look = env(t, 0.3, d, 0.5, 0.2);
      const arms = [[1.25 + 0.08 * Math.sin(t * 15) * (1 - look), 0.45], [1.15, 0.55]];
      ctx.fillStyle = '#3a2c50';
      ctx.fillRect(770, 880, 160, 18);
      ctx.fillRect(840, 898, 20, 180);
      worker(ctx, 850, 870, 2.0, poseOf('sit', t, { lean: lerp(0.1, -0.25, look), arms }), { hip: true });
    } else {
      clockFace(ctx, 960, 540, 420, hours, days, di, land);
      if (land > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        glow(ctx, 960 + 420 * 0.49, 540, 300 * land, ACC, 0.35 * land);
        ctx.restore();
      }
    }
  });
  motes(ctx, t, 30, [0, 0, W, H], C.gold, 0.3, 91);
  tint(ctx, '#5c3346', 0.4);
  paperGrain(ctx, t);
}

// ===============================================================================================================
// sisFreeze: the office keeps rushing (time-lapse sky, coworkers streaking past) while the worker stands still;
// questionAt: a small question mark appears over him. wx: his position (keep clear of kinetic words).
// ===============================================================================================================

function sisFreeze(ctx, t, d, p) {
  const questionAt = optNum('sisFreeze', 'questionAt', p.questionAt, -600, 600); // < 0: already there at the cut
  const wx = optNum('sisFreeze', 'wx', p.wx ?? 1300, 0, W);
  const T0 = optNum('sisFreeze', 'clock', p.clock ?? 0, 0, 600); // offset into the time-lapse (continuity across cuts)
  const tt = t + T0;
  const c = cam(t, d, p, { dz: 0.05 });
  ctx.fillStyle = C.night;
  ctx.fillRect(0, 0, W, H);
  // the day racing in the windows: afternoon -> dusk
  layer(ctx, c, 0.4, () => {
    const u = clamp(tt / 9);
    const g = ctx.createLinearGradient(0, -200, 0, 800);
    g.addColorStop(0, mix('#7fb2c9', '#1d1a40', u));
    g.addColorStop(0.6, mix('#f2d3a6', '#a84a6c', u));
    g.addColorStop(1, mix('#f9c48e', '#f39466', u));
    ctx.fillStyle = g;
    ctx.fillRect(-800, -400, W + 1600, 1400);
    sun(ctx, lerp(500, 1500, u), lerp(260, 720, u), 70);
    for (let i = 0; i < 9; i++) {
      const x = ((hash(i) * 3000 + tt * 420) % 3000) - 600;
      ctx.fillStyle = `rgba(255,245,235,${0.5 - 0.3 * u})`;
      ctx.beginPath();
      ctx.ellipse(x, 120 + hash(i + 3) * 300, 200, 36, 0, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = mix('#8d7aa0', '#2a2046', u);
    for (let i = 0; i < 24; i++) ctx.fillRect(-600 + i * 130, 760 - 100 - hash(i + 11) * 380, 110, 600);
    ctx.fillStyle = mix('#ffd99a', '#ffd99a', u);
    for (let i = 0; i < 150; i++) {
      if (hash(i * 7 + Math.floor(tt * 2)) > 0.25 + 0.4 * u) continue;
      ctx.fillRect(-580 + (i % 24) * 130 + (Math.floor(i / 24) % 3) * 34, 700 - Math.floor(i / 24) * 50 - hash(i + 3) * 40, 18, 22);
    }
  });
  layer(ctx, c, 1, () => {
    // window mullions and the floor
    ctx.fillStyle = '#2a2046';
    for (let x = -400; x < W + 400; x += 380) ctx.fillRect(x, -300, 26, 1100);
    ctx.fillRect(-400, 60, W + 800, 22);
    const fg = ctx.createLinearGradient(0, 780, 0, H + 200);
    fg.addColorStop(0, '#4a3558');
    fg.addColorStop(1, '#1d1732');
    ctx.fillStyle = fg;
    ctx.fillRect(-400, 780, W + 800, 600);
    // desks
    for (const x of [-200, 300, 1700, 2100]) {
      ctx.fillStyle = '#7b4152';
      ctx.fillRect(x, 760, 340, 20);
      ctx.fillStyle = '#5c3346';
      ctx.fillRect(x + 20, 780, 16, 140);
      ctx.fillRect(x + 304, 780, 16, 140);
      ctx.fillStyle = '#2b3550';
      ctx.fillRect(x + 140, 640, 120, 90);
      ctx.fillRect(x + 190, 730, 20, 30);
    }
    // coworkers streaking past in both directions, ghosted like a long exposure
    for (let i = 0; i < 9; i++) {
      const dir = i % 2 ? -1 : 1, sp = 900 + hash(i) * 700;
      const span = W + 1400;
      const x0 = ((hash(i + 3) * span + tt * sp) % span) - 700;
      const x = dir > 0 ? x0 : W - x0;
      const y = 930 + (i % 3) * 22;
      for (let g = 4; g >= 0; g--) {
        ctx.globalAlpha = g ? 0.12 : 0.85;
        worker(ctx, x - dir * g * 40, y, 1.8, poseOf('walk', tt * 11 + i, { stride: 0.55 }), { dir, sil: ['#3f3a66', '#5a3f62', '#4b3a68'][i % 3] });
      }
    }
    ctx.globalAlpha = 1;
    // the still one
    worker(ctx, wx, 960, 2.15, poseOf('stand', t * 0.8, { lean: 0 }));
    if (questionAt !== undefined && t > questionAt) {
      const q = ease.outBack(seg(t, questionAt, questionAt + 0.6));
      ctx.save();
      ctx.translate(wx + 20, 480 + Math.sin(t * 2) * 8);
      ctx.scale(q * (1 + 0.04 * (t - questionAt)), q * (1 + 0.04 * (t - questionAt)));
      ctx.font = F(800, 120);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(20,10,30,0.3)';
      ctx.fillText('?', 6, 8);
      ctx.fillStyle = C.cream;
      ctx.fillText('?', 0, 0);
      ctx.restore();
    }
  });
  tint(ctx, C.night, 0.45);
  paperGrain(ctx, t);
}

// ===============================================================================================================
// sisCrowd: a crowd crossing. view "top": a zebra crossing from above at dusk; view "side": a pavement side-on with
// three depths of passers-by. The worker walks with them and stops at stopAt; everyone else carries on.
// ===============================================================================================================

const SHIRTS = ['#c4607a', '#5f8a8c', '#8d7aa0', '#d9a585', '#46557a', '#a0697a', '#86b19c', '#7c86a5'];
const HAIRS = ['#2a2034', '#4a2e2a', '#1c1830', '#6a4a3a', '#3a2c50'];

function crowdTop(ctx, t, d, p, c, stopAt) {
  const ground = ctx.createLinearGradient(0, 0, W, H);
  ground.addColorStop(0, '#5a4470');
  ground.addColorStop(1, '#3a2c50');
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, W, H);
  layer(ctx, c, 1, () => {
    ctx.fillStyle = '#7a5a7e'; // pavements
    ctx.fillRect(-600, -400, 1080, H + 800);
    ctx.fillRect(1440, -400, 1080, H + 800);
    ctx.fillStyle = 'rgba(30,20,50,0.18)';
    for (let y = -400; y < H + 400; y += 90) {
      ctx.fillRect(-600, y, 1080, 3);
      ctx.fillRect(1440, y, 1080, 3);
    }
    ctx.fillStyle = '#9a7896';
    ctx.fillRect(470, -400, 14, H + 800);
    ctx.fillRect(1436, -400, 14, H + 800);
    ctx.fillStyle = 'rgba(255,241,220,0.75)';
    for (let x = 520; x < 1420; x += 84) ctx.fillRect(x, 330, 46, 420);
    ctx.fillStyle = 'rgba(255,241,220,0.5)';
    for (let y = -400; y < 300; y += 160) ctx.fillRect(950, y, 16, 90);
    for (let y = 800; y < H + 400; y += 160) ctx.fillRect(950, y, 16, 90);
    // the crowd: lanes either way, wrapping round
    const span = W + 900;
    for (let i = 0; i < 34; i++) {
      const dir = i % 2 ? -1 : 1;
      let y = 350 + hash(i * 3 + 1) * 380;
      if (Math.abs(y - 540) < 60) y += y < 540 ? -64 : 64; // keep his lane clear
      const sp = 85 + hash(i * 5) * 50;
      const x0 = ((hash(i * 7) * span + t * sp) % span) - 450;
      const x = dir > 0 ? x0 : W - x0;
      personTop(ctx, x, y + Math.sin(t * 5 + i) * 1.5, 2.5, dir > 0 ? 0 : Math.PI, t * 8 + i, SHIRTS[i % SHIRTS.length], HAIRS[i % HAIRS.length]);
    }
    // him: walking across, then stopped dead in the middle
    const sp = 100;
    const mx = 960 - sp * Math.max(0, stopAt - t);
    const moving = t < stopAt ? 1 : 1 - seg(t, stopAt, stopAt + 0.3);
    if (t > stopAt) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      glow(ctx, mx, 540, 300, '#ffd393', 0.35 * seg(t, stopAt, stopAt + 1));
      ctx.restore();
    }
    personTop(ctx, mx, 540, 2.7, 0, t * 8 * moving, FIG.shirt, FIG.hair, moving);
  });
  // low sun from the left: a warm wash
  const lg = ctx.createLinearGradient(0, 0, W, 0);
  lg.addColorStop(0, 'rgba(255,170,120,0.18)');
  lg.addColorStop(1, 'rgba(255,170,120,0)');
  ctx.fillStyle = lg;
  ctx.fillRect(0, 0, W, H);
}

function crowdSide(ctx, t, d, p, c, stopAt) {
  layer(ctx, c, 0.12, () => {
    sky(ctx, 'dusk', -300, STREET_Y - 80);
    sun(ctx, 1500, 700, 100, 0.8, '#ffd9b0', '#f08a62');
  });
  cityLayers(ctx, c, t, 'modern', { tone: 0.7, lit: 0.45 });
  const rows = [
    { k: 0.85, y: STREET_Y + 10, s: 1.15, n: 9, col: '#5a4470', sp: 70 },
    { k: 1, y: STREET_Y + 120, s: 1.7, n: 7, col: '#3a2a52', sp: 105 },
  ];
  for (const [ri, R] of rows.entries()) {
    layer(ctx, c, R.k, () => {
      if (ri === 0) street(ctx, 0.7, 0);
      const span = W + 1000;
      for (let i = 0; i < R.n; i++) {
        const dir = (i + ri) % 2 ? -1 : 1, sp = R.sp * (0.85 + hash(i + ri * 30) * 0.3);
        const x0 = ((hash(i * 11 + ri) * span + t * sp) % span) - 500;
        const x = dir > 0 ? x0 : W - x0;
        if (ri === 1 && Math.abs(x - 960) < 70) continue; // nobody walks through him
        worker(ctx, x, R.y + (i % 2) * 10, R.s, poseOf('walk', t * 6.5 * (sp / 100) + i), { dir, sil: R.col });
      }
      if (ri === 1) {
        const sp = 105, mx = 960 - sp * Math.max(0, stopAt - t);
        const u = ease.out(seg(t, stopAt, stopAt + 0.45));
        const pose = blendPose(poseOf('walk', Math.min(t, stopAt) * 6.5), poseOf('stand', t * 1.1), u);
        if (t > stopAt) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          glow(ctx, mx, R.y - 160, 300, '#ffd393', 0.16 * seg(t, stopAt, stopAt + 1));
          ctx.restore();
        }
        worker(ctx, mx, R.y + 4, 1.75, pose);
      }
    });
  }
  // near passers-by sweeping through the foreground, soft and dark
  layer(ctx, c, 1.8, () => {
    for (let i = 0; i < 3; i++) {
      const dir = i % 2 ? -1 : 1, sp = 260 + i * 60;
      const x0 = ((hash(i * 17 + 5) * (W + 1600) + t * sp) % (W + 1600)) - 800;
      const x = dir > 0 ? x0 : W - x0;
      ctx.globalAlpha = 0.9;
      worker(ctx, x, H + 150, 3.2, poseOf('walk', t * 5 + i), { dir, sil: '#150f26' });
    }
    ctx.globalAlpha = 1;
  });
}

function sisCrowd(ctx, t, d, p) {
  const view = oneOf('sisCrowd', 'view', p.view ?? 'top', ['top', 'side']);
  const stopAt = optNum('sisCrowd', 'stopAt', p.stopAt ?? d * 0.5, -600, 600); // < 0: already standing at the cut
  const c = cam(t, d, p, { dz: 0.05 });
  ctx.fillStyle = C.night;
  ctx.fillRect(0, 0, W, H);
  if (view === 'top') crowdTop(ctx, t, d, p, c, stopAt);
  else crowdSide(ctx, t, d, p, c, stopAt);
  motes(ctx, t, 24, [0, 0, W, H], C.gold, 0.25, 101);
  tint(ctx, C.night, 0.45);
  paperGrain(ctx, t);
}

// ===============================================================================================================
// The road to the horizon (one-point perspective): fields, a dashed centre line and poles streaming past, the sun
// sitting at the end of the road. Used by sisRoad ("ahead": signs on their words) and sisHorizon.
// ===============================================================================================================

const HZ = 500; // horizon y
const FOCAL = 900;
/** World (X lateral, Y height, z forward from the camera) -> screen; camH = camera height. */
const proj = (X, Y, z, camH) => [W / 2 + (X * FOCAL) / z, HZ + ((camH - Y) * FOCAL) / z];

function roadWorld(ctx, t, o) {
  const { travel, camH = 1.3, sunR = 120, sunY = HZ - 40, skyName = 'dusk', starA = 0.4 } = o;
  sky(ctx, skyName, -300, HZ + 20);
  stars(ctx, t, 80, 360, starA, 13);
  sun(ctx, W / 2, sunY, sunR, 1, '#fff0d8', '#ffb470');
  // far hills on the horizon, the sun half behind them
  ctx.fillStyle = '#5a3a66';
  ctx.fill(ridge('roadHills', { y: HZ + 6, amp: 14, seed: 77, oct: [[500, 1], [180, 0.4]] }));
  // fields
  const fg = ctx.createLinearGradient(0, HZ, 0, H);
  fg.addColorStop(0, '#6b3f6a');
  fg.addColorStop(1, '#2a1d40');
  ctx.fillStyle = fg;
  ctx.fillRect(-W, HZ + 4, W * 3, H + 600);
  // furrows converging on the vanishing point
  ctx.strokeStyle = 'rgba(255,190,150,0.08)';
  ctx.lineWidth = 2;
  for (let X = -60; X <= 60; X += 2.2) {
    if (Math.abs(X) < 2) continue;
    const [x0, y0] = proj(X, 0, 200, camH), [x1, y1] = proj(X, 0, 1.2, camH);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }
  // road surface
  const RW = 1.6;
  const [a0, ay] = proj(-RW, 0, 400, camH), [b0] = proj(RW, 0, 400, camH);
  const [a1, by1] = proj(-RW, 0, 0.6, camH), [b1] = proj(RW, 0, 0.6, camH);
  const rg = ctx.createLinearGradient(0, HZ, 0, H);
  rg.addColorStop(0, '#8a5a7c');
  rg.addColorStop(1, '#3a2a50');
  ctx.fillStyle = rg;
  ctx.beginPath();
  ctx.moveTo(a0, ay);
  ctx.lineTo(b0, ay);
  ctx.lineTo(b1, by1);
  ctx.lineTo(a1, by1);
  ctx.fill();
  // the sun's reflection running down the road
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const sg = ctx.createLinearGradient(0, HZ, 0, H);
  sg.addColorStop(0, 'rgba(255,200,140,0.35)');
  sg.addColorStop(1, 'rgba(255,200,140,0)');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 4, HZ);
  ctx.lineTo(W / 2 + 4, HZ);
  ctx.lineTo(W / 2 + 160, H);
  ctx.lineTo(W / 2 - 160, H);
  ctx.fill();
  ctx.restore();
  // centre dashes and roadside poles streaming past
  ctx.fillStyle = 'rgba(255,241,220,0.75)';
  const DASH = 3;
  for (let k = 0; k < 60; k++) {
    const z0 = k * DASH - (travel % DASH) + 0.8;
    if (z0 < 0.7) continue;
    const [l0, t0] = proj(-0.06, 0, z0 + 1.4, camH), [r0] = proj(0.06, 0, z0 + 1.4, camH);
    const [l1, t1] = proj(-0.06, 0, z0, camH), [r1] = proj(0.06, 0, z0, camH);
    ctx.beginPath();
    ctx.moveTo(l0, t0);
    ctx.lineTo(r0, t0);
    ctx.lineTo(r1, t1);
    ctx.lineTo(l1, t1);
    ctx.fill();
  }
  const POLE = 9;
  ctx.fillStyle = '#231a36';
  for (let k = 12; k >= 0; k--) {
    const z = k * POLE - (travel % POLE) + 1.2;
    if (z < 0.9) continue;
    for (const side of [-1, 1]) {
      const [x0, y0] = proj(side * 3.4, 0, z, camH), [, y1] = proj(side * 3.4, 3.2, z, camH);
      const w = Math.max(1.5, (0.09 * FOCAL) / z);
      ctx.fillRect(x0 - w / 2, y1, w, y0 - y1);
    }
  }
}

/** A road sign standing at world (X, z): board text, pop-up 0..1. Gantry boards span the road. */
function roadSign(ctx, text, X, z, camH, pop, gantry = false) {
  const bw = gantry ? 5.4 : 3.6, bh = gantry ? 1.1 : 1.1, top = gantry ? 3.6 : 2.7;
  const [cx, gy] = proj(X, 0, z, camH);
  const [, ty] = proj(X, top, z, camH);
  const sc = FOCAL / z;
  const rise = ease.outBack(pop);
  ctx.save();
  ctx.translate(cx, gy);
  ctx.scale(1, Math.max(0.001, rise));
  ctx.translate(-cx, -gy);
  ctx.fillStyle = '#231a36';
  const pw = Math.max(2, 0.12 * sc);
  if (gantry) {
    for (const side of [-1, 1]) {
      const [px] = proj(side * 2.9, 0, z, camH);
      ctx.fillRect(px - pw / 2, ty, pw, gy - ty);
    }
  } else ctx.fillRect(cx - pw / 2, ty, pw, gy - ty);
  const w = bw * sc, h = bh * sc;
  ctx.fillStyle = 'rgba(15,8,30,0.35)';
  ctx.beginPath();
  ctx.roundRect(cx - w / 2 + 0.06 * sc, ty - h * 0.15 + 0.06 * sc, w, h, 0.12 * sc);
  ctx.fill();
  ctx.fillStyle = C.cream;
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, ty - h * 0.15, w, h, 0.12 * sc);
  ctx.fill();
  ctx.strokeStyle = '#231a36';
  ctx.lineWidth = Math.max(1, 0.05 * sc);
  ctx.beginPath();
  ctx.roundRect(cx - w / 2 + 0.08 * sc, ty - h * 0.15 + 0.08 * sc, w - 0.16 * sc, h - 0.16 * sc, 0.08 * sc);
  ctx.stroke();
  // text fitted to the board
  let fs = h * 0.5;
  ctx.font = F(800, fs);
  const tw = ctx.measureText(text).width;
  if (tw > w * 0.84) { fs *= (w * 0.84) / tw; ctx.font = F(800, fs); }
  ctx.fillStyle = '#1c1830';
  ctx.textAlign = 'center';
  ctx.fillText(text, cx, ty - h * 0.15 + h / 2 + fs * 0.36);
  ctx.restore();
}

/** Small source line, bottom left, in the world's ink (for quoted words). */
function caption(ctx, text, a) {
  if (a <= 0) return;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.font = F(600, 28);
  ctx.textAlign = 'left';
  const tw = ctx.measureText(text).width;
  ctx.fillStyle = 'rgba(15,8,30,0.45)';
  ctx.beginPath();
  ctx.roundRect(96, H - 132, tw + 70, 56, 10);
  ctx.fill();
  ctx.fillStyle = ACC;
  ctx.fillRect(116, H - 118, 6, 28);
  ctx.fillStyle = C.cream;
  ctx.fillText(text, 138, H - 94);
  ctx.restore();
}

// ===============================================================================================================
// sisRoad: dodging the question. view "side": the worker walking on, eyes on his phone, past a big "?" sign
// (passAt: when it is level with him); view "ahead": the road to the horizon, signs [{at, text, side: -1|1|0}]
// rising on their words (side 0 = a gantry over the road); caption: source line from captionAt.
// ===============================================================================================================

function sisRoad(ctx, t, d, p) {
  const view = oneOf('sisRoad', 'view', p.view ?? 'ahead', ['side', 'ahead']);
  const c = cam(t, d, p, { dz: 0.05 });
  ctx.fillStyle = C.night;
  ctx.fillRect(0, 0, W, H);
  if (view === 'side') {
    const passAt = optNum('sisRoad', 'passAt', p.passAt ?? d * 0.6, 0, 600);
    const SP = 170, gy = 820, travel = t * SP;
    layer(ctx, c, 0.12, () => {
      sky(ctx, 'dusk', -300, gy);
      stars(ctx, t, 60, 360, 0.5, 17);
      sun(ctx, 1500, 640, 110, 1, '#fff0d8', '#ffb470');
    });
    layer(ctx, c, 0.4, () => {
      ctx.save();
      ctx.translate(-(travel * 0.15) % 1200, 0);
      ctx.fillStyle = rgba('#9b4f6c', 0.85);
      ctx.fill(ridge('roadSideFar', { y: 690, amp: 50, seed: 41 }));
      ctx.restore();
    });
    layer(ctx, c, 1, () => {
      ctx.save();
      ctx.translate(-(travel * 0.5) % 1600, 0);
      fillGrad(ctx, ridge('roadSideMid', { y: 760, amp: 34, seed: 42 }), 700, 900, '#6b3f6a', '#3d2a55');
      ctx.restore();
      ctx.fillStyle = '#4a3558';
      ctx.fillRect(-400, gy, W + 800, 40);
      ctx.fillStyle = '#2a1d40';
      ctx.fillRect(-400, gy + 40, W + 800, 400);
      ctx.fillStyle = 'rgba(255,241,220,0.5)';
      for (let x = -400 - (travel % 140); x < W + 400; x += 140) ctx.fillRect(x, gy + 70, 70, 8);
      // the question sign coming past at passAt
      const sx = 760 + (passAt - t) * SP;
      ctx.fillStyle = '#231a36';
      ctx.fillRect(sx - 8, gy - 420, 16, 430);
      ctx.save();
      ctx.translate(sx, gy - 470);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = C.cream;
      ctx.beginPath();
      ctx.roundRect(-110, -110, 220, 220, 20);
      ctx.fill();
      ctx.strokeStyle = '#231a36';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.roundRect(-94, -94, 188, 188, 14);
      ctx.stroke();
      ctx.restore();
      ctx.font = F(800, 150);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#1c1830';
      ctx.fillText('?', sx, gy - 418);
      // him, walking on, phone up, not looking
      const arms = [[1.05 + Math.sin(t * 2) * 0.02, 1.9], [-0.3 * Math.sin(t * 7), 0.3]];
      const pose = { ...poseOf('walk', t * 6.8), arms, lean: 0.14 };
      worker(ctx, 760, gy + 6, 2.3, pose);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      glow(ctx, 760 + 80, gy - 290, 120, '#cfe4ff', 0.35);
      ctx.restore();
    });
    tint(ctx, C.night, 0.45);
    paperGrain(ctx, t);
    return;
  }
  const signs = memo(p, 'signs', () => beatList('sisRoad', 'signs', p.signs ?? [], (b, where) => {
    if (typeof b.text !== 'string' || !b.text) throw new Error(`${where}: text is required`);
    if (![-1, 0, 1].includes(b.side ?? 1)) throw new Error(`${where}: side must be -1, 0 (gantry) or 1`);
  }, { min: 0, max: 8 }));
  const captionAt = optNum('sisRoad', 'captionAt', p.captionAt, 0, 600);
  const camH = 1.3, speed = 3.2;
  const travel = t * speed;
  layer(ctx, c, 1, () => {
    roadWorld(ctx, t, { travel, camH, sunR: 120 });
    // signs: placed so they rise at `at` a little way ahead, then come past
    for (const s of signs.slice().reverse()) {
      if (t < s.at - 0.05) continue;
      const gantry = (s.side ?? 1) === 0;
      const z = (gantry ? 7.5 : 8.5) - (t - s.at) * (gantry ? speed * 0.45 : speed);
      if (z < 1.1) continue;
      roadSign(ctx, s.text, gantry ? 0 : (s.side ?? 1) * 3.0, z, camH, seg(t, s.at - 0.05, s.at + 0.3), gantry);
    }
    // the worker ahead, walking towards the sun
    const [fx, fy] = proj(0.55, 0, 6.5, camH);
    figureFront(ctx, fx, fy, (1.75 * FOCAL) / 6.5 / 205, { back: true, walk: 1, ph: t * 6.5 });
  });
  if (captionAt !== undefined) caption(ctx, p.caption ?? 'Albert Camus, The Myth of Sisyphus (1942)', seg(t, captionAt, captionAt + 0.4));
  motes(ctx, t, 30, [0, 100, W, 600], C.gold, 0.35, 111);
  tint(ctx, C.night, 0.4);
  paperGrain(ctx, t);
}

// ===============================================================================================================
// sisHorizon: walking towards a sun that keeps moving away. view "behind" (on the road, close behind him), "side"
// (silhouette walking across flat land, the sun ahead shrinking), "far" (high and wide: a tiny figure on a long
// road, the sun going down, stars coming out). recede: how much the sun shrinks/sinks over the shot (0..1).
// ===============================================================================================================

function sisHorizon(ctx, t, d, p) {
  const view = oneOf('sisHorizon', 'view', p.view ?? 'behind', ['behind', 'side', 'far']);
  const recede = optNum('sisHorizon', 'recede', p.recede ?? 0.5, 0, 1);
  const u = smooth(seg(t, 0, d)) * recede;
  const c = cam(t, d, p, { dz: 0.04 });
  ctx.fillStyle = C.night;
  ctx.fillRect(0, 0, W, H);
  if (view === 'side') {
    const gy = 800, SP = 120, travel = t * SP;
    layer(ctx, c, 0.1, () => {
      sky(ctx, 'dusk', -300, gy);
      stars(ctx, t, 90, 420, 0.3 + u, 19);
      sun(ctx, 1560, lerp(600, 690, u), lerp(170, 70, u), 1, '#fff0d8', '#ffb470');
    });
    layer(ctx, c, 0.35, () => {
      ctx.save();
      ctx.translate(-(travel * 0.1) % 1200, 0);
      ctx.fillStyle = rgba('#9b4f6c', 0.8);
      ctx.fill(ridge('horizFar', { y: 740, amp: 30, seed: 51 }));
      ctx.restore();
    });
    layer(ctx, c, 1, () => {
      const g = ctx.createLinearGradient(0, gy, 0, H);
      g.addColorStop(0, '#3d2a55');
      g.addColorStop(1, '#1c1430');
      ctx.fillStyle = g;
      ctx.fillRect(-400, gy, W + 800, 600);
      ctx.strokeStyle = rgba(C.gold, 0.4);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-400, gy);
      ctx.lineTo(W + 400, gy);
      ctx.stroke();
      ctx.fillStyle = '#140f24';
      for (let i = 0; i < 40; i++) {
        const x = ((i * 97 - travel) % (W + 400) + W + 400) % (W + 400) - 200;
        const h = 14 + hash(i) * 30;
        ctx.beginPath();
        ctx.moveTo(x - 10, gy + 2);
        ctx.lineTo(x + Math.sin(t * 1.5 + i) * 3, gy - h);
        ctx.lineTo(x + 10, gy + 2);
        ctx.fill();
      }
      // his long shadow behind him
      ctx.fillStyle = 'rgba(10,6,20,0.45)';
      ctx.beginPath();
      ctx.ellipse(720 - 260, gy + 8, 300, 9, 0, 0, TAU);
      ctx.fill();
      worker(ctx, 720, gy + 4, 1.9, poseOf('walk', t * 5.2, { stride: 0.36 }), { sil: '#140f24' });
    });
  } else {
    const far = view === 'far';
    const camH = far ? 4.2 : 1.1;
    layer(ctx, c, 1, () => {
      roadWorld(ctx, t, {
        travel: t * (far ? 1.2 : 2.6), camH, sunR: lerp(far ? 110 : 190, far ? 50 : 110, u), sunY: lerp(HZ - (far ? 20 : 70), HZ + 30, u),
        skyName: 'dusk', starA: 0.3 + u,
      });
      const z = far ? 16 : 3.6;
      const [fx, fy] = proj(far ? 0.4 : 0.35, 0, z, camH);
      figureFront(ctx, fx, fy, (1.75 * FOCAL) / z / 205, { back: true, walk: 1, ph: t * 5.4 });
      ctx.fillStyle = 'rgba(10,6,20,0.35)';
      ctx.beginPath();
      ctx.ellipse(fx, fy + 4, (0.5 * FOCAL) / z, (0.08 * FOCAL) / z, 0, 0, TAU);
      ctx.fill();
    });
  }
  motes(ctx, t, 30, [0, 100, W, 700], C.gold, 0.3, 121);
  tint(ctx, C.night, 0.4);
  paperGrain(ctx, t);
}

export const SISYPHUS_SHOT_TYPES = {
  sisAlarm, sisHill, sisVase, sisCity, sisTram, sisLoop, sisWeek, sisBedroom, sisTrain, sisSame, sisDesk, sisClock, sisFreeze,
  sisCrowd, sisRoad, sisHorizon,
};

/** The character rig and the rock outline, shared with the 04 animatic scenes (animatic_shots.js). */
export { blendPose, poseOf, rockPath, worker };
