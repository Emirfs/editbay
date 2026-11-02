// Code-drawn scene shots for the "The Good Place" episode: the waiting-room wall, a chalkboard, Sartre's room,
// the trolley problem, a points ledger and the closed door. Every shot is draw(ctx, t, d, props) with t = seconds into
// the shot and d = shot length. Randomness is seeded (no Math.random), motion never stops (camera push, particles).
// Consecutive shots of one type continue a scene: state props (crackFrom, stage, done, closeFrom ...) let shot N+1 start
// where shot N ended.
import { createCanvas, GlobalFonts, Path2D } from '@napi-rs/canvas';
import { join } from 'node:path';
import { clamp, ease, lerp, rng, seg, TAU } from '../lib/util.js';
import { H, PM, W } from './look.js';

const FONTS = join(import.meta.dir, '../../assets/fonts');
// Caveat (OFL, SemiBold instance of the variable font): chalk handwriting
GlobalFonts.registerFromPath(join(FONTS, 'Caveat-SemiBold.ttf'), 'Caveat Chalk');

const MONO = '"Courier Prime"';
const smooth = ease.smooth;

const rgba = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${clamp(a)})`;
};
const rgb3 = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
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

/** Letter-spaced text (canvas letterSpacing is not reliable across backends). */
function spaced(ctx, text, x, y, sp, align = 'left') {
  const ws = [...text].map((c) => ctx.measureText(c).width);
  const total = ws.reduce((a, b) => a + b, 0) + sp * (ws.length - 1);
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  const prev = ctx.textAlign;
  ctx.textAlign = 'left';
  [...text].forEach((c, i) => { ctx.fillText(c, cx, y); cx += ws[i] + sp; });
  ctx.textAlign = prev;
  return total;
}

/**
 * Camera of a shot: props.from / props.to are {x, y, z} (x, y = view centre as a fraction of the frame, z = zoom),
 * like the clip shot. Default: slow push by `dz` from the given/default start. Returns { z, cx, cy } in pixels.
 */
function camState(t, d, p, def = {}) {
  const a = { x: 0.5, y: 0.5, z: 1, ...def.from, ...p.from };
  const b = { ...a, z: a.z + (def.dz ?? 0.06), ...def.to, ...p.to };
  const s = seg(t, 0, d), u = lerp(s, smooth(s), 0.4);
  const z = Math.max(1, lerp(a.z, b.z, u));
  const cx = clamp(lerp(a.x, b.x, u), 0.5 / z, 1 - 0.5 / z) * W, cy = clamp(lerp(a.y, b.y, u), 0.5 / z, 1 - 0.5 / z) * H;
  return { z, cx, cy };
}
/** Apply the camera to ctx; layer factor k > 1 moves nearer than the subject plane, k < 1 further away (parallax). */
function applyCam(ctx, cam, k = 1) {
  const zl = 1 + (cam.z - 1) * k;
  const cxl = W / 2 + (cam.cx - W / 2) * k, cyl = H / 2 + (cam.cy - H / 2) * k;
  ctx.translate(W / 2, H / 2);
  ctx.scale(zl, zl);
  ctx.translate(-cxl, -cyl);
}

const cache = new WeakMap();
/** Per-props memo (props objects live for the whole shot). */
function memo(p, key, build) {
  let m = cache.get(p);
  if (!m) { m = {}; cache.set(p, m); }
  return (m[key] ??= build());
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

// ===============================================================================================================
// 1. welcomeWall
// ===============================================================================================================

const WALL_BOTTOM = 872, BASE_BOTTOM = 902; // wall / baseboard edges
const COUCH = { x0: 540, x1: 1380, top: 940 };
// The show's sign (pilot, "Everything Is Fine"): saturated green geometric sans, "Welcome! / Everything is fine."
const GREEN = '#1fa323'; // paint of the sign letters (face mid-tone; the show's green measures ~#1a9e1c)
const SIGN_FONT = (s) => `600 ${s}px Inter`;
const WW = { size: 0, track: 0, x: 0, w: 0, y1: 345, y2: 520, fineX: 0, fineW: 0 };
const TRACK = 0.02; // gap between the cut-out letters (x font size): real sign letters are separate pieces
/** Width of `text` set with the sign's letter spacing (ctx.font must be the sign font). */
const trackedW = (ctx, text) => ctx.measureText(text).width + Math.max(0, text.length - 1) * WW.track;
let wallLaidOut = false;

/** Text layout of the wall and the (constant, seeded) crack graph; built once, needs the font. */
function wallLayout(ctx) {
  if (wallLaidOut) return;
  wallLaidOut = true;
  const text2 = 'Everything is fine.';
  ctx.font = SIGN_FONT(150);
  const w150 = ctx.measureText(text2).width + (text2.length - 1) * 150 * TRACK;
  const size = Math.round((150 * 1300) / w150);
  ctx.font = SIGN_FONT(size);
  WW.size = size;
  WW.track = size * TRACK;
  WW.w = trackedW(ctx, text2);
  WW.x = W / 2 - WW.w / 2;
  WW.fineX = WW.x + trackedW(ctx, 'Everything is ') + WW.track;
  WW.fineW = trackedW(ctx, 'fine');
  WW.y1 = 340;
  WW.y2 = WW.y1 + size * 1.08;
  buildCrack();
  buildSign(ctx);
  buildFall();
}

const crack = { polys: [], origin: { x: 0, y: 0 } };
const chips = [];
const embers = [];

function buildCrack() {
  const r = rng(20261020);
  // starts inside the word "fine", between the i and the n, at x-height
  const ox = WW.fineX + WW.fineW * 0.42, oy = WW.y2 - WW.size * 0.32;
  crack.origin = { x: ox, y: oy };
  const upLen = oy + 80, downLen = BASE_BOTTOM - oy + 10, maxLen = Math.max(upLen, downLen);
  const polys = [];
  /** Jagged polyline with birth values; `grow(dist)` maps travelled distance to birth. */
  const walk = (x, y, heading, len, stepMin, stepMax, wob, grow, w, depth) => {
    const pts = [{ x, y, b: grow(0) }];
    let dist = 0, th = heading;
    while (dist < len) {
      const step = stepMin + r() * (stepMax - stepMin);
      th = heading + (th - heading) * 0.5 + (r() - 0.5) * wob;
      x += Math.sin(th) * step;
      y -= Math.cos(th) * step;
      dist += step;
      pts.push({ x, y, b: grow(Math.min(dist, len)) + pts.length * 1e-7 });
    }
    const poly = { pts, w, depth };
    polys.push(poly);
    // side branches
    if (depth < 2) {
      for (let i = 2; i < pts.length - 1; i++) {
        if (r() > (depth === 0 ? 0.19 : 0.1)) continue;
        const side = r() < 0.5 ? -1 : 1;
        const ang = heading + side * (0.55 + r() * 0.85);
        const blen = (depth === 0 ? 50 + r() * 140 : 26 + r() * 55);
        const b0 = pts[i].b;
        const span = depth === 0 ? 0.2 : 0.1, lead = depth === 0 ? 0.12 : 0.08;
        walk(pts[i].x, pts[i].y, ang, blen, 8, 18, 1.4, (dd) => Math.min(1, b0 + lead + span * (dd / blen)), w * (depth === 0 ? 0.55 : 0.6), depth + 1);
      }
    }
  };
  // heading 0 = up, PI = down
  walk(ox, oy, 0, upLen, 12, 30, 1.5, (dd) => (0.68 * dd) / maxLen, 1, 0);
  walk(ox, oy, Math.PI, downLen, 12, 30, 1.5, (dd) => (0.68 * dd) / maxLen, 1, 0);
  crack.polys = polys;
  // flat vertex list for chips and embers
  const verts = [];
  for (const p of polys) for (let i = 1; i < p.pts.length; i++) verts.push(p.pts[i]);
  for (let i = 0; i < 74; i++) {
    const v = verts[Math.floor(r() * verts.length)];
    chips.push({
      b: v.b, x0: v.x + (r() - 0.5) * 10, y0: v.y + (r() - 0.5) * 10,
      vx: (r() - 0.5) * 150, vy: -50 + r() * 70, size: 2 + r() * 5.5, rot: r() * TAU, spin: (r() - 0.5) * 12,
      dark: r() < 0.35, jit: r(),
    });
  }
  for (let i = 0; i < 34; i++) {
    const v = verts[Math.floor(r() * verts.length)];
    embers.push({ b: v.b, x: v.x, y: v.y, period: 2 + r() * 2.4, phase: r(), drift: (r() - 0.5) * 50, rise: 90 + r() * 120, size: 1.6 + r() * 2.2 });
  }
}

const crackEase = (u) => lerp(u, ease.out(u), 0.6);
/** Time (as u in 0..1 of the growth span) at which the eased growth reaches fraction f of its range. */
function crackInverse(f) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 22; i++) {
    const m = (lo + hi) / 2;
    if (crackEase(m) < f) lo = m; else hi = m;
  }
  return (lo + hi) / 2;
}

const DEBRIS_G = 2300;
/** Chip states of one shot: spawn time and landing spot of every chip (cached per props). */
function debrisPlan(p, cf, ct, at, dur) {
  return memo(p, 'debris', () => chips.map((c) => {
    if (c.b > ct) return { c, mode: 'never' };
    const landing = (x0, y0, vx, vy, fy) => {
      const a = (-vy + Math.sqrt(vy * vy + 2 * DEBRIS_G * Math.max(0, fy - y0))) / DEBRIS_G;
      return { tl: a, x: x0 + vx * a };
    };
    let fy = BASE_BOTTOM + 12 + c.jit * 55;
    let L = landing(c.x0, c.y0, c.vx, c.vy, fy);
    if (L.x > COUCH.x0 && L.x < COUCH.x1) { fy = COUCH.top + 4 + c.jit * 20; L = landing(c.x0, c.y0, c.vx, c.vy, fy); }
    const fin = { x: L.x, y: fy };
    if (c.b <= cf) return { c, mode: 'landed', ...fin, tl: L.tl };
    const t0 = at + dur * crackInverse((c.b - cf) / (ct - cf));
    return { c, mode: 'fall', t0, ...fin, tl: L.tl };
  }));
}

function wallBackdrop(ctx, t) {
  // wall
  const g = ctx.createLinearGradient(0, 0, 0, WALL_BOTTOM);
  g.addColorStop(0, '#e6e1d5');
  g.addColorStop(1, '#d9d3c4');
  ctx.fillStyle = g;
  ctx.fillRect(-300, -200, W + 600, WALL_BOTTOM + 200);
  // faint vertical panel seams
  for (let x = -256; x < W + 400; x += 256) {
    ctx.fillStyle = 'rgba(95,85,65,0.13)';
    ctx.fillRect(x, -200, 2, WALL_BOTTOM + 200);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(x + 2, -200, 1.5, WALL_BOTTOM + 200);
  }
  // baseboard + floor
  ctx.fillStyle = '#bdb5a3';
  ctx.fillRect(-300, WALL_BOTTOM, W + 600, BASE_BOTTOM - WALL_BOTTOM);
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  ctx.fillRect(-300, WALL_BOTTOM, W + 600, 3);
  const fg = ctx.createLinearGradient(0, BASE_BOTTOM, 0, H + 200);
  fg.addColorStop(0, '#4b453d');
  fg.addColorStop(1, '#25221e');
  ctx.fillStyle = fg;
  ctx.fillRect(-300, BASE_BOTTOM, W + 600, H + 400 - BASE_BOTTOM);
  const sg = ctx.createLinearGradient(0, BASE_BOTTOM, 0, BASE_BOTTOM + 40);
  sg.addColorStop(0, 'rgba(0,0,0,0.35)');
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sg;
  ctx.fillRect(-300, BASE_BOTTOM, W + 600, 40);
}

// ---- the sign: painted, dimensional letters standing off the wall, lit from above ---------------------------------
// Every letter is a sprite (underside, bevelled face, satin sheen, paint grain) with its own soft cast shadow, so the
// letters of "fine." can come off the wall (`fall`) and go back (`restore`). Rasters are 2x: the camera pushes in.
const SIGN_RES = 2;
const SIGN_DEPTH = 10; // visible underside of the letters (world px): the sign hangs above eye level
const SIGN_PAD = 48;   // sprite margin: underside, bevel, shadow offset + blur
const FINE = 'fine.';
const sign = { letters: [], fine: [], still: null, stillH: 0 };

/** Canvas over letter L's world box at SIGN_RES, its ctx set up so world coordinates draw in place. */
function letterCanvas(L) {
  const c = createCanvas(Math.ceil(L.sw * SIGN_RES), Math.ceil(L.sh * SIGN_RES));
  const g = c.getContext('2d');
  g.scale(SIGN_RES, SIGN_RES);
  g.translate(-L.sx, -L.sy);
  g.font = SIGN_FONT(WW.size);
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  return { c, g };
}

/**
 * Glyph minus copies of itself shifted by each [dx, dy]: an edge band of the letter in `color` (one shift down = the
 * top edge, four small shifts = an inner rim). Fill-only: the glyphs have overlapping contours, so strokes would
 * draw seams inside the letters.
 */
function letterEdge(L, shifts, color) {
  const { c, g } = letterCanvas(L);
  g.fillStyle = color;
  g.fillText(L.ch, L.x, L.y);
  g.globalCompositeOperation = 'destination-out';
  for (const [dx, dy] of shifts) g.fillText(L.ch, L.x + dx, L.y + dy);
  return c;
}
const RIM = (w) => [[w, 0], [-w, 0], [0, w], [0, -w]];

function letterSprite(L) {
  const { c, g } = letterCanvas(L);
  // underside and sides: stacked copies, darker the deeper
  for (let k = SIGN_DEPTH; k >= 1; k--) {
    g.fillStyle = mix('#063d09', '#148a18', (1 - k / SIGN_DEPTH) ** 1.5);
    g.fillText(L.ch, L.x + k * 0.22, L.y + k);
  }
  // face: top-lit gradient, satin band, bevel, paint grain
  const f = letterCanvas(L);
  const gr = f.g.createLinearGradient(0, L.by0, 0, L.by1);
  gr.addColorStop(0, '#3fc443');
  gr.addColorStop(0.42, GREEN);
  gr.addColorStop(1, '#15881a');
  f.g.fillStyle = gr;
  f.g.fillText(L.ch, L.x, L.y);
  f.g.globalCompositeOperation = 'source-atop';
  const sh = f.g.createLinearGradient(L.bx0, L.by0, L.bx1, L.by1);
  sh.addColorStop(0, 'rgba(255,255,255,0)');
  sh.addColorStop(0.32, 'rgba(255,255,250,0.16)');
  sh.addColorStop(0.55, 'rgba(255,255,255,0)');
  sh.addColorStop(1, 'rgba(0,30,10,0.10)');
  f.g.fillStyle = sh;
  f.g.fillRect(L.sx, L.sy, L.sw, L.sh);
  f.g.drawImage(letterEdge(L, [[0, 3.2]], 'rgba(250,255,235,0.62)'), L.sx, L.sy, L.sw, L.sh);
  f.g.drawImage(letterEdge(L, [[0, -2.4]], 'rgba(4,40,6,0.5)'), L.sx, L.sy, L.sw, L.sh);
  f.g.drawImage(letterEdge(L, RIM(1), 'rgba(6,50,9,0.35)'), L.sx, L.sy, L.sw, L.sh);
  const r = rng(L.seed);
  for (let i = 0; i < 420; i++) {
    f.g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
    f.g.fillRect(L.bx0 + r() * (L.bx1 - L.bx0), L.by0 + r() * (L.by1 - L.by0), 1.1, 1.1);
  }
  g.drawImage(f.c, L.sx, L.sy, L.sw, L.sh);
  return c;
}

/** Cast shadow of a mounted letter: a soft, offset one (light from above) and a tight contact one. */
function letterShadow(L) {
  const { c, g } = letterCanvas(L);
  g.filter = `blur(${8 * SIGN_RES}px)`;
  g.fillStyle = 'rgba(48,38,20,0.34)';
  g.fillText(L.ch, L.x + 7, L.y + 24);
  g.filter = `blur(${2 * SIGN_RES}px)`;
  g.fillStyle = 'rgba(40,30,15,0.30)';
  g.fillText(L.ch, L.x + 2, L.y + SIGN_DEPTH + 3);
  g.filter = 'none';
  return c;
}

/** What a removed letter leaves: cleaner paint where it shielded the wall, a dust outline, two mounting pins. */
function letterGhost(L) {
  const { c, g } = letterCanvas(L);
  g.fillStyle = 'rgba(255,253,244,0.17)';
  g.fillText(L.ch, L.x, L.y);
  g.drawImage(letterEdge(L, RIM(1.5), 'rgba(105,90,62,0.22)'), L.sx, L.sy, L.sw, L.sh);
  const holes = L.ch === '.' || L.ch === 'i' ? [0.62] : [0.3, 0.74];
  for (const h of holes) {
    const hx = L.pinX, hy = lerp(L.by0, L.by1, h);
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.beginPath();
    g.arc(hx + 0.8, hy + 1, 4.4, 0, TAU);
    g.fill();
    g.fillStyle = '#4a4134';
    g.beginPath();
    g.arc(hx, hy, 3.6, 0, TAU);
    g.fill();
    g.fillStyle = '#a8a39a'; // steel pin stub
    g.beginPath();
    g.arc(hx - 0.6, hy - 0.6, 1.5, 0, TAU);
    g.fill();
  }
  return c;
}

/** Lay out every letter of the sign, build its sprites, and bake the letters that never move into one canvas. */
function buildSign(ctx) {
  ctx.font = SIGN_FONT(WW.size);
  let seed = 31;
  for (const [line, y] of [['Welcome!', WW.y1], ['Everything is fine.', WW.y2]]) {
    const x0 = W / 2 - trackedW(ctx, line) / 2;
    const fineAt = line.indexOf(FINE);
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === ' ') continue;
      const x = x0 + ctx.measureText(line.slice(0, i)).width + i * WW.track;
      const m = ctx.measureText(ch);
      const bx0 = x - m.actualBoundingBoxLeft, bx1 = x + m.actualBoundingBoxRight;
      const by0 = y - m.actualBoundingBoxAscent, by1 = y + m.actualBoundingBoxDescent;
      // the stem of i / f / . carries the pins; round letters are pinned through the middle
      const pinX = ch === 'f' ? bx0 + (bx1 - bx0) * 0.38 : (bx0 + bx1) / 2;
      const L = {
        ch, x, y, bx0, bx1, by0, by1, pinX, seed: seed++,
        cx: (bx0 + bx1) / 2, cy: (by0 + by1) / 2,
        sx: bx0 - SIGN_PAD, sy: by0 - SIGN_PAD, sw: bx1 - bx0 + 2 * SIGN_PAD, sh: by1 - by0 + 2 * SIGN_PAD,
        fine: fineAt >= 0 && i >= fineAt && i < fineAt + FINE.length,
      };
      L.sprite = letterSprite(L);
      L.shadow = letterShadow(L);
      if (L.fine) L.ghost = letterGhost(L);
      sign.letters.push(L);
    }
  }
  sign.fine = sign.letters.filter((L) => L.fine);
  sign.stillH = Math.ceil(Math.max(...sign.letters.map((L) => L.sy + L.sh)));
  const still = createCanvas(W * SIGN_RES, sign.stillH * SIGN_RES);
  const g = still.getContext('2d');
  g.scale(SIGN_RES, SIGN_RES);
  const fixed = sign.letters.filter((L) => !L.fine);
  for (const L of fixed) g.drawImage(L.shadow, L.sx, L.sy, L.sw, L.sh);
  for (const L of fixed) g.drawImage(L.sprite, L.sx, L.sy, L.sw, L.sh);
  sign.still = still;
}

// ---- "fine." coming off the wall: a seeded little rigid-body fall per letter --------------------------------------
const FALL_G = 2300, FALL_E = 0.3; // gravity (px/s^2, same as the plaster chips), bounce restitution
const fall = { letters: [], T: 1 };

/** Per letter: when it lets go (nearest the crack first), how it tumbles, where and how it lands and bounces. */
function buildFall() {
  const r = rng(7041);
  const ox = crack.origin.x;
  const order = sign.fine.slice().sort((a, b) => Math.abs(a.cx - ox) - Math.abs(b.cx - ox));
  for (const L of sign.fine) {
    const rank = order.indexOf(L);
    const td = 0.45 + rank * 0.26 + r() * 0.08;
    const side = L.cx < ox ? -1 : 1;
    const vx = side * (40 + r() * 80), spin = side * (1.6 + r() * 2.8), pre = side * (0.05 + r() * 0.05);
    const hw = (L.bx1 - L.bx0) / 2, hh = (L.by1 - L.by0) / 2 + SIGN_DEPTH / 2;
    const floorJit = r() * 30, tilt = (r() - 0.5) * 0.16;
    // couch back in the middle of the room, floor in front of the baseboard elsewhere
    const surface = (x) => (x > COUCH.x0 + 30 && x < COUCH.x1 - 30 ? COUCH.top + 10 : BASE_BOTTOM + 40 + floorJit);
    const y0 = L.cy + 3; // sagged on its pins before letting go
    let t1 = Math.sqrt((2 * Math.max(10, surface(L.cx) - hh - y0)) / FALL_G);
    const ys = surface(L.cx + vx * t1);
    const q = Math.round((pre + spin * t1) / (Math.PI / 2));
    const rest = (q * Math.PI) / 2 + tilt;
    const yc = ys - (Math.abs(q) % 2 ? hw : hh);
    t1 = Math.sqrt((2 * Math.max(10, yc - y0)) / FALL_G);
    const v1 = FALL_G * t1 * FALL_E, t2 = (2 * v1) / FALL_G, v2 = v1 * FALL_E, t3 = (2 * v2) / FALL_G;
    const x1 = L.cx + vx * t1, x2 = x1 + vx * 0.45 * t2, x3 = x2 + vx * 0.15 * t3;
    fall.letters.push({ L, rank, td, vx, spin, pre, y0, t1, t2, t3, v1, v2, x1, x2, x3, yc, ys, hw, rest, rotImpact: pre + spin * t1 });
  }
  fall.T = Math.max(...fall.letters.map((f) => f.td + f.t1 + f.t2 + f.t3)) + 0.8; // + time for the last dust to settle
}

/** Pose of a falling letter at simulation time T: centre, rotation, `off` = how far it has left the wall (0..1). */
function fallPose(f, T) {
  const L = f.L;
  if (T <= f.td - 0.4) return { x: L.cx, y: L.cy, rot: 0, off: 0, glint: 0 };
  if (T < f.td) { // working loose: sags on its pins, tilts, rattles
    const u = seg(T, f.td - 0.4, f.td);
    return { x: L.cx, y: L.cy + 3 * ease.in(u), rot: f.pre * ease.in(u) + Math.sin(T * 61) * 0.014 * u, off: 0, glint: 0 };
  }
  let s = T - f.td;
  if (s < f.t1) return { x: L.cx + f.vx * s, y: f.y0 + 0.5 * FALL_G * s * s, rot: f.pre + f.spin * s, off: clamp(s / 0.18), glint: 0 };
  s -= f.t1;
  if (s < f.t2) {
    return { x: f.x1 + f.vx * 0.45 * s, y: f.yc - (f.v1 * s - 0.5 * FALL_G * s * s), rot: lerp(f.rotImpact, f.rest, ease.out(s / f.t2)), off: 1, glint: 0 };
  }
  s -= f.t2;
  if (s < f.t3) return { x: f.x2 + f.vx * 0.15 * s, y: f.yc - (f.v2 * s - 0.5 * FALL_G * s * s), rot: f.rest, off: 1, glint: 0 };
  return { x: f.x3, y: f.yc, rot: f.rest, off: 1, glint: 0 };
}

/** Pose while being restored (rp 0..1): lifts off its resting spot, arcs up, turns upright, clicks back into place. */
function restorePose(f, from, rp) {
  const a = 0.03 + f.rank * 0.08, u = seg(rp, a, a + 0.5);
  if (u <= 0) return from;
  const e = ease.inOut(u);
  let r0 = from.rot % TAU;
  if (r0 > Math.PI) r0 -= TAU;
  if (r0 < -Math.PI) r0 += TAU;
  return {
    x: lerp(from.x, f.L.cx, e), y: lerp(from.y, f.L.cy, e) - Math.sin(Math.PI * e) * 110, rot: lerp(r0, 0, e),
    off: 1 - seg(u, 0.8, 1), glint: Math.sin(Math.PI * seg(u, 0.8, 1)),
  };
}

function drawLetter(ctx, L, pose) {
  ctx.save();
  ctx.translate(pose.x, pose.y);
  ctx.rotate(pose.rot);
  if (pose.off < 1) { // its shadow on the wall stretches and fades as it leaves the wall
    ctx.globalAlpha = 1 - pose.off;
    ctx.drawImage(L.shadow, L.sx - L.cx + pose.off * 10, L.sy - L.cy + pose.off * 26, L.sw, L.sh);
    ctx.globalAlpha = 1;
  }
  ctx.drawImage(L.sprite, L.sx - L.cx, L.sy - L.cy, L.sw, L.sh);
  if (pose.glint > 0.01) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.45 * pose.glint;
    ctx.drawImage(L.sprite, L.sx - L.cx, L.sy - L.cy, L.sw, L.sh);
  }
  ctx.restore();
}

/** Contact shadow under a letter lying on a surface, and a puff of dust for a short while after each impact. */
function letterGround(ctx, f, pose, T, restoring) {
  const lift = f.ys - (pose.y + f.hw * 0.6);
  const a = clamp(1 - Math.abs(lift) / 160) * pose.off;
  if (a > 0.01) {
    ctx.fillStyle = `rgba(20,15,10,${0.32 * a})`;
    ctx.beginPath();
    ctx.ellipse(pose.x, f.ys + 2, f.hw * 1.15, 7, 0, 0, TAU);
    ctx.fill();
  }
  if (restoring) return;
  for (const [ti, x] of [[f.td + f.t1, f.x1], [f.td + f.t1 + f.t2, f.x2]]) {
    const age = T - ti;
    if (age < 0 || age > 0.7) continue;
    const k = age / 0.7;
    for (let i = 0; i < 7; i++) {
      const px = x + (i - 3) * 16 * (0.4 + k), py = f.ys - 6 - k * 18 * (1 - Math.abs(i - 3) / 4), rad = 10 + k * 36;
      const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
      g.addColorStop(0, `rgba(222,214,196,${0.2 * (1 - k)})`);
      g.addColorStop(1, 'rgba(222,214,196,0)');
      ctx.fillStyle = g;
      ctx.fillRect(px - rad, py - rad, 2 * rad, 2 * rad);
    }
  }
}

/** Small plant stand: slim pole, base disc, top plate, white pot with a few flowers. */
function plantStand(ctx, x, seed, t) {
  const r = rng(seed);
  const top = 640;
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.beginPath();
  ctx.ellipse(x + 8, WALL_BOTTOM + 14, 46, 9, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#a79f8c';
  ctx.fillRect(x - 3, top, 6, WALL_BOTTOM + 14 - top);
  ctx.fillStyle = '#c9c1ae';
  ctx.beginPath();
  ctx.ellipse(x, WALL_BOTTOM + 14, 36, 8, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#d3ccb9';
  ctx.beginPath();
  ctx.ellipse(x, top, 36, 7, 0, 0, TAU);
  ctx.fill();
  // pot
  ctx.fillStyle = '#f1eee6';
  roundRectPath(ctx, x - 22, top - 44, 44, 40, [4, 4, 10, 10]);
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  ctx.fillRect(x + 6, top - 40, 14, 34);
  // leaves + flowers, swaying a hair
  const sway = Math.sin(t * 0.9 + seed) * 1.6;
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI / 2 + (r() - 0.5) * 1.8, len = 34 + r() * 36;
    const ex = x + Math.cos(a) * len + sway * (len / 60), ey = top - 42 + Math.sin(a) * len;
    ctx.strokeStyle = '#5d8f51';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(x + (r() - 0.5) * 12, top - 40);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.fillStyle = '#6aa05a';
    ctx.beginPath();
    ctx.ellipse(ex - 3, ey + 3, 8, 4, a, 0, TAU);
    ctx.fill();
    if (i % 2 === 0) {
      ctx.fillStyle = i % 4 === 0 ? '#e9a6b4' : '#f6dde2';
      ctx.beginPath();
      ctx.arc(ex, ey, 9 + r() * 4, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#e7c36a';
      ctx.beginPath();
      ctx.arc(ex, ey, 3, 0, TAU);
      ctx.fill();
    }
  }
}

function couchBack(ctx) {
  const { x0, x1, top } = COUCH;
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  roundRectPath(ctx, x0 - 14, top - 8, x1 - x0 + 28, 330, 70);
  ctx.fill();
  const g = ctx.createLinearGradient(0, top, 0, top + 200);
  g.addColorStop(0, '#ebe7dc');
  g.addColorStop(0.3, '#d9d4c7');
  g.addColorStop(1, '#bfb9aa');
  ctx.fillStyle = g;
  roundRectPath(ctx, x0, top, x1 - x0, 320, 64);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  roundRectPath(ctx, x0 + 18, top + 6, x1 - x0 - 36, 9, 5);
  ctx.fill();
  // cushion seams
  ctx.fillStyle = 'rgba(80,72,55,0.18)';
  const third = (x1 - x0) / 3;
  ctx.fillRect(x0 + third - 1.5, top + 40, 3, 280);
  ctx.fillRect(x0 + 2 * third - 1.5, top + 40, 3, 280);
}

function drawCrackLayers(ctx, polys, glow, dim, t) {
  if (!polys.length) return;
  const flick = 0.9 + 0.1 * Math.sin(t * 8.3) * Math.sin(t * 3.1 + 1);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const pass = (width, style, alpha, op = 'source-over') => {
    ctx.globalCompositeOperation = op;
    ctx.strokeStyle = style;
    ctx.globalAlpha = alpha;
    for (const { vis, w } of polys) {
      ctx.lineWidth = Math.max(0.8, width * w);
      ctx.beginPath();
      ctx.moveTo(vis[0].x, vis[0].y);
      for (let i = 1; i < vis.length; i++) ctx.lineTo(vis[i].x, vis[i].y);
      ctx.stroke();
    }
  };
  pass(20, '#2a1c15', 0.45); // broken plaster edge
  pass(9, '#140b08', 0.93); // dark gap
  if (glow > 0.01) {
    const gl = glow * flick;
    pass(26, '#ff6a1e', 0.08 * gl, 'lighter');
    pass(21, '#ff7a22', 0.20 * gl, 'lighter');
    pass(7.5, '#ffb04a', 0.95 * gl);
    pass(3, '#fff0c4', 0.95 * gl);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

/** Light of the crack washing over the wall: one soft radial per ~110 px of crack. */
function crackWash(ctx, polys, amount, tint) {
  if (amount < 0.01) return;
  for (const { vis, w } of polys) {
    if (w < 0.9) continue;
    let acc = 90;
    for (let i = 1; i < vis.length; i++) {
      acc += Math.hypot(vis[i].x - vis[i - 1].x, vis[i].y - vis[i - 1].y);
      if (acc < 150) continue;
      acc = 0;
      const { x, y } = vis[i];
      const g = ctx.createRadialGradient(x, y, 0, x, y, 260);
      g.addColorStop(0, `rgba(${tint},${0.19 * amount})`);
      g.addColorStop(0.4, `rgba(${tint},${0.09 * amount})`);
      g.addColorStop(1, `rgba(${tint},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x - 260, y - 260, 520, 520);
    }
  }
}

function visibleCrack(c) {
  const out = [];
  for (const poly of crack.polys) {
    const pts = poly.pts;
    if (pts[0].b >= c) continue;
    const vis = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (b.b <= c) vis.push(b);
      else {
        const u = (c - a.b) / (b.b - a.b);
        vis.push({ x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u) });
        break;
      }
    }
    if (vis.length > 1) out.push({ vis, w: poly.w });
  }
  return out;
}

/** Closing version of the room: everything cooled to grey, light softer. */
function wallDim(ctx) {
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgb(150,158,172)';
  ctx.fillRect(-300, -200, W + 600, H + 400);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = 'rgba(14,18,26,0.28)';
  ctx.fillRect(-300, -200, W + 600, H + 400);
}

/** Overhead light drifting very slowly across the wall. */
function wallLight(ctx, t, a) {
  const lx = W / 2 + Math.sin(t * 0.35) * 220;
  const lg = ctx.createRadialGradient(lx, 300, 60, lx, 300, 1000);
  lg.addColorStop(0, `rgba(255,252,240,${0.34 * a})`);
  lg.addColorStop(1, 'rgba(255,252,240,0)');
  ctx.fillStyle = lg;
  ctx.fillRect(lx - 1000, -200, 2000, WALL_BOTTOM + 200);
}

/**
 * welcomeWall props (all optional):
 *   crackFrom / crack / crackAt / crackDur: crack growth 0..1 animated from crackFrom to crack.
 *   fallFrom / fall / fallAt / fallDur: the letters of "fine." come off the wall, 0..1 (1 = all landed and still);
 *     fallDur defaults to real time ((fall - fallFrom) x the length of the simulation, ~3 s for 0 -> 1).
 *   restoreFrom / restore / restoreAt / restoreDur: 0..1, the letters rise back into place and the crack heals
 *     (restore 1 = the sign as new). With restore and no fall, the letters start from where they landed (fall 1).
 *   glow, dim, from / to (camera).
 */
function welcomeWall(ctx, t, d, p) {
  wallLayout(ctx);
  const cf = clamp(p.crackFrom ?? 0, 0, 1), ct = clamp(p.crack ?? 0, 0, 1);
  const at = p.crackAt ?? 0, dur = Math.max(0.1, p.crackDur ?? Math.max(0.1, d - at));
  const u = seg(t, at, at + dur);
  const c = cf + (ct - cf) * crackEase(u);
  const dim = Boolean(p.dim);
  // restore: letters back first, then the crack closes from its tips to its origin
  const rs1 = clamp(p.restore ?? p.restoreFrom ?? 0), rs0 = clamp(p.restoreFrom ?? 0);
  const restoring = Math.max(rs0, rs1) > 0;
  const rAt = p.restoreAt ?? 0, rDur = Math.max(0.1, p.restoreDur ?? Math.max(0.1, d - rAt));
  const rp = lerp(rs0, rs1, seg(t, rAt, rAt + rDur));
  const heal = ease.inOut(seg(rp, 0.3, 1));
  const cEff = c * (1 - heal);
  // fall: progress -> simulation time of the letters
  const fl1 = clamp(p.fall ?? (restoring ? 1 : 0)), fl0 = clamp(p.fallFrom ?? (p.fall === undefined ? fl1 : 0));
  const fAt = p.fallAt ?? 0, fDur = Math.max(0.1, p.fallDur ?? (fl1 - fl0) * fall.T);
  const Tf = lerp(fl0, fl1, seg(t, fAt, fAt + fDur)) * fall.T;
  const glow = clamp(p.glow ?? (Math.max(cf, ct) > 0 ? 1 : 0)) * (dim ? 0 : 1) * (1 - heal);
  const poses = fall.letters.map((f) => (restoring ? restorePose(f, fallPose(f, Tf), rp) : fallPose(f, Tf)));
  const cam = camState(t, d, p);
  ctx.save();
  applyCam(ctx, cam);
  wallBackdrop(ctx, t);
  wallLight(ctx, t, dim ? 0.3 : 1);
  // where a letter came off: clean paint, dust outline, pins
  fall.letters.forEach((f, k) => {
    const L = f.L, q = poses[k];
    const gone = clamp((Math.hypot(q.x - L.cx, q.y - L.cy) + Math.abs(q.rot) * 60) / 30);
    if (gone <= 0.01) return;
    ctx.globalAlpha = gone;
    ctx.drawImage(L.ghost, L.sx, L.sy, L.sw, L.sh);
    ctx.globalAlpha = 1;
  });
  plantStand(ctx, 250, 11, t);
  plantStand(ctx, 1672, 23, t);
  couchBack(ctx);
  // the crack is in the wall, behind the letters that stand off it
  const polys = visibleCrack(cEff);
  drawCrackLayers(ctx, polys, glow, dim, t);
  ctx.drawImage(sign.still, 0, 0, W, sign.stillH);
  fall.letters.forEach((f, k) => {
    letterGround(ctx, f, poses[k], Tf, restoring);
    drawLetter(ctx, f.L, poses[k]);
  });
  crackWash(ctx, polys, glow, '255,138,60');
  // debris: chips fall while the crack grows, landed ones stay as rubble; restoring rewinds them into the crack
  const plan = debrisPlan(p, cf, ct, at, dur);
  for (const e of plan) {
    if (e.mode === 'never') continue;
    const { c: ch } = e;
    let x, y, age = 99;
    if (e.mode === 'landed') { x = e.x; y = e.y; } else {
      age = t - e.t0;
      if (age < 0) continue;
      if (age >= e.tl) { x = e.x; y = e.y; } else {
        x = ch.x0 + ch.vx * age;
        y = ch.y0 + ch.vy * age + 0.5 * DEBRIS_G * age * age;
      }
    }
    let rot = ch.rot + (e.mode === 'fall' && age < e.tl ? ch.spin * age : 0);
    if (restoring && heal > 0) {
      const back = clamp((heal - 0.25 * ch.jit) / 0.6);
      if (back >= 1) continue;
      const a = Math.min(age, e.tl) * (1 - back);
      x = ch.x0 + ch.vx * a;
      y = ch.y0 + ch.vy * a + 0.5 * DEBRIS_G * a * a;
      rot = ch.rot + ch.spin * a;
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = ch.dark ? '#7a6d5f' : '#e7e1d2';
    ctx.beginPath();
    ctx.moveTo(-ch.size, -ch.size * 0.4);
    ctx.lineTo(ch.size * 0.2, -ch.size * 0.8);
    ctx.lineTo(ch.size, ch.size * 0.1);
    ctx.lineTo(-ch.size * 0.3, ch.size * 0.7);
    ctx.closePath();
    ctx.fill();
    if (age < 0.7 && glow > 0) {
      ctx.fillStyle = `rgba(255,140,50,${0.55 * glow * (1 - age / 0.7)})`;
      ctx.beginPath();
      ctx.arc(0, 0, ch.size * 0.8, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
  if (dim) wallDim(ctx);
  if (dim && cEff > 0) {
    // only a faint warm hint left in the crack
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(255,150,90,${0.35 * (1 - heal)})`;
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    for (const { vis, w } of polys) {
      if (w < 0.9) continue;
      ctx.beginPath();
      ctx.moveTo(vis[0].x, vis[0].y);
      for (let i = 1; i < vis.length; i++) ctx.lineTo(vis[i].x, vis[i].y);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  // embers drifting up from the crack
  if (glow > 0.02) {
    ctx.globalCompositeOperation = 'lighter';
    for (const em of embers) {
      if (em.b > cEff) continue;
      const f = (t / em.period + em.phase) % 1;
      const a = Math.sin(f * Math.PI) * 0.9 * glow;
      ctx.fillStyle = `rgba(255,165,70,${a})`;
      ctx.beginPath();
      ctx.arc(em.x + em.drift * f + Math.sin(f * 9 + em.phase * 6) * 5, em.y - em.rise * f, em.size, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.restore();
}

// ===============================================================================================================
// 2. chalkboard
// ===============================================================================================================

let slateCanvas = null, chalkNoise = null;
const SLATE_PAD = { x: 120, y: 80 };

/** Dark green-black slate with faint eraser smudges, drawn once (bigger than the frame so the camera can drift). */
function slate() {
  if (slateCanvas?.width === (W + SLATE_PAD.x * 2) / 2 && slateCanvas.height === (H + SLATE_PAD.y * 2) / 2) return slateCanvas;
  const cw = W + SLATE_PAD.x * 2, ch = H + SLATE_PAD.y * 2;
  slateCanvas = createCanvas(cw / 2, ch / 2); // low-frequency texture: half resolution, scaled up when drawn
  const g = slateCanvas.getContext('2d');
  g.scale(0.5, 0.5);
  const bg = g.createLinearGradient(0, 0, cw, ch);
  bg.addColorStop(0, '#1b2b25');
  bg.addColorStop(0.5, '#16231e');
  bg.addColorStop(1, '#101a16');
  g.fillStyle = bg;
  g.fillRect(0, 0, cw, ch);
  const r = rng(404);
  // old eraser wipes: long soft pale smears
  for (let i = 0; i < 46; i++) {
    const x = r() * cw, y = r() * ch, len = 260 + r() * 640, th = 30 + r() * 90, a = (r() - 0.5) * 0.5;
    g.save();
    g.translate(x, y);
    g.rotate(a);
    const sm = g.createLinearGradient(0, -th, 0, th);
    sm.addColorStop(0, 'rgba(210,225,215,0)');
    sm.addColorStop(0.5, `rgba(210,225,215,${0.012 + r() * 0.022})`);
    sm.addColorStop(1, 'rgba(210,225,215,0)');
    g.fillStyle = sm;
    g.fillRect(-len / 2, -th, len, th * 2);
    g.restore();
  }
  // fine slate grain
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.012 + r() * 0.03})`;
    g.fillRect(r() * cw, r() * ch, 1 + r() * 2, 1 + r() * 2);
  }
  // soft light pool in the middle
  const lg = g.createRadialGradient(cw / 2, ch * 0.45, 100, cw / 2, ch * 0.45, cw * 0.65);
  lg.addColorStop(0, 'rgba(180,215,195,0.07)');
  lg.addColorStop(1, 'rgba(0,0,0,0.18)');
  g.fillStyle = lg;
  g.fillRect(0, 0, cw, ch);
  return slateCanvas;
}

/** Chalk resources: the baked writing layer and the grain pattern source. */
const bake = { c: null, g: null, ox: 0, oy: 0, owner: null, lastT: 0, counts: [], underlined: new Set() };
function chalkResources() {
  if (chalkNoise) return;
  chalkNoise = createCanvas(256, 256);
  const g = chalkNoise.getContext('2d');
  const img = g.createImageData(256, 256);
  const r = rng(77);
  for (let i = 0; i < 256 * 256; i++) {
    const a = r() < 0.34 ? 120 + r() * 135 : r() < 0.1 ? 60 : 0;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255;
    img.data[i * 4 + 3] = a;
  }
  g.putImageData(img, 0, 0);
}

/** Punch the chalk grain out of what was just drawn on g (world coordinates; the pattern is anchored to them). */
function chalkGrain(g, bx, by, w, h) {
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = g.createPattern(chalkNoise, 'repeat');
  g.globalAlpha = 0.55;
  g.fillRect(bx, by, w, h);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}

/** One chalk letter (with the grain) onto `target`, wiped in from the left up to `prog`. Each call has its own tiny canvas. */
function chalkGlyph(target, ch, x, y, rot, fontSize, alpha, prog) {
  bake.g.font = `${fontSize}px "Caveat Chalk"`;
  const gw = bake.g.measureText(ch).width;
  const bx = Math.floor(x - 30), by = Math.floor(y - fontSize * 1.15), w = Math.ceil(gw + 70), h = Math.ceil(fontSize * 1.8);
  const c = createCanvas(w, h), g = c.getContext('2d');
  g.translate(-bx, -by);
  g.font = `${fontSize}px "Caveat Chalk"`;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  if (prog < 1) {
    g.beginPath();
    g.rect(-8, -fontSize * 1.1, (gw + 16) * ease.out(prog), fontSize * 1.6);
    g.clip();
  }
  g.fillStyle = `rgba(244,247,240,${0.92 * alpha})`;
  g.fillText(ch, 0, 0);
  g.fillStyle = `rgba(236,242,232,${0.35 * alpha})`;
  g.fillText(ch, 1.1, 0.8);
  g.restore();
  chalkGrain(g, bx, by, w, h);
  target.drawImage(c, 0, 0, w, h, bx, by, w, h);
}

/** Wobbly chalk underline drawn on from left to right up to `prog`, with grain. */
function chalkUnderline(target, U, y0, size, prog, line) {
  const by = Math.floor(y0 - 30), bx = Math.floor(U.x0 - 20), w = Math.ceil(U.x1 - U.x0 + 40), h = 100;
  const c = createCanvas(w, h), g = c.getContext('2d');
  g.translate(-bx, -by);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const yAt = (f, pass) => y0 + Math.sin(f * 5 + line) * 3 + (f - 0.5) * 7 + (pass ? 2 : 0);
  for (let pass = 0; pass < 2; pass++) {
    g.strokeStyle = `rgba(244,247,240,${pass ? 0.35 : 0.88})`;
    g.lineWidth = size * (pass ? 0.05 : 0.04);
    g.beginPath();
    g.moveTo(U.x0, yAt(0, pass));
    const n = 14;
    for (let i = 1; i <= n; i++) {
      const f = i / n;
      if (f > prog) break;
      g.lineTo(lerp(U.x0, U.x1, f), yAt(f, pass));
    }
    g.lineTo(lerp(U.x0, U.x1, prog), yAt(prog, pass));
    g.stroke();
  }
  chalkGrain(g, bx, by, w, h);
  target.drawImage(c, 0, 0, w, h, bx, by, w, h);
}

/** Lay out lines, per-character x positions and writing times; cached per props. */
function chalkPlan(ctx, p, d) {
  return memo(p, 'chalk', () => {
    const lines = (p.lines ?? []).slice(0, 4);
    if (!lines.length) throw new Error('chalkboard: lines is required');
    if ((p.lines ?? []).length > 4) throw new Error('chalkboard: at most 4 lines per shot');
    const cps = p.cps ?? 22;
    const by = p.by ? (/^[—–-]/.test(p.by) ? p.by : `— ${p.by}`) : null;
    const n = lines.length;
    let size = Math.min(230, Math.floor(760 / (n * 1.3 + (by ? 0.9 : 0))));
    for (;;) {
      ctx.font = `${size}px "Caveat Chalk"`;
      if (size <= 60 || lines.every((l) => ctx.measureText(l).width <= 1560)) break;
      size = Math.floor(size * 0.95);
    }
    ctx.font = `${size}px "Caveat Chalk"`;
    const lh = size * 1.28, byH = by ? size * 0.9 : 0;
    const top = (H - (n * lh + byH)) / 2;
    const out = { size, cps, lines: [], by: null, underlines: [] };
    let tPrev = 0;
    let maxRight = 0;
    lines.forEach((text, k) => {
      const w = ctx.measureText(text).width;
      const x0 = W / 2 - w / 2;
      const xs = [];
      for (let i = 0; i <= text.length; i++) xs.push(x0 + ctx.measureText(text.slice(0, i)).width);
      const t0 = p.at?.[k] ?? (k === 0 ? 0.4 : tPrev + 0.45);
      tPrev = t0 + text.length / cps;
      maxRight = Math.max(maxRight, x0 + w);
      out.lines.push({ text, x0, w, xs, y: top + (k + 0.82) * lh, t0, rot: (hash(k * 7 + 3) - 0.5) * 0.018 });
    });
    if (by) {
      ctx.font = `${size * 0.52}px "Caveat Chalk"`;
      const w = ctx.measureText(by).width;
      const bs = out.lines.length ? tPrev + 0.55 : 0.5;
      const xr = Math.min(maxRight, W - 200);
      out.by = { text: by, x0: xr - w, w, t0: bs, size: size * 0.52, y: top + n * lh + size * 0.55 };
      const xs = [];
      for (let i = 0; i <= by.length; i++) xs.push(xr - w + ctx.measureText(by.slice(0, i)).width);
      out.by.xs = xs;
      tPrev = bs + by.length / (cps * 0.9);
    }
    if (tPrev > d - 0.3) console.warn(`chalkboard: writing ends at ${tPrev.toFixed(1)} s but the shot is ${d.toFixed(1)} s long`);
    ctx.font = `${size}px "Caveat Chalk"`;
    for (const word of p.underline ?? []) {
      const li = out.lines.findIndex((l) => l.text.toLowerCase().includes(word.toLowerCase()));
      if (li < 0) throw new Error(`chalkboard: underline word "${word}" is not in the lines`);
      const l = out.lines[li], i0 = l.text.toLowerCase().indexOf(word.toLowerCase()), i1 = i0 + word.length;
      out.underlines.push({ line: li, x0: l.xs[i0] - 6, x1: l.xs[i1] + 6, tDone: l.t0 + i1 / cps + 0.3 });
    }
    return out;
  });
}

function chalkboard(ctx, t, d, p) {
  chalkResources();
  const plan = chalkPlan(ctx, p, d);
  const cam = camState(t, d, p, { dz: 0.05, to: { x: 0.52, y: 0.49 } });
  const S = plan.size;
  const rows = [...plan.lines.map((L) => ({ L, cps: plan.cps, size: S, alpha: 1 }))];
  if (plan.by) rows.push({ L: plan.by, cps: plan.cps * 0.9, size: plan.by.size, alpha: 0.78 });
  // the baked layer only moves forward in time; anything else starts it over
  if (bake.owner !== p || t < bake.lastT - 1e-6) {
    // the writing layer only covers the text's bounding box (a full-frame canvas costs ~4 ms to blit every frame)
    const x0 = Math.max(0, Math.floor(Math.min(...rows.map((r) => r.L.xs[0])) - 80)), x1 = Math.min(W, Math.ceil(Math.max(...rows.map((r) => r.L.xs[r.L.xs.length - 1])) + 80));
    const y0 = Math.max(0, Math.floor(Math.min(...rows.map((r) => r.L.y - r.size * 1.25)))), y1 = Math.min(H, Math.ceil(Math.max(...rows.map((r) => r.L.y + r.size * 0.75))));
    bake.c = createCanvas(x1 - x0, y1 - y0);
    bake.g = bake.c.getContext('2d');
    bake.g.translate(-x0, -y0);
    bake.ox = x0;
    bake.oy = y0;
    bake.owner = p;
    bake.counts = rows.map(() => 0);
    bake.underlined.clear();
  }
  bake.lastT = t;
  const glyph = (row, i) => {
    const { L, size } = row;
    const h1 = hash(i * 131 + Math.round(L.y)), h2 = hash(i * 17 + Math.round(L.y) * 3), h3 = hash(i * 53 + 9);
    return { x: L.xs[i] + (h1 - 0.5) * 3.2, y: L.y + (h2 - 0.5) * 3.6, rot: L.rot + (h3 - 0.5) * 0.05, size };
  };
  const penAt = [], dust = [], live = [];
  rows.forEach((row, ri) => {
    const { L, cps } = row;
    const doneAge = 0.9 / cps;
    // letters that have finished their wipe go into the baked layer
    while (bake.counts[ri] < L.text.length && t - (L.t0 + bake.counts[ri] / cps) >= doneAge) {
      const i = bake.counts[ri]++;
      if (L.text[i] === ' ') continue;
      const q = glyph(row, i);
      chalkGlyph(bake.g, L.text[i], q.x, q.y, q.rot, row.size, row.alpha, 1);
    }
    // letters still being written, dust, and the pen position
    const iLo = Math.max(0, Math.floor((t - L.t0 - 1.5) * cps)), iHi = Math.min(L.text.length - 1, Math.floor((t - L.t0) * cps));
    for (let i = iLo; i <= iHi; i++) {
      if (L.text[i] === ' ') continue;
      const age = t - (L.t0 + i / cps);
      if (age < 0) continue;
      const q = glyph(row, i);
      if (i >= bake.counts[ri]) live.push({ ch: L.text[i], q, row, prog: clamp(age * cps / 0.9) });
      const gx = L.xs[i + 1] !== undefined ? (L.xs[i] + L.xs[i + 1]) / 2 : L.xs[i];
      if (age < 1.5) {
        for (let k = 0; k < 2; k++) {
          const hh = hash(i * 977 + k * 31 + Math.round(L.y) * 5);
          dust.push({
            x: gx + (hh - 0.5) * 24 + (hash(i + k) - 0.5) * 20 * age,
            y: L.y - row.size * 0.28 + (hash(i * 3 + k) - 0.3) * 10 + 40 * age * age + 14 * age,
            r: 0.8 + hh * 1.8, a: 0.5 * (1 - age / 1.5),
          });
        }
      }
      if (age < 1 / cps + 0.12) penAt.push({ x: gx + (q.x - L.xs[i]), y: q.y - row.size * 0.28 });
    }
  });
  ctx.save();
  applyCam(ctx, cam);
  ctx.drawImage(slate(), -SLATE_PAD.x, -SLATE_PAD.y, W + SLATE_PAD.x * 2, H + SLATE_PAD.y * 2);
  ctx.drawImage(bake.c, bake.ox, bake.oy);
  for (const e of live) chalkGlyph(ctx, e.ch, e.q.x, e.q.y, e.q.rot, e.row.size, e.row.alpha, e.prog);
  // underline strokes
  plan.underlines.forEach((U, ui) => {
    const prog = ease.out(seg(t, U.tDone, U.tDone + 0.5));
    if (prog <= 0) return;
    const y0 = plan.lines[U.line].y + S * 0.16;
    if (prog >= 1) {
      if (!bake.underlined.has(ui)) { bake.underlined.add(ui); chalkUnderline(bake.g, U, y0, S, 1, U.line); }
    } else {
      chalkUnderline(ctx, U, y0, S, prog, U.line);
      penAt.push({ x: lerp(U.x0, U.x1, prog), y: y0 });
    }
  });
  // chalk dust falling from the letters + dust hanging in the air
  ctx.fillStyle = 'rgb(235,242,232)';
  for (const q of dust) {
    ctx.globalAlpha = q.a;
    ctx.beginPath();
    ctx.arc(q.x, q.y, q.r, 0, TAU);
    ctx.fill();
  }
  for (let i = 0; i < 46; i++) {
    const h = hash(i * 13 + 5), h2 = hash(i * 29 + 1), h3 = hash(i * 41 + 7);
    const x = ((h * W + t * (6 + h3 * 14)) % (W + 80)) - 40;
    const y = ((h2 * H + t * (4 + h * 8) + Math.sin(t * 0.7 + i) * 18) % (H + 80)) - 40;
    ctx.globalAlpha = 0.07 + 0.1 * (0.5 + 0.5 * Math.sin(t * 1.3 + i * 2.1));
    ctx.beginPath();
    ctx.arc(x, y, 0.9 + h3 * 1.7, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // the chalk stick while writing
  const pen = penAt.length ? penAt[penAt.length - 1] : null;
  if (pen) {
    ctx.save();
    ctx.translate(pen.x + 6, pen.y - 4);
    ctx.rotate(-0.9);
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = 'rgb(246,248,242)';
    roundRectPath(ctx, 0, -6, 70, 12, 3);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(0, 1, 70, 5);
    ctx.restore();
  }
  ctx.restore();
}

// ===============================================================================================================
// 3. gazeRoom: Sartre's room from above
// ===============================================================================================================

const SEAT_SETS = {
  3: [{ x: 0, y: -195 }, { x: 225, y: 125 }, { x: -225, y: 125 }],
  4: [{ x: -235, y: -150 }, { x: 235, y: -150 }, { x: 235, y: 150 }, { x: -235, y: 150 }],
};

const SC = 1.35; // chairs and people are drawn at this scale

function armchair(ctx, x, y, ang, tone) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(SC, SC);
  ctx.rotate(ang); // local -y = the chair's back, +y = towards the room centre
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  roundRectPath(ctx, -52, -50, 104, 110, 16);
  ctx.fill();
  ctx.fillStyle = '#1e2127';
  roundRectPath(ctx, -60, -58, 120, 26, 12); // back
  ctx.fill();
  roundRectPath(ctx, -60, -58, 22, 108, 11); // arms
  ctx.fill();
  roundRectPath(ctx, 38, -58, 22, 108, 11);
  ctx.fill();
  ctx.fillStyle = '#272a32';
  roundRectPath(ctx, -38, -34, 76, 82, 10); // seat
  ctx.fill();
  ctx.strokeStyle = tone;
  ctx.lineWidth = 1.5;
  roundRectPath(ctx, -60, -58, 120, 108, 14);
  ctx.stroke();
  ctx.restore();
}

function personFromAbove(ctx, x, y, face, t, seed) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(SC, SC);
  ctx.rotate(face);
  const br = 1 + 0.018 * Math.sin(t * 1.6 + seed * 2);
  ctx.fillStyle = '#4a4e58'; // shoulders
  ctx.beginPath();
  ctx.ellipse(0, 4, 34 * br, 16, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#5f6470';
  ctx.beginPath();
  ctx.ellipse(0, 4, 24 * br, 11, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#efece4'; // head
  ctx.beginPath();
  ctx.arc(0, -2, 17, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#f6f3ec';
  ctx.beginPath();
  ctx.moveTo(-5, 12); // nose marks the facing direction (+y)
  ctx.lineTo(5, 12);
  ctx.lineTo(0, 22);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function gazeRoom(ctx, t, d, p) {
  const n = p.seats === 4 ? 4 : 3;
  if (p.seats !== undefined && p.seats !== 3 && p.seats !== 4) throw new Error(`gazeRoom: seats must be 3 or 4, got ${p.seats}`);
  const seats = SEAT_SETS[n];
  const cam = camState(t, d, p, { dz: 0.05 });
  // walls close in towards just outside the chairs
  const sx = Math.max(...seats.map((s) => Math.abs(s.x))) + Math.ceil(66 * SC) + 70, sy = Math.max(...seats.map((s) => Math.abs(s.y))) + Math.ceil(66 * SC) + 66;
  const cpFrom = clamp(p.closeFrom ?? 0), cpTo = p.close ? clamp(p.closeTo ?? 1) : cpFrom;
  const su = seg(t, 0, d);
  const cp = lerp(cpFrom, cpTo, lerp(su, smooth(su), 0.5));
  const Rx = lerp(640, sx, cp), Ry = lerp(405, sy, cp);
  const cx = W / 2, cy = H / 2 - 10; // room centre
  const L = cx - Rx, R = cx + Rx, T = cy - Ry, B = cy + Ry;
  const doorX = cx + Rx * 0.5, doorGap = 56;
  const doorA = 1 - seg(cp, 0.12, 0.8);
  const tone = mix(PM.line, PM.dim, 0.5);

  ctx.fillStyle = PM.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  applyCam(ctx, cam);
  // floor with a plan grid, lit by one bare bulb in the middle
  ctx.fillStyle = '#12141a';
  ctx.fillRect(L, T, R - L, B - T);
  ctx.save();
  ctx.beginPath();
  ctx.rect(L, T, R - L, B - T);
  ctx.clip();
  ctx.strokeStyle = 'rgba(141,144,153,0.07)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = cx - Math.floor((Rx + 60) / 60) * 60; x <= R; x += 60) { ctx.moveTo(x, T); ctx.lineTo(x, B); }
  for (let y = cy - Math.floor((Ry + 60) / 60) * 60; y <= B; y += 60) { ctx.moveTo(L, y); ctx.lineTo(R, y); }
  ctx.stroke();
  const bulb = 1 + 0.03 * Math.sin(t * 2.1) + 0.015 * Math.sin(t * 7.3);
  const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, 560 * bulb);
  bg.addColorStop(0, `rgba(255,214,170,${0.15 * bulb})`);
  bg.addColorStop(0.5, 'rgba(255,190,140,0.05)');
  bg.addColorStop(1, 'rgba(255,190,140,0)');
  ctx.fillStyle = bg;
  ctx.fillRect(L, T, R - L, B - T);
  ctx.restore();

  // walls (the door is a gap in the bottom wall that closes up)
  const wallCol = mix('#8d9099', '#c9674f', cp * 0.45);
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'butt';
  const wallPath = () => {
    ctx.beginPath();
    ctx.moveTo(doorX + doorGap, B + 8);
    ctx.lineTo(doorX + doorGap, B);
    ctx.lineTo(R, B);
    ctx.lineTo(R, T);
    ctx.lineTo(L, T);
    ctx.lineTo(L, B);
    ctx.lineTo(doorX - doorGap, B);
    ctx.lineTo(doorX - doorGap, B + 8);
  };
  wallPath();
  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 46;
  ctx.stroke();
  wallPath();
  ctx.strokeStyle = wallCol;
  ctx.lineWidth = 16;
  ctx.stroke();
  if (doorA < 1) { // the gap fills with wall
    ctx.globalAlpha = 1 - doorA;
    ctx.beginPath();
    ctx.moveTo(doorX - doorGap, B);
    ctx.lineTo(doorX + doorGap, B);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  if (doorA > 0.01) {
    ctx.globalAlpha = doorA;
    // door leaf opened a crack into the room + swing arc
    ctx.strokeStyle = '#d8d4cb';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(doorX - doorGap, B);
    ctx.lineTo(doorX - doorGap, B - doorGap * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(243,241,236,0.28)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 7]);
    ctx.beginPath();
    ctx.arc(doorX - doorGap, B, doorGap * 2, -Math.PI / 2, 0);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  // chairs + people
  const gazeOn = Boolean(p.gaze), gazeAt = p.gazeAt ?? 0.6;
  const lines = [];
  for (let off = 1; off < n; off++) for (let i = 0; i < n; i++) lines.push([i, (i + off) % n]);
  const lineStart = (k) => gazeAt + k * 0.38;
  const pos = seats.map((s) => ({ x: cx + s.x, y: cy + s.y }));
  seats.forEach((s, i) => {
    const back = Math.atan2(-s.y, -s.x) - Math.PI / 2; // local +y points at the centre
    armchair(ctx, pos[i].x, pos[i].y, back, tone);
    // facing: toward the latest gaze target of this person, else the centre
    let face = Math.atan2(cy - pos[i].y, cx - pos[i].x) - Math.PI / 2;
    if (gazeOn) {
      let last = -1;
      lines.forEach(([a], k) => { if (a === i && t >= lineStart(k)) last = k; });
      if (last >= 0) {
        const tgt = pos[lines[last][1]];
        const goal = Math.atan2(tgt.y - pos[i].y, tgt.x - pos[i].x) - Math.PI / 2;
        let prevGoal = face;
        const before = lines.map(([a], k) => [a, k]).filter(([a, k]) => a === i && k < last).pop();
        if (before) prevGoal = Math.atan2(pos[lines[before[1]][1]].y - pos[i].y, pos[lines[before[1]][1]].x - pos[i].x) - Math.PI / 2;
        let dA = goal - prevGoal;
        dA = Math.atan2(Math.sin(dA), Math.cos(dA));
        face = prevGoal + dA * ease.out(seg(t, lineStart(last), lineStart(last) + 0.35));
      }
    }
    personFromAbove(ctx, pos[i].x, pos[i].y, face, t, i);
  });

  // sight lines: thin accent lines person -> person, one by one; a pulse keeps running along finished lines
  if (gazeOn) {
    lines.forEach(([a, b], k) => {
      const grow = ease.inOut(seg(t, lineStart(k), lineStart(k) + 0.55));
      if (grow <= 0) return;
      const A = pos[a], Bp = pos[b];
      const dx = Bp.x - A.x, dy = Bp.y - A.y, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
      const nx = -uy * 7, ny = ux * 7;
      const x0 = A.x + ux * 42 + nx, y0 = A.y + uy * 42 + ny, x1 = Bp.x - ux * 42 + nx, y1 = Bp.y - uy * 42 + ny;
      const ex = lerp(x0, x1, grow), ey = lerp(y0, y1, grow);
      ctx.strokeStyle = rgba(PM.accent, 0.16);
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.strokeStyle = rgba(PM.accent, 0.9);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.fillStyle = PM.accent;
      ctx.beginPath();
      ctx.arc(ex, ey, grow < 1 ? 5 : 3, 0, TAU);
      ctx.fill();
      if (grow >= 1) {
        const f = ((t - lineStart(k)) / 2.4 + k * 0.17) % 1;
        ctx.fillStyle = 'rgba(255,200,170,0.85)';
        ctx.beginPath();
        ctx.arc(lerp(x0, x1, f), lerp(y0, y1, f), 3.2, 0, TAU);
        ctx.fill();
      }
    });
  }

  // captions
  if (p.labels?.length) {
    ctx.font = '700 20px Inter';
    ctx.textBaseline = 'alphabetic';
    p.labels.slice(0, n).forEach((txt, i) => {
      if (!txt) return;
      const la0 = p.labelAt ?? 0.3; // negative: already on screen (continuing shot)
      const a = ease.out(seg(t, la0 + i * 0.25, la0 + 0.6 + i * 0.25));
      const s = seats[i];
      const lx = pos[i].x, ly = pos[i].y + (s.y > 0 ? 130 : -120);
      ctx.fillStyle = rgba(PM.dim, a);
      spaced(ctx, txt.toUpperCase(), lx, ly + (1 - a) * 8, 3.5, 'center');
    });
  }
  ctx.restore();
}

// ===============================================================================================================
// 4. trolley: the trolley problem as a plan-view schematic (nothing is ever hit)
// ===============================================================================================================

const STAGES = ['tracks', 'people', 'approach', 'lever', 'rush'];
const SW = { x: 760, y: 540 }; // the switch
const TX0 = -240, TX1 = 2100;

function bezier(p0, p1, p2, p3, n) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, v = 1 - u;
    out.push({
      x: v * v * v * p0.x + 3 * v * v * u * p1.x + 3 * v * u * u * p2.x + u * u * u * p3.x,
      y: v * v * v * p0.y + 3 * v * v * u * p1.y + 3 * v * u * u * p2.y + u * u * u * p3.y,
    });
  }
  return out;
}

/** Polyline with arc length, both rails (offset +-13) and sleepers. */
function buildTrack(pts) {
  let s = 0;
  const P = pts.map((q, i) => {
    if (i) s += Math.hypot(q.x - pts[i - 1].x, q.y - pts[i - 1].y);
    return { x: q.x, y: q.y, s };
  });
  const norm = (i) => {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
    return { nx: -dy / l, ny: dx / l, tx: dx / l, ty: dy / l };
  };
  const N = P.map((_, i) => norm(i));
  const railA = P.map((q, i) => ({ x: q.x + N[i].nx * 17, y: q.y + N[i].ny * 17, s: q.s }));
  const railB = P.map((q, i) => ({ x: q.x - N[i].nx * 17, y: q.y - N[i].ny * 17, s: q.s }));
  const sleepers = [];
  let k = 0;
  for (let sl = 8; sl < s; sl += 27) {
    while (k < P.length - 2 && P[k + 1].s < sl) k++;
    const f = (sl - P[k].s) / ((P[k + 1].s - P[k].s) || 1);
    sleepers.push({ x: lerp(P[k].x, P[k + 1].x, f), y: lerp(P[k].y, P[k + 1].y, f), nx: N[k].nx, ny: N[k].ny, s: sl });
  }
  return { P, len: s, railA, railB, sleepers };
}

const straight = (x0, x1, y) => {
  const o = [];
  for (let x = x0; x <= x1; x += 20) o.push({ x, y });
  return o;
};
const MAIN_PTS = straight(TX0, SW.x, SW.y);
const UP_PTS = [...bezier(SW, { x: 900, y: 540 }, { x: 960, y: 330 }, { x: 1100, y: 330 }, 30), ...straight(1120, TX1, 330)];
const DOWN_PTS = [...bezier(SW, { x: 900, y: 540 }, { x: 960, y: 750 }, { x: 1100, y: 750 }, 30), ...straight(1120, TX1, 750)];
const TRACKS = {
  main: buildTrack(MAIN_PTS),
  five: buildTrack(UP_PTS),
  one: buildTrack(DOWN_PTS),
  pathFive: buildTrack([...MAIN_PTS, ...UP_PTS.slice(1)]),
  pathOne: buildTrack([...MAIN_PTS, ...DOWN_PTS.slice(1)]),
};
const MAIN_LEN = TRACKS.main.len;
const FIVE_X = [0, 1, 2, 3, 4].map((i) => 1440 + i * 56), ONE_X = 1570;

/** Position and heading at arc length s (extrapolates straight before the start). */
function pathAt(tr, s) {
  const P = tr.P;
  if (s <= 0) return { x: P[0].x + s, y: P[0].y, a: 0 };
  let lo = 0, hi = P.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (P[m].s <= s) lo = m; else hi = m;
  }
  const f = clamp((s - P[lo].s) / ((P[hi].s - P[lo].s) || 1), 0, 1);
  return { x: lerp(P[lo].x, P[hi].x, f), y: lerp(P[lo].y, P[hi].y, f), a: Math.atan2(P[hi].y - P[lo].y, P[hi].x - P[lo].x) };
}
const sAtX = (tr, x) => tr.P.find((q) => q.x >= x)?.s ?? tr.len;

function strokePart(ctx, arr, upto) {
  ctx.beginPath();
  ctx.moveTo(arr[0].x, arr[0].y);
  for (let i = 1; i < arr.length; i++) {
    if (arr[i].s > upto) {
      const f = (upto - arr[i - 1].s) / ((arr[i].s - arr[i - 1].s) || 1);
      if (f > 0) ctx.lineTo(lerp(arr[i - 1].x, arr[i].x, f), lerp(arr[i - 1].y, arr[i].y, f));
      break;
    }
    ctx.lineTo(arr[i].x, arr[i].y);
  }
  ctx.stroke();
}

/** One track: sleepers, two rails, an accent wash when lit. `from` skips the part shared with the main track. */
function drawTrack(ctx, tr, reveal, lit, fade, offs = 0) {
  const sleeper = mix('#353942', '#7c3b2d', lit), rail = mix('#6b707b', PM.accent, lit);
  ctx.globalAlpha = fade;
  if (lit > 0.01) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = rgba(PM.accent, 0.09 * lit);
    ctx.lineWidth = 70;
    strokePart(ctx, tr.P, reveal);
  }
  ctx.strokeStyle = sleeper;
  ctx.lineWidth = 6.5;
  ctx.lineCap = 'butt';
  for (const sl of tr.sleepers) {
    const a = clamp((reveal - sl.s) / 60);
    if (a <= 0) continue;
    ctx.globalAlpha = fade * a;
    ctx.beginPath();
    ctx.moveTo(sl.x - sl.nx * 31, sl.y - sl.ny * 31);
    ctx.lineTo(sl.x + sl.nx * 31, sl.y + sl.ny * 31);
    ctx.stroke();
  }
  ctx.globalAlpha = fade;
  ctx.strokeStyle = rail;
  ctx.lineWidth = 5.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  strokePart(ctx, tr.railA, reveal);
  strokePart(ctx, tr.railB, reveal);
  ctx.globalAlpha = 1;
}

/** A person lying across the rails, seen from above: capsule body + head. */
function tiedFigure(ctx, x, y, scale, lit, t, seed) {
  if (scale <= 0.01) return;
  const br = 1 + 0.03 * Math.sin(t * 2.2 + seed * 1.7);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale * br * 1.5, scale * br * 1.5);
  ctx.fillStyle = mix('#9a9ea8', '#f3f1ec', 0.5 + 0.5 * lit);
  roundRectPath(ctx, -8, -16, 16, 38, 8);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, -26, 10, 0, TAU);
  ctx.fillStyle = mix('#b4b7bf', '#ffffff', 0.4 + 0.6 * lit);
  ctx.fill();
  ctx.restore();
}

function trolleyBody(ctx, x, y, a, t, lamp) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.scale(1.35, 1.35);
  // headlight cone
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createLinearGradient(90, 0, 330, 0);
  g.addColorStop(0, `rgba(255,214,150,${0.30 * lamp})`);
  g.addColorStop(1, 'rgba(255,214,150,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(88, -14);
  ctx.lineTo(330, -78);
  ctx.lineTo(330, 78);
  ctx.lineTo(88, 14);
  ctx.closePath();
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  roundRectPath(ctx, -88, -28, 184, 72, 18);
  ctx.fill();
  const bg = ctx.createLinearGradient(0, -34, 0, 34);
  bg.addColorStop(0, '#f3f1ec');
  bg.addColorStop(1, '#c9c5bc');
  ctx.fillStyle = bg;
  roundRectPath(ctx, -90, -34, 180, 68, 18);
  ctx.fill();
  ctx.fillStyle = PM.accent; // the one warm stripe
  ctx.fillRect(-90, -5, 180, 10);
  ctx.fillStyle = '#2a2d34';
  for (let i = 0; i < 4; i++) {
    roundRectPath(ctx, -62 + i * 34, -26, 24, 15, 3);
    ctx.fill();
    roundRectPath(ctx, -62 + i * 34, 11, 24, 15, 3);
    ctx.fill();
  }
  ctx.fillStyle = `rgba(255,236,190,${0.6 + 0.4 * lamp})`;
  roundRectPath(ctx, 82, -24, 7, 12, 3);
  ctx.fill();
  roundRectPath(ctx, 82, 12, 7, 12, 3);
  ctx.fill();
  ctx.restore();
}

function trolley(ctx, t, d, p) {
  const stage = p.stage ?? 'tracks';
  const si = STAGES.indexOf(stage);
  if (si < 0) throw new Error(`trolley: unknown stage "${stage}" (known: ${STAGES.join(', ')})`);
  // camera: each stage ends where the next begins, so consecutive stage shots join without a jump
  const stageCam = (k) => ({ z: 1 + 0.035 * k, x: 0.5 + 0.006 * k, y: 0.5 - 0.004 * k });
  const rushTo = p.highlight === 'one' ? { z: 1.2, x: 0.57, y: 0.56 } : { z: 1.2, x: 0.58, y: 0.44 };
  const cam = camState(t, d, p, { from: stageCam(si), to: si === 4 ? rushTo : stageCam(si + 1) });

  // --- trolley route and shake (rush)
  const route = p.highlight === 'one' ? TRACKS.pathOne : TRACKS.pathFive;
  const sSlow = 760; // where the approach ends (x = 520)
  let shake = 0, trolleyS = null, lamp = 0.8, speed = 0;
  if (si === 2) {
    const u = seg(t, 0, d * 0.97);
    trolleyS = lerp(-100, sSlow, ease.out(u));
    speed = (1 - u) * (1 - u);
  } else if (si === 3) {
    trolleyS = sSlow;
  } else if (si === 4) {
    const sStop = sAtX(route, (p.highlight === 'one' ? ONE_X : FIVE_X[0]) - 36 - 80 - 122);
    const tHold = d - clamp(0.28 * d, 0.8, 1.6);
    const u = seg(t, 0, tHold);
    trolleyS = lerp(sSlow, sStop, u ** 2.3);
    speed = t < tHold ? u ** 1.3 : 0;
    shake = speed * 7 * (1 - seg(t, tHold, tHold + 0.12));
    lamp = 1 + 0.15 * Math.sin(t * 17);
  }

  // --- highlight state: which branch is lit
  let hlFive = 0, hlOne = 0, lever = 0; // lever -1 = five side, +1 = one side
  if (si === 3 && !p.highlight) {
    const per = 2.8; // the swing settles back on the default (five) course in the last 0.6 s so a following `rush` starts consistent
    const s = lerp(-Math.cos((t / per) * TAU), -1, smooth(seg(t, d - 0.6, d)));
    lever = s;
    hlFive = smooth(clamp(0.5 - s * 0.9));
    hlOne = 1 - hlFive;
  } else if (p.highlight || si === 4) {
    const one = p.highlight === 'one';
    lever = (one ? 1 : -1) + Math.sin(t * 5) * 0.015;
    hlFive = one ? 0 : 1;
    hlOne = one ? 1 : 0;
    if (si === 3) { lever = lerp(-1, lever, ease.out(seg(t, 0, 0.5))); } // from the default course
  }
  if (si === 3) { const f = smooth(seg(t, 0, 0.45)); hlFive *= f; hlOne *= f; } // the lit branch fades in with the lever
  const anyLit = hlFive > 0.01 || hlOne > 0.01;

  ctx.fillStyle = PM.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  if (shake > 0) ctx.translate(Math.sin(t * 61) * shake + Math.sin(t * 37 + 1) * shake * 0.6, Math.sin(t * 53 + 2) * shake * 0.8);
  applyCam(ctx, cam);
  // faint ground plan grid
  ctx.strokeStyle = 'rgba(141,144,153,0.05)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = -120; x < W + 160; x += 80) { ctx.moveTo(x, -80); ctx.lineTo(x, H + 80); }
  for (let y = -80; y < H + 120; y += 80) { ctx.moveTo(-120, y); ctx.lineTo(W + 120, y); }
  ctx.stroke();

  // --- tracks draw in during the first stage, drawn in full afterwards
  const mainReveal = si === 0 ? MAIN_LEN * ease.out(seg(t, 0, Math.min(1.4, d * 0.5))) : Infinity;
  const brReveal = (len) => (si === 0 ? len * ease.out(seg(t, Math.min(0.8, d * 0.3), Math.min(2.4, d * 0.9))) : Infinity);
  const dimOther = anyLit ? 0.5 : 1;
  drawTrack(ctx, TRACKS.main, mainReveal, 0, 1);
  drawTrack(ctx, TRACKS.five, brReveal(TRACKS.five.len), hlFive, anyLit && hlFive < 0.5 ? lerp(1, dimOther, 1 - hlFive * 2) : 1);
  drawTrack(ctx, TRACKS.one, brReveal(TRACKS.one.len), hlOne, anyLit && hlOne < 0.5 ? lerp(1, dimOther, 1 - hlOne * 2) : 1);
  if (si > 0 || t > 1.0) { // the switch point
    ctx.fillStyle = mix('#6b707b', PM.accent, Math.max(hlFive, hlOne) * 0.8);
    ctx.beginPath();
    ctx.arc(SW.x, SW.y, 9, 0, TAU);
    ctx.fill();
  }

  // --- people
  if (si >= 1) {
    const step = si === 1 ? Math.min(0.28, (d * 0.55) / 6) : 0;
    const start = si === 1 ? 0.3 : -99;
    const popAt = (k) => (si === 1 ? ease.outBack(seg(t, start + k * step, start + k * step + 0.45)) : 1);
    // glow under a lit group
    for (const [lit, gx, gy, gr] of [[hlFive, 1554, 330, 150], [hlOne, ONE_X, 750, 70]]) {
      if (lit < 0.02) continue;
      const pulse = si === 4 ? 0.8 + 0.2 * Math.sin(t * 5) : 1;
      const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
      g.addColorStop(0, rgba(PM.accent, 0.2 * lit * pulse));
      g.addColorStop(1, rgba(PM.accent, 0));
      ctx.fillStyle = g;
      ctx.fillRect(gx - gr, gy - gr, gr * 2, gr * 2);
    }
    FIVE_X.forEach((x, i) => tiedFigure(ctx, x, 330, popAt(i), hlFive, t, i));
    tiedFigure(ctx, ONE_X, 750, popAt(5), hlOne, t, 9);
    if (p.labels) {
      const la = si === 1 ? ease.out(seg(t, start + 6 * step + 0.2, start + 6 * step + 0.8)) : 1;
      ctx.font = '700 22px Inter';
      ctx.textBaseline = 'alphabetic';
      if (p.labels.five) { ctx.fillStyle = mix(PM.dim, PM.ink, hlFive); ctx.globalAlpha = la; spaced(ctx, p.labels.five.toUpperCase(), 1554, 262 - (1 - la) * 10, 3.5, 'center'); }
      if (p.labels.one) { ctx.fillStyle = mix(PM.dim, PM.ink, hlOne); ctx.globalAlpha = la; spaced(ctx, p.labels.one.toUpperCase(), ONE_X, 828 + (1 - la) * 10, 3.5, 'center'); }
      ctx.globalAlpha = 1;
    }
  }

  // --- lever beside the switch
  if (si >= 3) {
    const la = si === 3 ? ease.outBack(seg(t, 0, 0.55)) : 1;
    const bx = 690, by = 440;
    ctx.save();
    ctx.translate(bx, by);
    ctx.scale(la, la);
    ctx.strokeStyle = 'rgba(141,144,153,0.35)'; // linkage to the switch
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 6]);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(SW.x - bx, SW.y - by);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#20232a';
    roundRectPath(ctx, -34, -22, 68, 44, 10);
    ctx.fill();
    ctx.strokeStyle = '#4a4e58';
    ctx.lineWidth = 2;
    ctx.stroke();
    const ang = lever * 0.5;
    ctx.strokeStyle = '#d7d3ca';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.sin(ang) * 76, -Math.cos(ang) * 76);
    ctx.stroke();
    ctx.fillStyle = mix('#f3f1ec', PM.accent, Math.max(hlFive, hlOne));
    ctx.beginPath();
    ctx.arc(Math.sin(ang) * 76, -Math.cos(ang) * 76, 13, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // --- the trolley
  if (trolleyS !== null) {
    const q = pathAt(route, trolleyS);
    const idle = si === 3 ? Math.sin(t * 11) * 0.6 : 0;
    trolleyBody(ctx, q.x, q.y + idle + Math.sin(trolleyS * 0.09) * 0.7 * speed, q.a, t, lamp);
  }
  ctx.restore();
}

// ===============================================================================================================
// 5. ledger: points ledger page
// ===============================================================================================================

const PAPER = { x0: 240, x1: 1680 };
const LG = { rowTop: 204, rowH: 72, rowBottom: 948, textX: 432, ptsX: 1620, red: '#9b3d4a' };
const fmtPts = (v, signed) => {
  const s = Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
  return (v < 0 ? '\u2212' : signed ? '+' : '') + s;
};

function ledger(ctx, t, d, p) {
  const items = p.items ?? [];
  const rate = p.rate ?? 1.2;
  const done = clamp(p.done ?? 0, 0, items.length);
  const nVis = Math.floor((LG.rowBottom - LG.rowTop) / LG.rowH);
  const st = items.map((_, r) => (r < done ? -99 : 0.5 + (r - done) / rate));
  const cam = camState(t, d, p, { dz: 0.04, to: { y: 0.52 } });
  // rows that have scrolled in so far
  let scroll = 0;
  for (let r = nVis; r < items.length; r++) scroll += smooth(seg(t, st[r], st[r] + 0.4));
  // running total
  let total = 0;
  items.forEach((it, r) => { total += it.pts * (r < done ? 1 : smooth(seg(t, st[r] + 0.2, st[r] + 0.65))); });

  ctx.fillStyle = PM.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  applyCam(ctx, cam);
  // paper
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = '#ece8dd';
  ctx.fillRect(PAPER.x0, -300, PAPER.x1 - PAPER.x0, H + 600);
  ctx.restore();
  const pg = ctx.createLinearGradient(PAPER.x0, 0, PAPER.x1, 0);
  pg.addColorStop(0, 'rgba(120,100,60,0.10)');
  pg.addColorStop(0.08, 'rgba(120,100,60,0)');
  pg.addColorStop(0.92, 'rgba(120,100,60,0)');
  pg.addColorStop(1, 'rgba(120,100,60,0.10)');
  ctx.fillStyle = pg;
  ctx.fillRect(PAPER.x0, -300, PAPER.x1 - PAPER.x0, H + 600);

  // rows area (clipped under the pinned header)
  ctx.save();
  ctx.beginPath();
  ctx.rect(PAPER.x0, LG.rowTop, PAPER.x1 - PAPER.x0, LG.rowBottom - LG.rowTop + 20);
  ctx.clip();
  const off = (scroll % 1) * LG.rowH;
  ctx.strokeStyle = 'rgba(80,105,150,0.30)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let k = 0; k <= nVis + 2; k++) {
    const y = LG.rowTop + k * LG.rowH - off + LG.rowH * 0.9;
    ctx.moveTo(PAPER.x0, y);
    ctx.lineTo(PAPER.x1, y);
  }
  ctx.stroke();
  ctx.textBaseline = 'alphabetic';
  items.forEach((it, r) => {
    const age = t - st[r];
    if (age < 0) return;
    const y = LG.rowTop + (r - scroll) * LG.rowH + LG.rowH * 0.7;
    if (y < LG.rowTop - 20 || y > LG.rowBottom + 80) return;
    const neg = it.pts < 0, col = neg ? LG.red : PM.accent;
    if (age < 1.2) { // fresh-ink highlight
      ctx.fillStyle = rgba(neg ? '#9b3d4a' : '#ffb347', 0.14 * (1 - age / 1.2));
      ctx.fillRect(PAPER.x0 + 130, y - LG.rowH * 0.7 + 8, PAPER.x1 - PAPER.x0 - 150, LG.rowH - 12);
    }
    ctx.font = `400 37px ${MONO}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#1d1f24';
    const shown = it.text.slice(0, clamp(Math.floor(age * 48), 0, it.text.length));
    let txt = shown;
    while (txt.length > 1 && ctx.measureText(txt).width > LG.ptsX - 220 - LG.textX) txt = txt.slice(0, -2) + '…';
    ctx.fillText(txt, LG.textX, y);
    if (age < it.text.length / 48 + 0.35 && Math.floor(age * 6) % 2 === 0) { // cursor block
      ctx.fillStyle = '#1d1f24';
      ctx.fillRect(LG.textX + ctx.measureText(txt).width + 3, y - 30, 17, 35);
    }
    const ps = fmtPts(it.pts, true);
    const pa = age - it.text.length / 48 * 0.5;
    if (pa > 0) {
      ctx.font = `bold 42px ${MONO}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = col;
      ctx.fillText(ps.slice(0, clamp(Math.floor(pa * 20) + 1, 0, ps.length)), LG.ptsX, y);
    }
  });
  ctx.textAlign = 'left';
  const fade = ctx.createLinearGradient(0, LG.rowTop, 0, LG.rowTop + 56);
  fade.addColorStop(0, '#ece8dd');
  fade.addColorStop(1, 'rgba(236,232,221,0)');
  ctx.fillStyle = fade;
  ctx.globalAlpha = clamp(scroll * 1.5);
  ctx.fillRect(PAPER.x0, LG.rowTop, PAPER.x1 - PAPER.x0, 56);
  ctx.globalAlpha = 1;
  ctx.restore();

  // margin rules
  ctx.fillStyle = 'rgba(190,80,80,0.38)';
  ctx.fillRect(PAPER.x0 + 140, -300, 2.5, H + 600);
  ctx.fillRect(PAPER.x0 + 147, -300, 1.5, H + 600);
  ctx.fillStyle = 'rgba(80,105,150,0.30)';
  ctx.fillRect(PAPER.x1 - 190, -300, 1.5, H + 600);

  // header: title, double rule, running total
  ctx.fillStyle = '#ece8dd';
  ctx.fillRect(PAPER.x0, -300, PAPER.x1 - PAPER.x0, 300 + 168);
  ctx.fillStyle = 'rgba(190,80,80,0.38)';
  ctx.fillRect(PAPER.x0 + 140, 40, 2.5, 128);
  ctx.fillRect(PAPER.x0 + 147, 40, 1.5, 128);
  ctx.fillStyle = 'rgba(80,105,150,0.30)';
  ctx.fillRect(PAPER.x1 - 190, 40, 1.5, 128);
  if (p.title) {
    ctx.font = `bold 46px ${MONO}`;
    ctx.fillStyle = '#1d1f24';
    const ta = done > 0 ? 1 : ease.out(seg(t, 0.05, 0.55));
    ctx.globalAlpha = ta;
    let title = p.title.toUpperCase();
    const maxW = p.total ? 790 : 1000;
    while (title.length > 1 && ctx.measureText(title).width > maxW) title = title.slice(0, -2) + '…';
    ctx.fillText(title, LG.textX, 118);
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = '#1d1f24';
  ctx.fillRect(PAPER.x0 + 60, 148, PAPER.x1 - PAPER.x0 - 120, 3);
  ctx.fillRect(PAPER.x0 + 60, 156, PAPER.x1 - PAPER.x0 - 120, 1.5);
  if (p.total) {
    const v = Math.round(total);
    ctx.textAlign = 'right';
    ctx.font = `700 22px ${MONO}`;
    ctx.fillStyle = 'rgba(29,31,36,0.55)';
    spaced(ctx, 'TOTAL', LG.ptsX, 76, 4, 'right');
    ctx.font = `bold 70px ${MONO}`;
    ctx.fillStyle = v < 0 ? LG.red : PM.accent;
    ctx.fillText(fmtPts(v, false), LG.ptsX, 132);
    ctx.textAlign = 'left';
  }
  // goal bar: a thin progress line that never gets there
  if (p.goal) {
    const ga = done > 0 ? 1 : ease.out(seg(t, 0.4, 1.0));
    const bx0 = LG.textX, bx1 = LG.ptsX, by = 1006;
    const frac = clamp(total / p.goal.value, 0, 0.97);
    ctx.globalAlpha = ga;
    ctx.font = `700 22px ${MONO}`;
    ctx.fillStyle = 'rgba(29,31,36,0.6)';
    spaced(ctx, `GOAL  ${p.goal.label ?? ''}`.toUpperCase(), bx0, by - 18, 3);
    ctx.textAlign = 'right';
    ctx.fillText(p.goal.value.toLocaleString('en-US'), bx1, by - 18);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(29,31,36,0.14)';
    ctx.fillRect(bx0, by, bx1 - bx0, 8);
    ctx.fillStyle = PM.accent;
    ctx.fillRect(bx0, by, (bx1 - bx0) * frac, 8);
    ctx.fillStyle = '#1d1f24';
    ctx.fillRect(bx1 - 2, by - 6, 3, 20);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

// ===============================================================================================================
// 6. door: a single closed door glowing at its edges in the dark
// ===============================================================================================================

const DOOR = { cx: 960, base: 830, w: 300, h: 560, frame: 22 };
let woodLayers = null;

/** Add one conifer (trunk + 7 triangle tiers) to a path. */
function conifer(path, x, base, h, w) {
  path.rect(x - w * 0.04, base - h * 0.12, w * 0.08, h * 0.12 + 40);
  const tiers = 7;
  for (let k = 0; k < tiers; k++) {
    const f0 = k / tiers, f1 = (k + 1.6) / tiers;
    const y1 = base - h * (0.1 + 0.9 * f0), y0 = base - h * (0.1 + 0.9 * Math.min(1, f1));
    const half = w * 0.5 * (1 - f0 * 0.88);
    path.moveTo(x - half, y1);
    path.lineTo(x, y0);
    path.lineTo(x + half, y1);
    path.closePath();
  }
}

/** Tree silhouettes in three depth layers (one Path2D each, filled per frame), with a clearing in the middle. */
function woods() {
  if (woodLayers) return woodLayers;
  const layers = [
    { color: '#111a22', n: 30, hMin: 380, hMax: 640, wMin: 90, wMax: 150, base: [800, 840], clear: 260 },
    { color: '#0b1218', n: 17, hMin: 520, hMax: 860, wMin: 150, wMax: 240, base: [830, 880], clear: 380 },
    { color: '#060a0e', n: 9, hMin: 800, hMax: 1200, wMin: 230, wMax: 360, base: [900, 980], clear: 520 },
  ];
  woodLayers = layers.map((L, li) => {
    const r = rng(900 + li);
    const path = new Path2D();
    for (let i = 0; i < L.n; i++) {
      let x = -200 + (i + 0.5) * ((W + 400) / L.n) + (r() - 0.5) * 70;
      if (Math.abs(x - DOOR.cx) < L.clear) x = x < DOOR.cx ? DOOR.cx - L.clear - r() * 120 : DOOR.cx + L.clear + r() * 120;
      conifer(path, x, L.base[0] + r() * (L.base[1] - L.base[0]), L.hMin + r() * (L.hMax - L.hMin), L.wMin + r() * (L.wMax - L.wMin));
    }
    return { color: L.color, path };
  });
  return woodLayers;
}

function benchLayer(ctx, L) {
  // the bench seen from behind-ish: backrest slats, seat edge, legs; rim-lit by the door
  const cx = DOOR.cx, y = 930, w = 560;
  ctx.fillStyle = '#050607';
  roundRectPath(ctx, cx - w / 2 + 14, y - 96, 14, 150, 4); // back posts
  ctx.fill();
  roundRectPath(ctx, cx + w / 2 - 28, y - 96, 14, 150, 4);
  ctx.fill();
  ctx.fillRect(cx - w / 2, y - 100, w, 20); // backrest slats
  ctx.fillRect(cx - w / 2, y - 62, w, 20);
  ctx.fillRect(cx - w / 2 - 10, y - 12, w + 20, 22); // seat
  ctx.fillRect(cx - w / 2 + 20, y + 10, 16, 80); // legs
  ctx.fillRect(cx + w / 2 - 36, y + 10, 16, 80);
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = `rgba(255,214,160,${0.1 + 0.22 * L})`;
  ctx.fillRect(cx - w / 2, y - 101, w, 2.5);
  ctx.fillRect(cx - w / 2, y - 63, w, 2.5);
  ctx.fillRect(cx - w / 2 - 10, y - 13, w + 20, 2.5);
  ctx.globalCompositeOperation = 'source-over';
}

function door(ctx, t, d, p) {
  const [l0, l1] = p.light ?? [0.3, 0.7];
  const growAt = p.growAt ?? 0;
  const L0 = lerp(l0, l1, ease.inOut(seg(t, growAt, d)));
  const flick = 1 + 0.025 * Math.sin(t * 5.3) + 0.018 * Math.sin(t * 13.1 + 1);
  const L = clamp(L0 * flick);
  const cam = camState(t, d, p, { dz: 0.08 });
  const { cx, base, w, h, frame } = DOOR;
  const top = base - h, x0 = cx - w / 2, x1 = cx + w / 2;
  const warm = (a) => `rgba(255,226,176,${clamp(a)})`;

  ctx.fillStyle = '#050608';
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  if (p.woods) { // night sky behind the trees
    const sky = ctx.createLinearGradient(0, 0, 0, 900);
    sky.addColorStop(0, '#070b10');
    sky.addColorStop(1, '#121b24');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    const W3 = woods();
    [[0, 0.35], [1, 0.7]].forEach(([li, k]) => {
      ctx.save();
      applyCam(ctx, cam, k);
      ctx.fillStyle = W3[li].color;
      ctx.fill(W3[li].path);
      ctx.restore();
    });
  }
  applyCam(ctx, cam);

  // ground / wall behind the door
  const gy = ctx.createLinearGradient(0, base - 20, 0, H + 200);
  gy.addColorStop(0, p.woods ? '#0a1014' : '#0b0c0f');
  gy.addColorStop(1, '#040506');
  ctx.fillStyle = gy;
  ctx.fillRect(-300, base - 4, W + 600, H + 400 - base);
  if (!p.woods) {
    const wg = ctx.createLinearGradient(0, -200, 0, base);
    wg.addColorStop(0, '#08090b');
    wg.addColorStop(1, '#0e1014');
    ctx.fillStyle = wg;
    ctx.fillRect(-300, -200, W + 600, base + 204);
  }

  // halo of light on the air / wall around the door
  ctx.globalCompositeOperation = 'lighter';
  const hr = 380 + 520 * L;
  const hg = ctx.createRadialGradient(cx, top + h * 0.5, 40, cx, top + h * 0.5, hr);
  hg.addColorStop(0, warm(0.20 * L));
  hg.addColorStop(0.35, warm(0.08 * L));
  hg.addColorStop(1, warm(0));
  ctx.fillStyle = hg;
  const hy0 = Math.max(top + h * 0.5 - hr, -300), hy1 = Math.min(top + h * 0.5 + hr, H + 300);
  ctx.fillRect(cx - hr, hy0, hr * 2, hy1 - hy0);
  ctx.globalCompositeOperation = 'source-over';

  // frame (free-standing in the woods)
  const fcol = p.woods ? '#171310' : '#15120f';
  ctx.fillStyle = fcol;
  ctx.fillRect(x0 - frame, top - frame, w + frame * 2, h + frame);
  // the light behind the leaf: visible only through the gaps
  const gap = 3 + 3 * L;
  const lg = ctx.createLinearGradient(0, top, 0, base);
  lg.addColorStop(0, `rgba(255,226,176,${0.4 + 0.45 * L})`);
  lg.addColorStop(1, `rgba(255,200,130,${0.35 + 0.5 * L})`);
  ctx.fillStyle = lg;
  ctx.fillRect(x0 - gap, top - gap, w + gap * 2, h + gap);
  // leaf
  ctx.fillStyle = '#18130f';
  ctx.fillRect(x0 + 1, top + 1, w - 2, h - 2);
  const lf = ctx.createLinearGradient(x0, 0, x1, 0);
  lf.addColorStop(0, warm(0.10 * L));
  lf.addColorStop(0.12, warm(0));
  lf.addColorStop(0.88, warm(0));
  lf.addColorStop(1, warm(0.10 * L));
  ctx.fillStyle = lf;
  ctx.fillRect(x0 + 1, top + 1, w - 2, h - 2);
  // recessed panels
  ctx.strokeStyle = warm(0.05 + 0.09 * L);
  ctx.lineWidth = 2;
  for (const [px, py, pw, ph] of [[x0 + 36, top + 40, w - 72, 190], [x0 + 36, top + 262, w - 72, 250]]) {
    ctx.strokeRect(px, py, pw, ph);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.strokeRect(px + 3, py + 3, pw - 6, ph - 6);
    ctx.strokeStyle = warm(0.05 + 0.09 * L);
  }
  // knob + keyhole glint
  ctx.fillStyle = '#6f5f45';
  ctx.beginPath();
  ctx.arc(x1 - 38, top + h * 0.52, 11, 0, TAU);
  ctx.fill();
  ctx.fillStyle = warm(0.35 + 0.5 * L);
  ctx.beginPath();
  ctx.arc(x1 - 41, top + h * 0.52 - 3, 3.5, 0, TAU);
  ctx.fill();
  // bloom: the light leaking round the edge, wider as it grows
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineJoin = 'round';
  for (const [lw, a] of [[10 + 170 * L, 0.05], [8 + 86 * L, 0.09], [6 + 40 * L, 0.16], [4 + 12 * L, 0.26]]) {
    ctx.strokeStyle = warm(a * (0.4 + L));
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(x0 - gap, base + 4);
    ctx.lineTo(x0 - gap, top - gap);
    ctx.lineTo(x1 + gap, top - gap);
    ctx.lineTo(x1 + gap, base + 4);
    ctx.stroke();
  }
  // light spilling under the door onto the ground, a wide soft wedge
  const sw = 120 + 260 * L;
  const sg = ctx.createLinearGradient(0, base, 0, base + 260 + 160 * L);
  sg.addColorStop(0, warm(0.45 * L));
  sg.addColorStop(1, warm(0));
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.moveTo(x0 - 6, base);
  ctx.lineTo(x1 + 6, base);
  ctx.lineTo(x1 + sw, base + 260 + 160 * L);
  ctx.lineTo(x0 - sw, base + 260 + 160 * L);
  ctx.closePath();
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';

  // fog (woods): wide soft bands drifting sideways
  if (p.woods) {
    for (let i = 0; i < 4; i++) {
      const speed = (i % 2 ? 1 : -1) * (7 + i * 2.2), y = base - 120 + i * 44, sc = 3 + (i % 3);
      const px = ((W * (i / 5.3) + t * speed) % (W + 1400)) - 500;
      ctx.save();
      applyCam(ctx, cam, 0.8 + i * 0.1);
      ctx.translate(px, y);
      ctx.scale(sc, 1);
      const fg = ctx.createRadialGradient(0, 0, 0, 0, 0, 220);
      fg.addColorStop(0, `rgba(160,185,205,${0.10 + 0.05 * L})`);
      fg.addColorStop(1, 'rgba(160,185,205,0)');
      ctx.fillStyle = fg;
      ctx.fillRect(-220, -220, 440, 440);
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'lighter';
    const fl = ctx.createRadialGradient(cx, base - 40, 20, cx, base - 40, 560);
    fl.addColorStop(0, warm(0.10 * L));
    fl.addColorStop(1, warm(0));
    ctx.fillStyle = fl;
    ctx.fillRect(cx - 560, base - 600, 1120, 1120);
    ctx.globalCompositeOperation = 'source-over';
  }

  // dust floating in the light
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 130; i++) {
    const h1 = hash(i * 11 + 3), h2 = hash(i * 23 + 5), h3 = hash(i * 37 + 9), h4 = hash(i * 53 + 2);
    const px = cx + (h1 - 0.5) * 1300 + Math.sin(t * (0.25 + h3 * 0.4) + i) * 26;
    const py = ((top - 300 + h2 * 1000 - t * (6 + h4 * 12)) % 1000 + 1000) % 1000 + top - 300;
    const dist = Math.hypot((px - cx) / 560, (py - (top + h * 0.5)) / 520);
    const a = clamp(1 - dist) * (0.3 + 0.7 * L) * (0.45 + 0.55 * Math.sin(t * (0.8 + h3) + i * 2.3) ** 2);
    if (a < 0.02) continue;
    ctx.fillStyle = warm(0.85 * a);
    ctx.beginPath();
    ctx.arc(px, py, 1 + h4 * 2.2, 0, TAU);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();

  if (p.bench) {
    ctx.save();
    applyCam(ctx, cam, 1.7);
    benchLayer(ctx, L);
    ctx.restore();
  }
  if (p.woods) { // nearest trees frame the clearing, pushed past the camera
    ctx.save();
    applyCam(ctx, cam, 2.2);
    ctx.fillStyle = woods()[2].color;
    ctx.fill(woods()[2].path);
    ctx.restore();
  }
}

export const SCENE_SHOT_TYPES = { welcomeWall, chalkboard, gazeRoom, trolley, ledger, door };
