// Hand-inked drawing primitives of the toon engine, in frame pixels (callers transform rig polylines first):
//   boil(pts, closed, amp, seed)  smooth outline jitter along the normal (re-seeded per boil tick = line boil)
//   inkShape(ctx, polys, style)   ring outline (tapering, weight varying with light) under a slightly misregistered
//                                 flat fill, optional cel-shadow crescent / explicit shadow shapes
//   inkLine(ctx, poly, style)     open tapered brush stroke (details: pocket seams, brows, nose lines)
// Strokes are unions of consistently wound quads (+ round joints), filled nonzero: no gaps, no holes, any width profile.
import { Path2D } from '@napi-rs/canvas';
import { clamp } from '../../lib/util.js';

export const INK = '#2b1d18';

// ---------- noise ----------
function hash(i, seed) {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(seed + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return ((h >>> 0) / 4294967296) * 2 - 1;
}
/** Smooth value noise -1..1 at u; with `period` (integer lattice cells) it wraps (closed outlines have no seam). */
export function noise1(u, seed, period = 0) {
  const i = Math.floor(u), f = u - i, s = f * f * (3 - 2 * f);
  const a = period ? ((i % period) + period) % period : i, b = period ? (a + 1) % period : i + 1;
  return hash(a, seed) * (1 - s) + hash(b, seed) * s;
}
export const strSeed = (str) => {
  let h = 2166136261;
  for (let k = 0; k < str.length; k++) h = Math.imul(h ^ str.charCodeAt(k), 16777619);
  return h >>> 0;
};

// ---------- geometry ----------
/** Cumulative arc length per point. */
function arcLengths(pts, closed) {
  const n = pts.length / 2, s = new Float64Array(n + 1);
  for (let k = 1; k <= n; k++) {
    if (k === n && !closed) { s[k] = s[k - 1]; break; }
    const j = k % n;
    s[k] = s[k - 1] + Math.hypot(pts[2 * j] - pts[2 * k - 2], pts[2 * j + 1] - pts[2 * k - 1]);
  }
  return s;
}

/** Unit normals per point (left of travel), averaged over the neighbouring segments. */
function normals(pts, closed) {
  const n = pts.length / 2, out = new Float64Array(2 * n);
  for (let k = 0; k < n; k++) {
    const p = closed ? (k - 1 + n) % n : Math.max(0, k - 1), q = closed ? (k + 1) % n : Math.min(n - 1, k + 1);
    let dx = pts[2 * q] - pts[2 * p], dy = pts[2 * q + 1] - pts[2 * p + 1];
    const l = Math.hypot(dx, dy) || 1;
    dx /= l; dy /= l;
    out[2 * k] = dy; out[2 * k + 1] = -dx;
  }
  return out;
}

/** Signed area (positive = clockwise on screen, y down). */
export function signedArea(pts) {
  let a = 0;
  const n = pts.length / 2;
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n;
    a += pts[2 * k] * pts[2 * j + 1] - pts[2 * j] * pts[2 * k + 1];
  }
  return a / 2;
}

export function bbox(polys) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const { pts } of polys) {
    for (let k = 0; k < pts.length; k += 2) {
      x0 = Math.min(x0, pts[k]); x1 = Math.max(x1, pts[k]);
      y0 = Math.min(y0, pts[k + 1]); y1 = Math.max(y1, pts[k + 1]);
    }
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

/** Jitter a polyline along its normals with smooth noise (wavelength ~ 34 px): line boil. */
export function boil(pts, closed, amp, seed, wave = 34) {
  if (!amp) return pts;
  const n = pts.length / 2, s = arcLengths(pts, closed), nm = normals(pts, closed), out = new Array(pts.length);
  const L = s[n];
  const period = closed ? Math.max(3, Math.round(L / wave)) : 0;
  for (let k = 0; k < n; k++) {
    const u = closed ? (s[k] / L) * period : s[k] / wave;
    const d = noise1(u, seed, period) * amp;
    out[2 * k] = pts[2 * k] + nm[2 * k] * d;
    out[2 * k + 1] = pts[2 * k + 1] + nm[2 * k + 1] * d;
  }
  return out;
}

export function polyPath(polys, dx = 0, dy = 0, path = new Path2D()) {
  for (const { pts, closed } of polys) {
    path.moveTo(pts[0] + dx, pts[1] + dy);
    for (let k = 2; k < pts.length; k += 2) path.lineTo(pts[k] + dx, pts[k + 1] + dy);
    if (closed) path.closePath();
  }
  return path;
}

function quad(path, ax, ay, bx, by, cx, cy, dx, dy) {
  const area = (ax * by - bx * ay) + (bx * cy - cx * by) + (cx * dy - dx * cy) + (dx * ay - ax * dy);
  if (area >= 0) { path.moveTo(ax, ay); path.lineTo(bx, by); path.lineTo(cx, cy); path.lineTo(dx, dy); } else {
    path.moveTo(dx, dy); path.lineTo(cx, cy); path.lineTo(bx, by); path.lineTo(ax, ay);
  }
  path.closePath();
}
function dot(path, x, y, r) {
  if (r < 0.05) return;
  path.moveTo(x + r, y);
  path.arc(x, y, r, 0, Math.PI * 2);
  path.closePath();
}

/** Brush stroke along pts with per-point widths w[k] (full width) appended to `path`. */
export function strokeInto(path, pts, closed, w) {
  const n = pts.length / 2;
  if (n < 2) return path;
  const nm = normals(pts, closed);
  const segs = closed ? n : n - 1;
  for (let k = 0; k < segs; k++) {
    const j = (k + 1) % n, hk = w[k] / 2, hj = w[j] / 2;
    quad(path,
      pts[2 * k] + nm[2 * k] * hk, pts[2 * k + 1] + nm[2 * k + 1] * hk,
      pts[2 * j] + nm[2 * j] * hj, pts[2 * j + 1] + nm[2 * j + 1] * hj,
      pts[2 * j] - nm[2 * j] * hj, pts[2 * j + 1] - nm[2 * j + 1] * hj,
      pts[2 * k] - nm[2 * k] * hk, pts[2 * k + 1] - nm[2 * k + 1] * hk);
  }
  // round joints where the direction turns (and the caps of open strokes)
  for (let k = 0; k < n; k++) {
    if (!closed && (k === 0 || k === n - 1)) { dot(path, pts[2 * k], pts[2 * k + 1], w[k] / 2); continue; }
    const p = (k - 1 + n) % n, q = (k + 1) % n;
    const ax = pts[2 * k] - pts[2 * p], ay = pts[2 * k + 1] - pts[2 * p + 1], bx = pts[2 * q] - pts[2 * k], by = pts[2 * q + 1] - pts[2 * k + 1];
    const c = (ax * bx + ay * by) / ((Math.hypot(ax, ay) * Math.hypot(bx, by)) || 1);
    if (c < 0.94) dot(path, pts[2 * k], pts[2 * k + 1], w[k] / 2);
  }
  return path;
}

/** Width profile of a closed outline: slow wobble + heavier on the side facing away from the light. */
function ringWidths(pts, base, seed, light) {
  const n = pts.length / 2, s = arcLengths(pts, true), nm = normals(pts, true), L = s[n] || 1;
  const outward = signedArea(pts) > 0 ? 1 : -1; // the left normal points outward on clockwise (y-down) loops
  const period = Math.max(3, Math.round(L / 90)), w = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const away = -(nm[2 * k] * light[0] + nm[2 * k + 1] * light[1]) * outward; // 1 = facing away from the light
    w[k] = base * (1 + 0.22 * noise1((s[k] / L) * period, seed, period)) * (1 + 0.28 * away);
  }
  return w;
}

/** Tapered width profile of an open stroke (thin ends, full in the middle). */
function lineWidths(pts, base, taper, seed) {
  const n = pts.length / 2, s = arcLengths(pts, false), L = s[n - 1] || 1, w = new Float64Array(n);
  const tl = Math.min(0.45, taper * 70 / L + 0.08);
  for (let k = 0; k < n; k++) {
    const u = s[k] / L, e = Math.min(1, u / tl, (1 - u) / tl);
    w[k] = base * (0.22 + 0.78 * Math.sin((clamp(e) * Math.PI) / 2)) * (1 + 0.12 * noise1(s[k] / 40, seed));
  }
  return w;
}

/**
 * A filled, inked closed shape. polys: frame-pixel polylines (unboiled); style:
 *   fill, shade (colour | null), ow (outline px, 0 = none), ink, light [lx, ly] unit vector toward the light,
 *   boilAmp (px), seed (stable per part), tick (boil re-seed), misreg [dx, dy] fill offset px,
 *   shadeOff (px crescent depth, 0 = no auto crescent), shadePolys (explicit shadow shapes, frame px), clipPath
 * Returns the fill Path2D (for clip-to-part).
 */
export function inkRings(ctx, polys, style) {
  const { ow, ink = INK, boilAmp = 0, seed = 0, tick = 0, light = [-0.6, -0.8] } = style;
  if (!ow) return;
  const path = new Path2D();
  polys.forEach(({ pts, closed }, i) => {
    const b = boil(pts, closed, boilAmp, seed * 31 + tick * 7919 + i);
    strokeInto(path, b, closed, closed ? ringWidths(b, ow * 2, seed + i, light) : lineWidths(b, ow * 2, 1, seed + i));
  });
  ctx.fillStyle = ink;
  ctx.fill(path, 'nonzero');
}
export function inkFill(ctx, polys, style) {
  const { fill, shade, boilAmp = 0, seed = 0, tick = 0, misreg = [0, 0], shadeOff = 0, shadePolys = null, light = [-0.6, -0.8] } = style;
  const jit = polys.map(({ pts, closed }, i) => ({ pts: boil(pts, closed, boilAmp * 0.6, seed * 17 + tick * 104729 + i + 5), closed }));
  const path = polyPath(jit, misreg[0], misreg[1]);
  if (!fill) return path;
  if (shade && (shadeOff > 0.3 || shadePolys)) {
    ctx.save();
    ctx.clip(path);
    if (shadeOff > 0.3) {
      ctx.fillStyle = shade;
      ctx.fill(path);
      ctx.fillStyle = fill;
      ctx.fill(polyPath(jit, misreg[0] + light[0] * shadeOff, misreg[1] + light[1] * shadeOff));
    } else {
      ctx.fillStyle = fill;
      ctx.fill(path);
    }
    if (shadePolys) {
      ctx.fillStyle = shade;
      ctx.fill(polyPath(shadePolys.map(({ pts, closed }, i) => ({ pts: boil(pts, closed, boilAmp * 0.6, seed * 13 + tick * 7 + i), closed }))));
    }
    ctx.restore();
  } else {
    ctx.fillStyle = fill;
    ctx.fill(path);
  }
  return path;
}

/** Open (or closed) tapered brush stroke in `color` (no fill). */
export function inkLine(ctx, polys, style) {
  const { w, color = INK, boilAmp = 0, seed = 0, tick = 0, taper = 1 } = style;
  const path = new Path2D();
  polys.forEach(({ pts, closed }, i) => {
    const b = boil(pts, closed, boilAmp, seed * 29 + tick * 6151 + i);
    strokeInto(path, b, closed, closed ? ringWidths(b, w, seed + i, [0, -1]) : lineWidths(b, w, taper, seed + i));
  });
  ctx.fillStyle = color;
  ctx.fill(path, 'nonzero');
}

// ---------- colour ----------
const hex = (h) => {
  const s = h.replace('#', '');
  const f = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16));
};
export const mix = (a, b, t) => '#' + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * t).toString(16).padStart(2, '0')).join('');
/** Default cel-shadow tone: the colour pulled toward a cool violet (warm light, cool shadow). */
export const shadeOf = (c) => mix(c, '#3b2a52', 0.28);
