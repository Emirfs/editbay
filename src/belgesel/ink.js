// Mürekkep marks: hand-drawn off-white / #FF5A36 marker written on over footage or UI (ported from the approved
// prototype render/stil_lab/hibrit/murekkep/ink.js: pressure taper, wobble, overshoot, marker grain, tight dark drop
// shadow, Caveat handwriting with per-glyph jitter). compose.js draws them:
//   part-level: "ink": [mark…] inside any shot spec -> after that part, inside its transforms; times from the part start
//   shot-level: "ink": [mark…] on the shot entry (sibling of "shot") -> over every part of the shot, after kinetic /
//               text overlays, outside cut transforms; times from the shot start (marks that continue across cuts)
// Mark fields: kind, at (write-on start), dur (write-on seconds; default per kind), until (optional: fades out over
// 0.25 s ending here), color "white" (#F3EEE4) | "accent" (#FF5A36), width (px, default 7), seed. Times may be
// negative (already written at the start). Kinds:
//   stroke    pts [[x,y]…]              free Catmull-Rom path
//   arrow     pts                       path + hand arrowhead at its end
//   loop      cx, cy, rx, ry, rot       one continuous hand ellipse with overshoot (circling something)
//   cycle     cx, cy, rx, ry, rot       near-closed loop ending in an arrowhead (a repeating cycle / "again")
//   rock      cx, cy, rx, ry, light ("left"|"right"|"top", default right), fill (0..1 dark wash, default 0.55),
//             hatch (accent hatching on the lit side, default true): faceted boulder outline, accent rim, facet lines
//   hand      text, x, y, size (px, default 64), align (left|center|right), rot: handwriting written glyph by glyph
//   underline x, y, w                   one quick, slightly curved line
//   cross     x, y, w, h, n (1|2, default 1): strike-through across a word / box
//   tally     x, y, n, ats [t…] (one time per mark, replaces at), size (mark height px, default 98): groups of five
// Boil: after a mark's write-on, its wobble re-seeds 8x per second (subtle, deterministic from time); the marker grain
// texture cycles on the same cadence.
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { join } from 'node:path';
import { H, W } from './look.js';

GlobalFonts.registerFromPath(join(import.meta.dir, '../../assets/fonts/Caveat-SemiBold.ttf'), 'Caveat');

export const INK = { white: '#F3EEE4', accent: '#FF5A36', shadow: 'rgba(14,10,8,0.62)' };
const BOIL_HZ = 8;
const FADE = 0.25;
export const INK_KINDS = ['stroke', 'arrow', 'loop', 'cycle', 'rock', 'hand', 'underline', 'cross', 'tally'];
const DUR = { stroke: 0.6, arrow: 0.8, loop: 0.7, cycle: 0.9, rock: 2.4, underline: 0.35, cross: 0.35, tally: 0.12 };

// ------------------------------------------------------------------------------------------------------- noise
function hash(i, s = 0) {
  let h = (Math.imul(i | 0, 374761393) + Math.imul(s | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function hash2(x, y, s) { return hash(Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663), s); }
const fade = (t) => t * t * (3 - 2 * t);
function n1(x, s = 0) { // value noise, -1..1
  const i = Math.floor(x), f = fade(x - i);
  return (hash(i, s) * (1 - f) + hash(i + 1, s) * f) * 2 - 1;
}
const fbm1 = (x, s = 0) => n1(x, s) * 0.62 + n1(x * 2.13, s + 31) * 0.27 + n1(x * 4.7, s + 77) * 0.11;
function n2(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = fade(x - xi), fy = fade(y - yi);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const P = (t, start, dur) => Math.min(1, Math.max(0, (t - start) / dur)); // write-on progress
const penEase = (x) => 1 - Math.pow(1 - x, 2.2); // the pen decelerates into the end

// ------------------------------------------------------------------------------------------------------- strokes
function catmull(pts, closed, step = 2) {
  const Q = closed ? [pts[pts.length - 1], ...pts, pts[0], pts[1]] : [pts[0], ...pts, pts[pts.length - 1]];
  const out = [];
  for (let i = 1; i < Q.length - 2; i++) {
    const p0 = Q[i - 1], p1 = Q[i], p2 = Q[i + 1], p3 = Q[i + 2];
    const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let j = 0; j < n; j++) {
      const t = j / n, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((c) => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3)));
    }
  }
  out.push(closed ? [...Q[Q.length - 2]] : [...pts[pts.length - 1]]);
  return out;
}

/**
 * One marker stroke along control points pts (px). Options: w width, color, seed, wob (px of slow hand drift), trem
 * (px tremor), tin/tout (taper lengths px), tip (end width fraction), progress 0..1 (write-on), closed (+ overshoot),
 * alpha, boil (re-seeds only the wobble / tremor, so the pressure profile stays put).
 */
function stroke(ctx, pts, o = {}) {
  const { w = 8, color = INK.white, seed = 1, wob = 3, trem = 0.7, tin = 26, tout = 60, tip = 0.25, progress = 1, closed = false, alpha = 1, overshoot = 0.08, boil = 0 } = o;
  let S = catmull(pts, closed);
  if (closed) { const extra = Math.floor(S.length * overshoot); S = S.concat(S.slice(1, extra)); }
  const L = [0];
  for (let i = 1; i < S.length; i++) L.push(L[i - 1] + Math.hypot(S[i][0] - S[i - 1][0], S[i][1] - S[i - 1][1]));
  const total = L[L.length - 1], end = total * Math.min(1, progress);
  if (end < 1) return;
  const ws = seed + boil * 1013;
  const left = [], right = [];
  for (let i = 0; i < S.length && L[i] <= end; i++) {
    const a = S[Math.max(0, i - 2)], b = S[Math.min(S.length - 1, i + 2)];
    let nx = -(b[1] - a[1]), ny = b[0] - a[0];
    const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
    const s = L[i];
    const off = wob * fbm1(s / 170, ws) + trem * n1(s / 9, ws + 5);
    const x = S[i][0] + nx * off, y = S[i][1] + ny * off;
    const press = smooth(0, tin, s) * (tip + (1 - tip) * smooth(0, tout, total - s)) * (0.84 + 0.22 * fbm1(s / 95, seed + 9));
    const hw = Math.max(0.35, (w / 2) * press);
    const wl = hw * (1 + 0.09 * n1(s / 5.5, seed + 11) + 0.04 * n1(s / 1.7, seed + 12)), wr = hw * (1 + 0.09 * n1(s / 6, seed + 13) + 0.04 * n1(s / 1.9, seed + 14));
    left.push([x + nx * wl, y + ny * wl]); right.push([x - nx * wr, y - ny * wr]);
  }
  if (left.length < 2) return;
  ctx.save(); ctx.globalAlpha *= alpha; ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(left[0][0], left[0][1]);
  for (const p of left) ctx.lineTo(p[0], p[1]);
  // round pen head at the write-on front
  const lh = left[left.length - 1], rh = right[right.length - 1], lb = left[Math.max(0, left.length - 3)];
  ctx.arcTo(lh[0] + (lh[0] - lb[0]), lh[1] + (lh[1] - lb[1]), rh[0], rh[1], Math.hypot(lh[0] - rh[0], lh[1] - rh[1]) / 2);
  for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
  ctx.closePath(); ctx.fill(); ctx.restore();
}

/** Hand-drawn arrowhead: two flicks pulled back from the tip. dir = travel direction (radians). */
function arrowHead(ctx, tip, dir, o = {}) {
  const { len = 38, spread = 0.5, w = 8, color = INK.white, seed = 1, progress = 1, boil = 0 } = o;
  [-1, 1].forEach((sgn, k) => {
    const a = dir + Math.PI + sgn * (spread + 0.08 * n1(seed + k, 3)), l = len * (0.9 + 0.2 * hash(k, seed));
    const mid = [tip[0] + Math.cos(a + sgn * 0.06) * l * 0.5, tip[1] + Math.sin(a + sgn * 0.06) * l * 0.5];
    stroke(ctx, [tip, mid, [tip[0] + Math.cos(a) * l, tip[1] + Math.sin(a) * l]], { w, color, seed: seed + 17 * k, wob: 0.8, tin: 4, tout: 26, tip: 0.2, progress, boil });
  });
}

/** Path + arrowhead at its end. progress splits 85% shaft / 15% head. */
function arrow(ctx, pts, o = {}) {
  const { progress = 1 } = o;
  const shaft = Math.min(1, progress / 0.85), head = Math.max(0, (progress - 0.85) / 0.15);
  stroke(ctx, pts, { tout: 20, tip: 0.6, ...o, progress: shaft });
  if (head > 0) {
    const S = catmull(pts, false), a = S[S.length - 1], b = S[Math.max(0, S.length - 8)];
    arrowHead(ctx, a, Math.atan2(a[1] - b[1], a[0] - b[0]), { ...o, progress: head, seed: (o.seed || 1) + 99 });
  }
}

/** Points of a hand ellipse (n control points from angle `start` over `turn` of a full circle). */
function loopPts(cx, cy, rx, ry, rot = 0, seed = 1, n = 10, start = 0, turn = 1) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = start + (i / (turn < 1 ? n - 1 : n)) * Math.PI * 2 * turn, r = 1 + 0.05 * n1(i * 1.7, seed);
    const x = Math.cos(a) * rx * r, y = Math.sin(a) * ry * r;
    pts.push([cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)]);
  }
  return pts;
}

/** Boulder silhouette: an authored faceted outline (unit coords) + seeded jitter; vertex pairs give soft corners. */
const ROCK = [[-0.95, 0.6], [-1.0, 0.0], [-0.78, -0.55], [-0.35, -0.9], [0.15, -0.98], [0.55, -0.78], [0.88, -0.38], [1.0, 0.12], [0.9, 0.58], [0.6, 0.82], [-0.05, 0.86], [-0.6, 0.8]];
function rockPts(cx, cy, rx, ry, seed = 1) {
  const V = ROCK.map(([u, v], i) => [u + 0.07 * (hash(i, seed) - 0.5), v + 0.07 * (hash(i, seed + 1) - 0.5)]);
  const pts = [];
  V.forEach((p, i) => {
    const a = V[(i - 1 + V.length) % V.length], b = V[(i + 1) % V.length], k = 0.13;
    pts.push([p[0] + (a[0] - p[0]) * k, p[1] + (a[1] - p[1]) * k], [p[0] + (b[0] - p[0]) * k, p[1] + (b[1] - p[1]) * k]);
  });
  return pts.map(([u, v]) => [cx + u * rx, cy + v * ry]);
}
function smoothPath(ctx, pts) {
  const S = catmull(pts, true, 3);
  ctx.beginPath(); ctx.moveTo(S[0][0], S[0][1]);
  for (const p of S) ctx.lineTo(p[0], p[1]);
  ctx.closePath();
}
function pip(O, x, y) { // point in polygon
  let c = false;
  for (let i = 0, j = O.length - 1; i < O.length; j = i++)
    if ((O[i][1] > y) !== (O[j][1] > y) && x < ((O[j][0] - O[i][0]) * (y - O[i][1])) / (O[j][1] - O[i][1]) + O[i][0]) c = !c;
  return c;
}
const dist = (r) => Math.hypot(r[1][0] - r[0][0], r[1][1] - r[0][1]);

/** Parallel hatch lines in box (angle radians, spacing px), each the longest run inside `keep(x,y)`: [{i, a, b}…]. */
function hatchLines(box, { angle = -0.9, gap = 15, seed = 1, keep = () => true }) {
  const [x0, y0, x1, y1] = box, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, R = Math.hypot(x1 - x0, y1 - y0) / 2;
  const dx = Math.cos(angle), dy = Math.sin(angle), nx = -dy, ny = dx;
  const lines = [];
  for (let k = -R, i = 0; k <= R; k += gap * (0.85 + 0.3 * hash(i, seed)), i++) {
    let run = null, best = null;
    for (let t = -R; t <= R; t += 4) {
      const x = cx + nx * k + dx * t, y = cy + ny * k + dy * t;
      if (keep(x, y)) { run = run ? [run[0], [x, y]] : [[x, y], [x, y]]; if (!best || dist(run) > dist(best)) best = run; } else run = null;
    }
    if (best && dist(best) > 18) {
      const jit = 6 * (hash(i, seed + 2) - 0.5);
      lines.push({ i, a: [best[0][0] + dx * jit, best[0][1] + dy * jit], b: [best[1][0] - dx * jit, best[1][1] - dy * jit] });
    }
  }
  return lines;
}

/** Draw hatch lines (hatchLines) one after another over progress. */
function hatch(ctx, lines, o = {}) {
  const { w = 3, color = INK.white, seed = 1, alpha = 1, progress = 1, boil = 0 } = o;
  lines.forEach(({ i, a, b }, j) => {
    const p = Math.min(1, Math.max(0, progress * lines.length - j));
    stroke(ctx, [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], b], { w, color, seed: seed + i * 3, wob: 0.8, trem: 0.4, tin: 6, tout: 18, tip: 0.15, alpha, progress: p, boil });
  });
}

/** Handwriting: Caveat glyphs with per-glyph jitter (rotation, baseline, size) and write-on by glyph. */
function hand(ctx, text, x, y, o = {}) {
  const { size = 64, color = INK.white, seed = 1, rot = -0.03, progress = 1, align = 'left' } = o;
  ctx.save(); ctx.font = `${size}px Caveat`; ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineWidth = size * 0.022; ctx.lineJoin = 'round';
  const glyphs = [...text];
  const widths = glyphs.map((ch) => ctx.measureText(ch).width * 0.97);
  const total = widths.reduce((a, b) => a + b, 0);
  ctx.translate(x, y); ctx.rotate(rot);
  let cx = align === 'center' ? -total / 2 : align === 'right' ? -total : 0;
  const shown = progress * glyphs.length;
  const base = ctx.globalAlpha;
  glyphs.forEach((ch, i) => {
    if (i < shown) {
      const r = (k) => hash(i * 5 + k, seed) - 0.5;
      ctx.save(); ctx.globalAlpha = base * Math.min(1, shown - i);
      ctx.translate(cx, r(1) * size * 0.06); ctx.rotate(r(2) * 0.09); ctx.scale(1 + r(3) * 0.08, 1 + r(4) * 0.08);
      ctx.fillText(ch, 0, 0); ctx.strokeText(ch, 0, 0); ctx.restore();
    }
    cx += widths[i];
  });
  ctx.restore();
}

/** Static geometry of a rock mark (outline, shadow-side pass, rim, hatching), computed once per mark. */
const rockGeo = new WeakMap();
function rockGeometry(m) {
  let geo = rockGeo.get(m);
  if (geo) return geo;
  const { cx, cy, rx, ry, seed, width: w } = m;
  const sun = m.light === 'left' ? [-0.75, -0.65] : m.light === 'top' ? [0.15, -1] : [0.75, -0.65];
  const pts = rockPts(cx, cy, rx, ry, seed), O = catmull(pts, true, 3);
  const sl = Math.hypot(sun[0], sun[1]), sx = sun[0] / sl, sy = sun[1] / sl;
  const lit = ([x, y]) => ((x - cx) / rx) * sx + ((y - cy) / ry) * sy;
  // contiguous arc of the closed outline where pred holds (handles wrap-around of the start index)
  const arcOf = (pred) => {
    const on = O.map(pred), s0 = on.findIndex((v, i) => v && !on[(i - 1 + on.length) % on.length]), r = [];
    for (let i = 0; s0 >= 0 && i < O.length && on[(s0 + i) % O.length]; i++) r.push(O[(s0 + i) % O.length]);
    return r;
  };
  const inset = (p, k) => [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k];
  const shade = arcOf((p) => lit(p) < -0.35), run = arcOf((p) => lit(p) > 0.2);
  const keep = (x, y) => pip(O, x, y) && lit([x, y]) > 0.5 + 0.06 * Math.sin(x * 0.05 + y * 0.03);
  geo = {
    pts, sx, sy,
    shade: shade.length > 8 ? shade.filter((_, i) => i % 6 === 0).map(([x, y]) => [x - 5, y + 4]) : null,
    rim: run.length > 6 ? run.filter((_, i) => i % 5 === 0).map((p) => inset(p, 0.955)) : null,
    hatch: m.hatch ? hatchLines([cx - rx, cy - ry, cx + rx, cy + ry], { angle: Math.atan2(sy, sx) + 1.25, gap: w * 1.35, seed: seed + 7, keep }) : null,
  };
  rockGeo.set(m, geo);
  return geo;
}

/** The prototype's boulder (murekkep.js boulder()), timed on u = seconds of its 2.6 s sequence. */
function boulder(ctx, m, u, boil) {
  const { cx, cy, rx, ry, seed, width: w } = m;
  const { pts, sx, sy, shade, rim, hatch: lines } = rockGeometry(m);
  // ink wash fill (dark, translucent so it reads on footage), lighter toward the light, misregistered a few px
  const fillA = P(u, 0.8, 0.5) * m.fill;
  if (fillA > 0) {
    ctx.save(); ctx.translate(-6, 5); smoothPath(ctx, pts);
    const g = ctx.createLinearGradient(cx + sx * rx, cy + sy * ry, cx - sx * rx, cy - sy * ry);
    g.addColorStop(0, '#4a3b31'); g.addColorStop(0.45, '#241d19'); g.addColorStop(1, '#0f0c0b');
    ctx.globalAlpha *= fillA; ctx.fillStyle = g; ctx.fill(); ctx.restore();
  }
  // contour: one pen move closing with overshoot, plus a partial second pass on the shadow side
  stroke(ctx, pts, { closed: true, w, seed, wob: 4, color: m.color, progress: penEase(P(u, 0, 0.9)), tin: 14, tout: 40, boil });
  if (shade) stroke(ctx, shade, { w: w * 0.55, color: m.color, seed: seed + 3, wob: 3, alpha: 0.65, progress: penEase(P(u, 0.8, 0.5)), boil });
  // rim: accent line hugging the lit side + a crescent of accent hatching
  if (rim) stroke(ctx, rim, { w: w * 1.35, color: INK.accent, seed: seed + 5, wob: 2, tin: 50, tout: 70, tip: 0.05, progress: penEase(P(u, 1.1, 0.6)), boil });
  if (lines) hatch(ctx, lines, { w: w * 0.36, color: INK.accent, seed: seed + 7, alpha: 0.9, progress: P(u, 1.5, 0.7), boil });
  // facet edges, drawn with gaps like a quick sketch
  const thin = (q, k, a, ww) => stroke(ctx, q, { w: w * ww, color: m.color, seed: seed + 40 + k, wob: 1.2, trem: 0.5, tin: 6, tout: 30, tip: 0.05, alpha: a, progress: penEase(P(u, 2.0 + k * 0.1, 0.35)), boil });
  const U = (a, b) => [cx + a * rx, cy + b * ry];
  thin([U(-0.33, -0.84), U(-0.16, -0.5), U(0.04, -0.3)], 2, 0.85, 0.42);
  thin([U(0.1, -0.27), U(0.5, -0.17), U(0.84, -0.32)], 3, 0.85, 0.42);
  thin([U(-0.08, -0.2), U(-0.32, 0.16), U(-0.5, 0.56)], 4, 0.7, 0.38);
  thin([U(0.6, -0.04), U(0.64, 0.18), U(0.66, 0.34)], 5, 0.6, 0.34);
}

// ------------------------------------------------------------------------------------------------------- marks
const num = (m, f, where, def) => {
  const v = m[f] ?? def;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${where}: "${f}" must be a number`);
  return v;
};
const ptsOf = (m, where) => {
  if (!Array.isArray(m.pts) || m.pts.length < 2 || !m.pts.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) {
    throw new Error(`${where}: "pts" must be [[x, y], …] with at least 2 points`);
  }
  return m.pts;
};

/** Extent [x0, y0, x1, y1] of a mark (for the layer's dirty box). */
function extent(m) {
  const pad = m.width * 3 + 60;
  let xs, ys;
  switch (m.kind) {
    case 'stroke': case 'arrow': xs = m.pts.map((p) => p[0]); ys = m.pts.map((p) => p[1]); break;
    case 'loop': case 'cycle': case 'rock': { const r = Math.max(m.rx, m.ry) * 1.15; xs = [m.cx - r, m.cx + r]; ys = [m.cy - r, m.cy + r]; break; }
    case 'hand': { const wd = m.text.length * m.size * 0.6; xs = [m.x - wd, m.x + wd]; ys = [m.y - m.size * 1.2, m.y + m.size * 0.6]; break; }
    case 'underline': xs = [m.x, m.x + m.w]; ys = [m.y, m.y]; break;
    case 'cross': xs = [m.x, m.x + m.w]; ys = [m.y, m.y + m.h]; break;
    case 'tally': { const s = m.size / 98; xs = [m.x - 20 * s, m.x + (Math.ceil(m.n / 5) * 118 + 90) * s]; ys = [m.y, m.y + m.size]; break; }
  }
  return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
}

/** Validate and normalise a mark list once (times already numbers, see compose.js word timing). */
export function inkPlan(marks, where) {
  if (!Array.isArray(marks)) throw new Error(`${where}: ink must be an array of marks`);
  return marks.map((src, k) => {
    const w = `${where} ink[${k}]`;
    if (!INK_KINDS.includes(src?.kind)) throw new Error(`${w}: unknown kind "${src?.kind}" (${INK_KINDS.join(', ')})`);
    const color = src.color ?? 'white';
    if (!INK[color] || color === 'shadow') throw new Error(`${w}: color must be "white" or "accent" (got ${color})`);
    const m = { kind: src.kind, color: INK[color], width: num(src, 'width', w, 7), seed: num(src, 'seed', w, 11 + k * 37) };
    m.until = src.until === undefined ? null : num(src, 'until', w);
    if (m.kind === 'tally') {
      Object.assign(m, { x: num(src, 'x', w), y: num(src, 'y', w), n: num(src, 'n', w), size: num(src, 'size', w, 98) });
      if (!Array.isArray(src.ats) || src.ats.length !== m.n || !src.ats.every(Number.isFinite)) throw new Error(`${w}: tally needs "ats" with one time per mark (n = ${m.n})`);
      m.ats = src.ats;
      m.dur = num(src, 'dur', w, DUR.tally);
      m.at = Math.min(...m.ats);
      m.done = Math.max(...m.ats) + m.dur;
    } else {
      m.at = num(src, 'at', w, 0);
      if (m.kind === 'stroke' || m.kind === 'arrow') m.pts = ptsOf(src, w);
      if (['loop', 'cycle', 'rock'].includes(m.kind)) {
        for (const f of ['cx', 'cy', 'rx', 'ry']) m[f] = num(src, f, w);
        m.rot = num(src, 'rot', w, 0);
      }
      if (m.kind === 'rock') {
        m.light = src.light ?? 'right';
        if (!['left', 'right', 'top'].includes(m.light)) throw new Error(`${w}: light must be left, right or top`);
        m.fill = num(src, 'fill', w, 0.55);
        m.hatch = src.hatch ?? true;
      }
      if (m.kind === 'hand') {
        if (typeof src.text !== 'string' || !src.text) throw new Error(`${w}: hand needs "text"`);
        Object.assign(m, { text: src.text, x: num(src, 'x', w), y: num(src, 'y', w), size: num(src, 'size', w, 64), rot: num(src, 'rot', w, -0.03), align: src.align ?? 'left' });
        if (!['left', 'center', 'right'].includes(m.align)) throw new Error(`${w}: align must be left, center or right`);
      }
      if (m.kind === 'underline') Object.assign(m, { x: num(src, 'x', w), y: num(src, 'y', w), w: num(src, 'w', w) });
      if (m.kind === 'cross') {
        Object.assign(m, { x: num(src, 'x', w), y: num(src, 'y', w), w: num(src, 'w', w), h: num(src, 'h', w), n: num(src, 'n', w, 1) });
        if (m.n !== 1 && m.n !== 2) throw new Error(`${w}: cross n must be 1 or 2`);
      }
      m.dur = num(src, 'dur', w, m.kind === 'hand' ? Math.max(0.4, 0.07 * m.text.length) : DUR[m.kind]);
      m.done = m.at + m.dur;
    }
    m.box = extent(m);
    return m;
  });
}

/** Draw one mark at overlay time t into ctx (the ink layer). */
function drawMark(ctx, m, t) {
  // boil: wobble re-seeds 8x/s once the write-on is over
  const boil = t > m.done ? 1 + Math.floor((t - m.done) * BOIL_HZ) : 0;
  const o = { w: m.width, color: m.color, seed: m.seed, boil };
  const pr = penEase(P(t, m.at, m.dur));
  switch (m.kind) {
    case 'stroke': return stroke(ctx, m.pts, { ...o, progress: pr });
    case 'arrow': return arrow(ctx, m.pts, { ...o, len: m.width * 4 + 10, progress: pr });
    case 'loop': return stroke(ctx, loopPts(m.cx, m.cy, m.rx, m.ry, m.rot, m.seed, 10, -1.9), { ...o, closed: true, wob: 3, progress: pr });
    case 'cycle': return arrow(ctx, loopPts(m.cx, m.cy, m.rx, m.ry, m.rot, m.seed, 11, -1.9, 0.86), { ...o, wob: 4, tout: 30, len: m.width * 4 + 10, progress: pr });
    case 'rock': return boulder(ctx, m, ((t - m.at) * 2.6) / m.dur, boil);
    case 'hand': return hand(ctx, m.text, m.x, m.y, { size: m.size, color: m.color, seed: m.seed, rot: m.rot, align: m.align, progress: P(t, m.at, m.dur) });
    case 'underline': {
      const bow = m.w * 0.012 * (hash(1, m.seed) - 0.3);
      return stroke(ctx, [[m.x, m.y], [m.x + m.w * 0.5, m.y - bow], [m.x + m.w, m.y + m.w * 0.008]], { ...o, wob: 1.5, tin: 12, tout: 40, progress: pr });
    }
    case 'cross': {
      const first = m.n === 2 ? penEase(P(t, m.at, m.dur * 0.5)) : pr;
      stroke(ctx, [[m.x, m.y + m.h * 0.66], [m.x + m.w * 0.5, m.y + m.h * 0.5], [m.x + m.w, m.y + m.h * 0.34]], { ...o, wob: 2, tin: 10, tout: 30, progress: first });
      if (m.n === 2) stroke(ctx, [[m.x + m.w * 0.04, m.y + m.h * 0.3], [m.x + m.w * 0.5, m.y + m.h * 0.48], [m.x + m.w * 0.97, m.y + m.h * 0.7]], { ...o, seed: m.seed + 3, wob: 2, tin: 10, tout: 30, progress: penEase(P(t, m.at + m.dur * 0.55, m.dur * 0.45)) });
      return;
    }
    case 'tally': {
      const s = m.size / 98;
      for (let i = 0; i < m.n; i++) {
        const tt = P(t, m.ats[i], m.dur);
        if (tt <= 0) continue;
        const g = Math.floor(i / 5), k = i % 5, x0 = m.x + g * 118 * s, y = m.y;
        const b = t > m.ats[i] + m.dur ? 1 + Math.floor((t - m.ats[i] - m.dur) * BOIL_HZ) : 0;
        const so = { w: m.width, color: m.color, wob: 1.5, tin: 8, tout: 20, progress: tt, boil: b };
        if (k < 4) stroke(ctx, [[x0 + k * 19 * s, y], [x0 + (k * 19 + 2) * s, y + 50 * s], [x0 + (k * 19 - 1) * s, y + 98 * s]], { ...so, seed: m.seed + i });
        else stroke(ctx, [[x0 - 14 * s, y + 74 * s], [x0 + 40 * s, y + 44 * s], [x0 + 86 * s, y + 18 * s]], { ...so, seed: m.seed + 50 + g });
      }
    }
  }
}

// ------------------------------------------------------------------------------------------------------- layer
const GRAIN_N = 4;
const grains = []; // marker body textures (alpha = ink density), built on first use, cycled on the boil cadence
let box = null; // { w, h, marks, shadow }: the layer the size of the current mark box + its downscaled shadow
const SHADOW_DOWN = 4;

/** Marker body: per-pixel density variation + dry speckle (prototype finish()), as an alpha texture. */
function grainTexture(k) {
  if (grains[k]?.width === W && grains[k].height === H) return grains[k];
  const c = createCanvas(W, H), g = c.getContext('2d');
  const img = g.createImageData(W, H), d = img.data, seed = 7 + k;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const body = 0.84 + 0.16 * n2(x / 7, y / 7, seed) - 0.1 * n2(x / 31, y / 31, seed + 1);
      const dry = smooth(0.06, 0.3, hash2(x, y, seed + 2));
      d[(y * W + x) * 4 + 3] = Math.max(0, Math.min(255, 255 * body * (0.72 + 0.28 * dry)));
    }
  }
  g.putImageData(img, 0, 0);
  return (grains[k] = c);
}

/**
 * Ink layer over the box [x0, y0, x1, y1] (frame px, clipped to the frame): `draw(g)` paints marks into a layer in
 * frame coordinates, which then gets the marker grain (cycled on the boil cadence of time t) and lands on ctx with a
 * tight dark drop shadow (the prototype's shadowBlur 7 / offset 2,3, done as a quarter-resolution silhouette scaled
 * back up: canvas shadows cost ~20 ms). Shared by drawInk and the myth scene (myth.js).
 */
export function inkLayer(ctx, [x0, y0, x1, y1], t, draw) {
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(W, Math.ceil(x1)); y1 = Math.min(H, Math.ceil(y1));
  if (x1 <= x0 || y1 <= y0) return;
  const bw = x1 - x0, bh = y1 - y0, sw = Math.ceil(bw / SHADOW_DOWN), sh = Math.ceil(bh / SHADOW_DOWN);
  if (box?.w !== bw || box?.h !== bh) box = { w: bw, h: bh, marks: createCanvas(bw, bh), shadow: createCanvas(sw, sh) };
  const g = box.marks.getContext('2d');
  g.clearRect(0, 0, bw, bh);
  g.save();
  g.translate(-x0, -y0);
  draw(g);
  g.restore();
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(grainTexture(Math.floor(Math.max(0, t) * BOIL_HZ) % GRAIN_N), x0, y0, bw, bh, 0, 0, bw, bh);
  g.globalCompositeOperation = 'source-over';
  const s = box.shadow.getContext('2d');
  s.clearRect(0, 0, sw, sh);
  s.imageSmoothingQuality = 'medium';
  s.drawImage(box.marks, 0, 0, sw, sh);
  s.globalCompositeOperation = 'source-in';
  s.fillStyle = INK.shadow;
  s.fillRect(0, 0, sw, sh);
  s.globalCompositeOperation = 'source-over';
  ctx.save();
  ctx.imageSmoothingQuality = 'low';
  ctx.drawImage(box.shadow, x0 + 2, y0 + 3, sw * SHADOW_DOWN, sh * SHADOW_DOWN);
  ctx.restore();
  ctx.drawImage(box.marks, x0, y0);
}

/** Draw the marks of `plan` at overlay time t onto ctx (in its current transform), on an ink layer (inkLayer). */
export function drawInk(ctx, plan, t) {
  const live = plan.filter((m) => t >= m.at && (m.until == null || t < m.until));
  if (!live.length) return;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const m of live) { x0 = Math.min(x0, m.box[0]); y0 = Math.min(y0, m.box[1]); x1 = Math.max(x1, m.box[2]); y1 = Math.max(y1, m.box[3]); }
  inkLayer(ctx, [x0, y0, x1, y1], t, (g) => {
    for (const m of live) {
      g.globalAlpha = m.until == null ? 1 : Math.min(1, (m.until - t) / FADE);
      drawMark(g, m, t);
    }
  });
}

/** Primitives for scenes drawn in the same hand (myth.js). */
export { catmull, hatch, hatchLines, n1, rockPts, smoothPath, stroke };
