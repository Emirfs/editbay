// Shots for the video-essay channel (same 1920x1080 look as the documentary format): archival clips, quote cards,
// kinetic titles, comment walls, bar charts, the cold-open product wall, split counters, word columns, the clock.
// Every shot is draw(ctx, t, d, props) with t = seconds into the shot and d = shot length.
import { createCanvas } from '@napi-rs/canvas';
import { clamp, ease, lerp, rng, seg, TAU } from '../lib/util.js';
import { clipFrames } from './clip_frames.js';
import { drawDesk } from './desk.js';
import { background, captionLine, H, P, PM, push, typed, W } from './look.js';

const M = 140; // safe side margin
const SERIF = '"Libre Baskerville"', MONO = '"Courier Prime"', DISPLAY = '"Anton"';
const rgba = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${clamp(a)})`;
};
/** Fade in over [a, a+len], out over the last 0.35 s of the shot. */
const env = (t, d, a = 0, len = 0.6) => Math.min(seg(t, a, a + len), 1 - seg(t, d - 0.45, d - 0.1));

/** Largest font size <= max at which every string fits maxW. */
function fitSize(ctx, texts, font, max, maxW, min = 12) {
  let s = max;
  for (;;) {
    ctx.font = font(s);
    if (s <= min || texts.every((x) => ctx.measureText(x).width <= maxW)) return s;
    s = Math.max(min, Math.floor(s * 0.94));
  }
}

/** Greedy word wrap; returns [{ text, from }] where from = char offset of the line in `text`. */
function wrap(ctx, text, maxW) {
  const lines = [];
  let base = 0;
  for (const para of text.split('\n')) {
    let line = '', from = 0, pos = 0;
    for (const word of para.split(' ')) {
      const test = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(test).width > maxW) {
        lines.push({ text: line, from: base + from });
        from = pos;
        line = word;
      } else line = test;
      pos += word.length + 1;
    }
    lines.push({ text: line, from: base + from });
    base += para.length + 1;
  }
  return lines;
}

/** Character ranges of `marks` inside `text` (case-sensitive, every occurrence). */
function markRanges(text, marks = []) {
  const r = [];
  for (const m of marks) for (let i = text.indexOf(m); m && i >= 0; i = text.indexOf(m, i + m.length)) r.push([i, i + m.length]);
  return r;
}

/** Draw one wrapped line at (x, y) left-aligned, colouring characters inside `ranges` with `accent`. */
function fillMarked(ctx, line, x, y, ranges, ink, accent) {
  let cur = 0;
  const cuts = new Set([0, line.text.length]);
  for (const [a, b] of ranges) {
    cuts.add(clamp(a - line.from, 0, line.text.length));
    cuts.add(clamp(b - line.from, 0, line.text.length));
  }
  const pts = [...cuts].sort((p, q) => p - q);
  for (let k = 0; k < pts.length - 1; k++) {
    const piece = line.text.slice(pts[k], pts[k + 1]);
    const g = line.from + pts[k];
    ctx.fillStyle = ranges.some(([a, b]) => g >= a && g < b) ? accent : ink;
    ctx.fillText(piece, x + cur, y);
    cur += ctx.measureText(piece).width;
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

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

// ---------------------------------------------------------------------------------------------------------------
// clip: footage frame decoded by the platform (clip_node.js in the render, the editor's video pool in the browser).
// ---------------------------------------------------------------------------------------------------------------

/** `zoom` shorthand of the clip camera: z(t, d) as a factor on from.z (x/y still come from from/to). */
export const CLIP_ZOOMS = {
  in: (t, d) => 1 + 0.14 * ease.out(seg(t, 0, 0.5)) + 0.035 * seg(t, 0, d), // fast eased push, then a slow creep
  out: (t, d) => 1.2 - 0.16 * ease.out(seg(t, 0, 0.6)) - 0.02 * seg(t, 0, d), // fast eased pull back
  snap: (t, d) => 1 + 0.26 * ease.out(seg(t, 0, 0.12)) + 0.03 * seg(t, 0, d), // crash zoom
  // slow camera over the whole span; aim it with from/to x,y (e.g. at a face): no visible "start" of the move
  push: (t, d) => 1 + 0.07 * ease.smooth(seg(t, 0, d)),
  pull: (t, d) => 1.08 - 0.07 * ease.smooth(seg(t, 0, d)),
};

/** `matte: [top, bottom]` source rows of the picture inside a letterboxed file ('scope' = [140, 940], the 2.40:1 band of
 *  a 1080p upload): everything outside is painted black, so a logo in the source's black bars (e.g. FANDANGO MOVIECLIPS)
 *  never shows; the picture itself is not cropped. Follows the clip camera. */
const MATTES = { scope: [140, 940] };

export function clip(ctx, t, d, p) {
  const c = clipFrames.get(p);
  if (!c?.have) throw new Error(`clip: frame not prepared (decode it into clipFrames first): ${p.src}`);
  const a = { x: 0.5, y: 0.5, z: 1, ...p.from };
  const b = { ...a, z: a.z + 0.04, ...p.to };
  const u = lerp(seg(t, 0, d), ease.smooth(seg(t, 0, d)), 0.4);
  let z = lerp(a.z, b.z, u);
  if (p.zoom) {
    if (!CLIP_ZOOMS[p.zoom]) throw new Error(`clip: unknown zoom "${p.zoom}" (${Object.keys(CLIP_ZOOMS).join(', ')})`);
    z = a.z * CLIP_ZOOMS[p.zoom](t, d);
  }
  z = Math.max(1, z);
  const sw = W / z, sh = H / z;
  const sx = clamp(lerp(a.x, b.x, u) * W - sw / 2, 0, W - sw), sy = clamp(lerp(a.y, b.y, u) * H - sh / 2, 0, H - sh);
  if (p.desk) {
    // Harman "Desk": the camera's view of the frame plays inside the desk's player window
    drawDesk(ctx, t, d, p.desk, { canvas: c.canvas, sx, sy, sw, sh });
    if (p.caption) captionLine(ctx, p.caption, Math.min(seg(t, 0.6, 1.1), 1 - seg(t, d - 0.5, d - 0.2)));
    return;
  }
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(c.canvas, sx, sy, sw, sh, 0, 0, W, H);
  if (p.matte) {
    const m = typeof p.matte === 'string' ? MATTES[p.matte] : p.matte;
    if (!Array.isArray(m) || m.length !== 2) throw new Error(`clip: matte is ${Object.keys(MATTES).join('|')} or [top, bottom] (got ${JSON.stringify(p.matte)})`);
    const top = Math.max(0, (m[0] - sy) * (H / sh)), bot = Math.min(H, (m[1] - sy) * (H / sh));
    ctx.fillStyle = '#000';
    if (top > 0) ctx.fillRect(0, 0, W, top);
    if (bot < H) ctx.fillRect(0, bot, W, H - bot);
  }
  const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 1.0);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${p.grade === 'modern' ? 0.3 : 0.55})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  if (p.caption) captionLine(ctx, p.caption, Math.min(seg(t, 0.6, 1.1), 1 - seg(t, d - 0.5, d - 0.2)));
}

// ---------------------------------------------------------------------------------------------------------------
// quote: serif lines revealed one by one, attribution in spaced monospace.
// ---------------------------------------------------------------------------------------------------------------

/** Look of the quote card: the documentary default and the modern essay variant share one layout. */
const QUOTE_STYLE = {
  default: { bg: (ctx) => background(ctx), ink: P.ink, dim: P.dim, accent: P.red, by: `bold 28px ${MONO}`, bySp: 3, src: `24px ${MONO}` },
  modern: { bg: (ctx) => modernBg(ctx), ink: PM.ink, dim: PM.dim, accent: PM.accent, by: '700 26px Inter', bySp: 4, src: '400 26px Inter' },
};

export function quote(ctx, t, d, p) { quoteShot(ctx, t, d, p, QUOTE_STYLE.default); }

function quoteShot(ctx, t, d, { text, by, source, mark = [] }, S) {
  S.bg(ctx);
  const maxW = 1380;
  let fs = 64, lines;
  for (;;) {
    ctx.font = `${fs}px ${SERIF}`;
    lines = wrap(ctx, text, maxW);
    if ((lines.length <= 5 && lines.length * fs * 1.55 < 620) || fs <= 30) break;
    fs -= 4;
  }
  const lh = fs * 1.55;
  const blockH = lines.length * lh;
  const attrH = by ? 120 : 0;
  const y0 = (H - blockH - attrH) / 2 + fs;
  const x0 = (W - Math.min(maxW, Math.max(...lines.map((l) => ctx.measureText(l.text).width)))) / 2;
  const out = 1 - seg(t, d - 0.5, d - 0.15);
  // oversized quotation mark
  ctx.save();
  ctx.globalAlpha = 0.9 * seg(t, 0.05, 0.6) * out;
  ctx.font = `${fs * 3.2}px ${SERIF}`;
  ctx.fillStyle = S.accent;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('\u201C', x0 - fs * 1.7, y0 + fs * 1.1);
  ctx.restore();
  const ranges = markRanges(text, mark);
  ctx.font = `${fs}px ${SERIF}`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const step = Math.min(0.42, (d * 0.45) / Math.max(1, lines.length));
  lines.forEach((l, i) => {
    const u = seg(t, 0.3 + i * step, 0.3 + i * step + 0.7);
    if (u <= 0) return;
    ctx.save();
    ctx.globalAlpha = ease.out(u) * out;
    fillMarked(ctx, l, x0, y0 + i * lh + (1 - ease.out(u)) * 14, ranges, S.ink, S.accent);
    ctx.restore();
  });
  if (by) {
    const ta = 0.3 + lines.length * step + 0.3;
    const u = ease.out(seg(t, ta, ta + 0.7));
    const y = y0 + blockH + 24;
    ctx.save();
    ctx.globalAlpha = u * out;
    ctx.fillStyle = S.accent;
    ctx.fillRect(x0, y - 8, 56 * u, 3);
    ctx.font = S.by;
    ctx.fillStyle = S.ink;
    ctx.textBaseline = 'top';
    spaced(ctx, by.toUpperCase(), x0 + 76, y - 22, S.bySp);
    if (source) {
      ctx.font = S.src;
      ctx.fillStyle = S.dim;
      ctx.fillText(source, x0 + 76, y + 20);
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// title: big lines on black, appearing one by one behind a rising mask. at: [seconds per line] (default: staggered
// from 0.15 s); case: 'asis' keeps sentence case (default upper case); accent: index (or indices) of accent lines.
// ---------------------------------------------------------------------------------------------------------------

const TITLE_STYLE = {
  default: {
    bg: (ctx) => { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); },
    font: (s) => `${s}px ${DISPLAY}`, max: 190, lh: 1.04, desc: 0.12, ink: P.ink, accent: P.red,
    sub: (s) => `${s}px ${MONO}`, subMax: 32, dim: P.dim,
  },
  modern: {
    bg: (ctx) => modernBg(ctx),
    font: (s) => `900 ${s}px Inter`, max: 170, lh: 1.2, desc: 0.26, ink: PM.ink, accent: PM.accent,
    sub: (s) => `500 ${s}px Inter`, subMax: 38, dim: PM.dim,
  },
};

export function title(ctx, t, d, p) { titleShot(ctx, t, d, p, TITLE_STYLE.default); }

function titleShot(ctx, t, d, { lines, sub, accent, at, case: letterCase }, S) {
  if (at && at.length !== lines.length) throw new Error(`title: "at" needs one time per line (${lines.length})`);
  S.bg(ctx);
  const up = letterCase === 'asis' ? lines : lines.map((l) => l.toUpperCase());
  const accents = new Set([].concat(accent ?? []));
  let fs = fitSize(ctx, up, S.font, S.max, W - 2 * M - 40, 40);
  const subH = sub ? 90 : 0;
  const lh = fs * S.lh;
  if (lh * up.length + subH > H - 240) fs = Math.floor((H - 240 - subH) / up.length / S.lh);
  const LH = fs * S.lh;
  const total = LH * up.length + subH;
  const top = (H - total) / 2;
  const out = 1 - seg(t, d - 0.45, d - 0.12);
  ctx.font = S.font(fs);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const step = Math.min(0.45, (d * 0.5) / up.length);
  const start = (i) => at?.[i] ?? 0.15 + i * step;
  up.forEach((l, i) => {
    const u = ease.out(seg(t, start(i), start(i) + 0.55));
    if (u <= 0) return;
    const yb = top + (i + 1) * LH - fs * S.desc;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, yb - LH, W, LH + fs * S.desc); // mask: line slides up out of its own slot
    ctx.clip();
    ctx.globalAlpha = out;
    ctx.fillStyle = accents.has(i) ? S.accent : S.ink;
    ctx.fillText(l, W / 2, yb + (1 - u) * LH * 0.9);
    ctx.restore();
  });
  if (sub) {
    const ta = at ? at.at(-1) + 0.65 : 0.15 + up.length * step + 0.2;
    const u = ease.out(seg(t, ta, ta + 0.6));
    ctx.save();
    ctx.globalAlpha = u * out * 0.9;
    const ss = fitSize(ctx, [sub], S.sub, S.subMax, W - 2 * M, 18);
    ctx.font = S.sub(ss);
    ctx.fillStyle = S.dim;
    ctx.textBaseline = 'middle';
    ctx.fillText(sub, W / 2, top + up.length * LH + subH / 2 + 10);
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// comments: anonymous comment cards, staggered, the stack drifting up.
// ---------------------------------------------------------------------------------------------------------------

export function comments(ctx, t, d, { items, header }) {
  background(ctx);
  const cw = 1180, x = (W - cw) / 2, pad = 34, av = 52;
  const textW = cw - pad * 3 - av;
  ctx.textAlign = 'left';
  // layout
  const cards = items.map((it) => {
    ctx.font = `34px ${SERIF}`;
    const lines = wrap(ctx, it.text, textW).slice(0, 4);
    return { ...it, lines, h: pad * 2 + 36 + lines.length * 50 };
  });
  const gap = 26;
  const top0 = header ? 230 : 150;
  const step = Math.min(0.75, (d * 0.7) / Math.max(1, cards.length));
  const out = 1 - seg(t, d - 0.45, d - 0.12);
  // scroll so the newest visible card stays inside the safe area
  let ys = [], y = 0;
  for (const c of cards) { ys.push(y); y += c.h + gap; }
  const shown = (i) => ease.out(seg(t, 0.3 + i * step, 0.3 + i * step + 0.55));
  let scroll = 0;
  cards.forEach((c, i) => {
    const need = top0 + ys[i] + c.h - (H - 110);
    if (need > 0) scroll = Math.max(scroll, need * shown(i));
  });
  scroll += t * 6; // slow drift
  if (header) {
    ctx.save();
    ctx.globalAlpha = seg(t, 0, 0.5) * out;
    ctx.font = `bold 26px ${MONO}`;
    ctx.fillStyle = P.dim;
    ctx.textBaseline = 'alphabetic';
    spaced(ctx, header.toUpperCase(), x, 150, 4);
    ctx.fillStyle = P.red;
    ctx.fillRect(x, 170, 56, 3);
    ctx.restore();
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, header ? 195 : 60, W, H);
  ctx.clip();
  cards.forEach((c, i) => {
    const u = shown(i);
    if (u <= 0) return;
    const cy = top0 + ys[i] - scroll + (1 - u) * 40;
    ctx.save();
    ctx.globalAlpha = u * out;
    roundRect(ctx, x, cy, cw, c.h, 18);
    ctx.fillStyle = '#141416';
    ctx.fill();
    ctx.strokeStyle = '#26262a';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#3a3a3e';
    ctx.beginPath();
    ctx.arc(x + pad + av / 2, cy + pad + av / 2, av / 2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#56565b';
    ctx.beginPath();
    ctx.arc(x + pad + av / 2, cy + pad + av * 0.38, av * 0.17, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + pad + av / 2, cy + pad + av * 0.95, av * 0.32, Math.PI, TAU);
    ctx.fill();
    const tx = x + pad * 2 + av;
    ctx.textBaseline = 'alphabetic';
    if (c.meta) {
      ctx.font = `22px ${MONO}`;
      ctx.fillStyle = P.dim;
      ctx.fillText(c.meta, tx, cy + pad + 18);
    }
    ctx.font = `34px ${SERIF}`;
    ctx.fillStyle = P.ink;
    c.lines.forEach((l, j) => ctx.fillText(l.text, tx, cy + pad + 36 + 40 + j * 50));
    ctx.restore();
  });
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------------------------
// bars: horizontal bar chart, bars grow one after another.
// ---------------------------------------------------------------------------------------------------------------

export function bars(ctx, t, d, { title: ttl, items, unit, source }) {
  background(ctx);
  const out = 1 - seg(t, d - 0.45, d - 0.12);
  ctx.save();
  ctx.globalAlpha = out;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  let y = 200;
  if (ttl) {
    const ts = fitSize(ctx, [ttl.toUpperCase()], (s) => `${s}px ${DISPLAY}`, 76, W - 2 * M, 30);
    ctx.globalAlpha = out * ease.out(seg(t, 0.05, 0.55));
    ctx.font = `${ts}px ${DISPLAY}`;
    ctx.fillStyle = P.ink;
    ctx.fillText(ttl.toUpperCase(), M, y);
    if (unit) {
      ctx.font = `24px ${MONO}`;
      ctx.fillStyle = P.dim;
      ctx.fillText(unit, M, y + 46);
    }
    y += unit ? 110 : 80;
  }
  const n = items.length;
  const areaH = H - y - 150;
  const rowH = Math.min(120, areaH / n);
  const barH = Math.min(46, rowH * 0.48);
  const ls = fitSize(ctx, items.map((i) => i.label), (s) => `${s}px ${MONO}`, 30, 440, 16);
  const lw = Math.min(480, Math.max(...items.map((i) => { ctx.font = `${ls}px ${MONO}`; return ctx.measureText(i.label).width; })) + 40);
  const bx = M + lw, bw = W - M - bx - 200;
  const max = Math.max(...items.map((i) => i.value)) || 1;
  const step = Math.min(0.35, (d * 0.45) / n);
  items.forEach((it, i) => {
    const ry = y + i * rowH + (rowH - barH) / 2;
    const u = ease.out(seg(t, 0.4 + i * step, 0.4 + i * step + 1.0));
    ctx.globalAlpha = out * seg(t, 0.3 + i * step, 0.6 + i * step);
    ctx.font = `${ls}px ${MONO}`;
    ctx.fillStyle = P.ink;
    ctx.textBaseline = 'middle';
    ctx.fillText(it.label, M, ry + barH / 2);
    ctx.fillStyle = '#1b1b1d';
    ctx.fillRect(bx, ry, bw, barH);
    const w = Math.max(3, bw * (it.value / max) * u);
    ctx.fillStyle = it.accent ? P.red : rgba(P.ink, 0.86);
    ctx.fillRect(bx, ry, w, barH);
    ctx.font = `${Math.round(barH * 0.95)}px ${DISPLAY}`;
    ctx.fillStyle = it.accent ? P.red : P.ink;
    ctx.globalAlpha *= seg(u, 0.5, 1);
    ctx.fillText(it.display ?? String(it.value), bx + w + 22, ry + barH / 2 + 2);
  });
  if (source) {
    ctx.globalAlpha = out * 0.8 * seg(t, 1, 1.6);
    ctx.font = `22px ${MONO}`;
    ctx.fillStyle = P.dim;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(source, M, H - 80);
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------------------------
// hookWall: generic products drawn in code (no real brands), and the wall of thousands like them.
// ---------------------------------------------------------------------------------------------------------------

const CW = 340, CH = 440; // product card size in world px
const KINDS = ['app', 'logo', 'album', 'book'];
const TONES = ['#6d7f8c', '#8c6d5f', '#6f8770', '#8a7f62', '#7a6c88', '#5f7d86', '#8b6670', '#76746d'];
const NAMES = {
  app: ['Tasklet', 'Moodly', 'Brightly', 'Plannr', 'Habitu', 'Notely'],
  logo: ['KESTREL', 'NORTHWIND', 'HALCYON', 'VANTA', 'OLMSTED', 'CAIRN'],
  album: ['Soft Engines', 'Night Static', 'Glass Hours', 'Low Tide', 'Paper Suns', 'Echo Rooms'],
  book: ['The Quiet Year', 'A Small Harbour', 'Salt & Iron', 'The Long Field', 'Ashfall', 'Northern Lights'],
};

/** One product card at (0,0) size CW x CH in the current transform; v = variant seed. */
function productCard(ctx, kind, v, detail = true) {
  const r = rng(1000 + v * 13 + KINDS.indexOf(kind));
  const tone = TONES[Math.floor(r() * TONES.length)];
  const name = NAMES[kind][Math.floor(r() * NAMES[kind].length)];
  ctx.save();
  roundRect(ctx, 0, 0, CW, CH, 22);
  ctx.fillStyle = '#161618';
  ctx.fill();
  ctx.clip();
  const ix = 26, iy = 26, iw = CW - 52, ih = CH - 52;
  if (kind === 'app') {
    roundRect(ctx, ix + 40, iy, iw - 80, ih, 30);
    ctx.fillStyle = '#e8e4dc';
    ctx.fill();
    ctx.fillStyle = tone;
    roundRect(ctx, ix + 58, iy + 36, iw - 116, 80, 14);
    ctx.fill();
    if (detail) {
      ctx.fillStyle = '#c9c4ba';
      for (let k = 0; k < 4; k++) {
        roundRect(ctx, ix + 58, iy + 140 + k * 56, (iw - 116) * (0.55 + r() * 0.45), 36, 10);
        ctx.fill();
      }
      ctx.fillStyle = '#1d1a16';
      ctx.font = `bold 22px ${MONO}`;
      ctx.textAlign = 'center';
      ctx.fillText(name, ix + iw / 2, iy + 85);
    }
  } else if (kind === 'logo') {
    ctx.fillStyle = '#e8e4dc';
    ctx.fillRect(ix, iy, iw, ih);
    ctx.fillStyle = tone;
    const cx = ix + iw / 2, cy = iy + ih * 0.42, s = 80;
    const shape = Math.floor(r() * 3);
    ctx.beginPath();
    if (shape === 0) ctx.arc(cx, cy, s, 0, TAU);
    else if (shape === 1) { ctx.moveTo(cx, cy - s); ctx.lineTo(cx + s, cy + s * 0.8); ctx.lineTo(cx - s, cy + s * 0.8); ctx.closePath(); }
    else ctx.rect(cx - s * 0.8, cy - s * 0.8, s * 1.6, s * 1.6);
    ctx.fill();
    ctx.fillStyle = '#e8e4dc';
    ctx.beginPath();
    ctx.arc(cx + s * 0.25, cy - s * 0.1, s * 0.38, 0, TAU);
    ctx.fill();
    if (detail) {
      ctx.fillStyle = '#1d1a16';
      ctx.font = `34px ${DISPLAY}`;
      ctx.textAlign = 'center';
      ctx.fillText(name, cx, iy + ih * 0.86);
    }
  } else if (kind === 'album') {
    const g = ctx.createLinearGradient(ix, iy, ix + iw, iy + ih);
    g.addColorStop(0, tone);
    g.addColorStop(1, '#1d1c1f');
    ctx.fillStyle = g;
    ctx.fillRect(ix, iy, iw, ih);
    ctx.strokeStyle = 'rgba(232,228,220,0.7)';
    ctx.lineWidth = 3;
    for (let k = 0; k < 5; k++) {
      ctx.beginPath();
      ctx.arc(ix + iw * 0.5, iy + ih * 0.42, 30 + k * 22, 0, TAU);
      ctx.stroke();
    }
    if (detail) {
      ctx.fillStyle = '#e8e4dc';
      ctx.font = `26px ${SERIF}`;
      ctx.textAlign = 'left';
      ctx.fillText(name, ix + 20, iy + ih - 30);
    }
  } else {
    ctx.fillStyle = tone;
    ctx.fillRect(ix + 30, iy, iw - 60, ih);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(ix + 30, iy, 12, ih);
    ctx.fillStyle = '#e8e4dc';
    ctx.fillRect(ix + 70, iy + ih * 0.62, iw - 140, 2);
    if (detail) {
      ctx.font = `30px ${SERIF}`;
      ctx.textAlign = 'center';
      const words = name.split(' ');
      const mid = Math.ceil(words.length / 2);
      ctx.fillText(words.slice(0, mid).join(' '), ix + iw / 2 + 6, iy + ih * 0.36);
      ctx.fillText(words.slice(mid).join(' '), ix + iw / 2 + 6, iy + ih * 0.36 + 42);
      ctx.font = `16px ${MONO}`;
      ctx.fillText('A NOVEL', ix + iw / 2 + 6, iy + ih * 0.72);
    }
  }
  ctx.restore();
}

/** Sales counter under a card: label + digits; `zero` = frozen red 0. */
function salesCounter(ctx, x, y, t, i, zero) {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `bold 20px ${MONO}`;
  ctx.fillStyle = P.dim;
  spaced(ctx, 'SALES', x, y, 4, 'center');
  ctx.font = `64px ${DISPLAY}`;
  if (zero) {
    ctx.fillStyle = P.red;
    ctx.fillText('0', x, y + 74);
  } else {
    // odometer that keeps trying: the last wheel twitches but never leaves 0
    ctx.fillStyle = P.ink;
    const digits = '00000';
    const dw = 34;
    const x0 = x - (dw * (digits.length + 1)) / 2;
    ctx.beginPath();
    ctx.rect(x0 - 10, y + 16, dw * (digits.length + 1) + 20, 72);
    ctx.clip();
    for (let k = 0; k <= digits.length; k++) {
      const last = k === digits.length;
      const wob = last ? Math.max(0, Math.sin((t * 2.2 + i * 0.37) * TAU)) ** 6 * 0.35 : 0;
      ctx.globalAlpha = last ? 1 : 0.45;
      ctx.fillText('0', x0 + k * dw + dw / 2, y + 74 - wob * 64);
      if (wob > 0) ctx.fillText('1', x0 + k * dw + dw / 2, y + 74 + 64 - wob * 64);
    }
  }
  ctx.restore();
}

const ROW_KINDS = ['app', 'logo', 'album', 'book'];
const ROW_GAP = 70;
const rowX = (i) => W / 2 + (i - 1.5) * (CW + ROW_GAP) - CW / 2;
const ROW_Y = 200;

let thumbs = null;
/** Small pre-rendered cards for the mosaic (drawing thousands of full cards per frame would be too slow). */
function mosaicThumbs() {
  if (thumbs) return thumbs;
  thumbs = [];
  for (let v = 0; v < 32; v++) {
    const k = 0.35;
    const c = createCanvas(Math.round(CW * k), Math.round(CH * k));
    const g = c.getContext('2d');
    g.scale(k, k);
    productCard(g, KINDS[v % 4], v + 7, true);
    thumbs.push(c);
  }
  return thumbs;
}

export function hookWall(ctx, t, d, { stage }) {
  background(ctx);
  const out = 1 - seg(t, d - 0.4, d - 0.1);
  ctx.save();
  ctx.globalAlpha = out;
  if (stage === 'make' || stage === 'zero') {
    const zero = stage === 'zero';
    ROW_KINDS.forEach((kind, i) => {
      const u = zero ? 1 : seg(t, 0.1 + i * 0.32, 0.1 + i * 0.32 + 0.45);
      if (u <= 0) return;
      const s = zero ? 1 + seg(t, 0, d) * 0.015 : 0.6 + 0.4 * ease.outBack(u);
      const x = rowX(i), y = ROW_Y;
      ctx.save();
      ctx.globalAlpha = out * clamp(u * 1.6);
      ctx.translate(x + CW / 2, y + CH / 2);
      ctx.scale(s, s);
      ctx.translate(-CW / 2, -CH / 2);
      productCard(ctx, kind, i, true);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = out * seg(u, 0.6, 1);
      salesCounter(ctx, x + CW / 2, y + CH + 70, t, i, zero);
      ctx.restore();
    });
    if (zero) {
      // a red rule under each zero, drawn left to right
      ROW_KINDS.forEach((_, i) => {
        const u = ease.out(seg(t, 0.3 + i * 0.15, 0.8 + i * 0.15));
        ctx.fillStyle = P.red;
        ctx.fillRect(rowX(i) + CW / 2 - 60, ROW_Y + CH + 168, 120 * u, 4);
      });
    }
  } else if (stage === 'mosaic') {
    // camera pulls back from the four cards to a wall of thousands
    const u = ease.inOut(seg(t, 0.2, d - 0.3));
    const s = Math.exp(lerp(Math.log(1), Math.log(0.055), u));
    const cellW = CW + ROW_GAP, cellH = CH + 220;
    const cx = W / 2, cy = ROW_Y + (CH + 160) / 2;
    const th = mosaicThumbs();
    const cols = Math.ceil(W / (cellW * s) / 2) + 1, rows = Math.ceil(H / (cellH * s) / 2) + 1;
    const others = seg(u, 0.02, 0.35);
    const r = rng(77);
    void r;
    for (let gy = -rows; gy <= rows; gy++) {
      for (let gx = -cols - 2; gx <= cols + 2; gx++) {
        const inRow = gy === 0 && gx >= -2 && gx <= 1;
        const wx = cx + ((gx + 0.5) * cellW) * s, wy = cy + (gy * cellH) * s;
        if (wx + CW * s < 0 || wx - CW * s > W || wy + CH * s < -cellH * s || wy - CH * s > H) continue;
        const x = wx - (CW * s) / 2, y = wy - (CH * s) / 2;
        if (inRow) {
          const i = gx + 2;
          if (s > 0.25) {
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(s, s);
            productCard(ctx, ROW_KINDS[i], i, true);
            ctx.restore();
            ctx.save();
            ctx.globalAlpha = out * (1 - seg(u, 0, 0.15));
            ctx.translate(wx, y + CH * s + 70 * s);
            ctx.scale(s, s);
            salesCounter(ctx, 0, 0, t, i, true);
            ctx.restore();
          } else {
            ctx.drawImage(th[(i * 5) % th.length], x, y, CW * s, CH * s);
          }
          continue;
        }
        if (others <= 0) continue;
        const h = ((gx * 73856093) ^ (gy * 19349663)) >>> 0;
        ctx.globalAlpha = out * others * (0.55 + ((h >> 8) % 45) / 100);
        ctx.drawImage(th[h % th.length], x, y, CW * s, CH * s);
        ctx.globalAlpha = out;
      }
    }
    // count of the wall, once it is a wall
    const lab = seg(u, 0.75, 1);
    if (lab > 0) {
      ctx.globalAlpha = out * lab;
      ctx.fillStyle = 'rgba(10,10,11,0.85)';
      ctx.font = `bold 26px ${MONO}`;
      const txt = 'NEW THIS WEEK';
      ctx.textBaseline = 'middle';
      const w = 360;
      ctx.fillRect(W / 2 - w / 2, H / 2 - 40, w, 80);
      ctx.fillStyle = P.ink;
      spaced(ctx, txt, W / 2, H / 2, 4, 'center');
    }
  } else if (stage === 'twins') {
    const s = 1.6 + seg(t, 0, d) * 0.05;
    [0, 1].forEach((k) => {
      const u = ease.out(seg(t, 0.1 + k * 0.35, 0.6 + k * 0.35));
      if (u <= 0) return;
      const x = W / 2 + (k === 0 ? -1 : 1) * (CW * s / 2 + 50) - (CW * s) / 2;
      const y = (H - CH * s) / 2 - 30;
      ctx.save();
      ctx.globalAlpha = out * u;
      ctx.translate(x, y + (1 - u) * 30);
      ctx.scale(s, s);
      productCard(ctx, 'album', 3, true); // same seed: the twins are the same design
      if (k === 1) { // the one difference: a slightly shifted tint
        ctx.fillStyle = 'rgba(193,18,31,0.08)';
        roundRect(ctx, 26, 26, CW - 52, CH - 52, 0);
        ctx.fill();
      }
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = out * u;
      ctx.font = `bold 22px ${MONO}`;
      ctx.fillStyle = P.dim;
      ctx.textAlign = 'center';
      spaced(ctx, k === 0 ? 'A' : 'B', x + (CW * s) / 2, y + CH * s + 56, 0, 'center');
      ctx.restore();
    });
  } else throw new Error(`hookWall: unknown stage "${stage}"`);
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------------------------
// split: two big counters, one spinning, one stuck.
// ---------------------------------------------------------------------------------------------------------------

export function split(ctx, t, d, { left, right }) {
  background(ctx);
  const out = 1 - seg(t, d - 0.45, d - 0.12);
  ctx.save();
  ctx.globalAlpha = out;
  ctx.fillStyle = P.faint;
  ctx.fillRect(W / 2 - 1, 200 + (1 - ease.out(seg(t, 0, 0.6))) * 340, 2, (H - 400) * ease.out(seg(t, 0, 0.6)));
  [left, right].forEach((side, k) => {
    const cx = W / 4 + k * (W / 2);
    const u = ease.out(seg(t, 0.15 + k * 0.25, 0.75 + k * 0.25));
    ctx.save();
    ctx.globalAlpha = out * u;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `bold 30px ${MONO}`;
    ctx.fillStyle = P.dim;
    spaced(ctx, side.label.toUpperCase(), cx, 360, 8, 'center');
    let txt, col;
    if (side.mode === 'spin') {
      const v = Math.floor(Math.expm1(Math.max(0, t - 0.3) * 3.2) * 37);
      txt = v.toLocaleString('en-US');
      col = P.ink;
    } else {
      txt = String(side.value ?? 0);
      col = P.red;
    }
    const fs = fitSize(ctx, [txt], (s) => `${s}px ${DISPLAY}`, 260, W / 2 - 180, 60);
    ctx.font = `${fs}px ${DISPLAY}`;
    ctx.fillStyle = col;
    if (side.mode === 'spin') { // faint trail for motion
      ctx.globalAlpha = out * u * 0.12;
      ctx.fillText(txt, cx, 640 - 22);
      ctx.globalAlpha = out * u;
    }
    ctx.fillText(txt, cx, 640);
    ctx.fillStyle = side.mode === 'spin' ? rgba(P.ink, 0.5) : P.red;
    ctx.fillRect(cx - 50, 700, 100, 4);
    ctx.restore();
  });
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------------------------
// columns: three words, struck ones taken by a small machine (gear) icon.
// ---------------------------------------------------------------------------------------------------------------

function gear(ctx, x, y, r, a, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.fillStyle = color;
  ctx.beginPath();
  const teeth = 8;
  for (let k = 0; k < teeth * 2; k++) {
    const ang = (k / (teeth * 2)) * TAU;
    const rr = k % 2 ? r * 0.78 : r;
    ctx.lineTo(Math.cos(ang - 0.12) * rr, Math.sin(ang - 0.12) * rr);
    ctx.lineTo(Math.cos(ang + 0.12) * rr, Math.sin(ang + 0.12) * rr);
  }
  ctx.closePath();
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.32, 0, TAU);
  ctx.fill();
  ctx.restore();
}

export function columns(ctx, t, d, { items, strike = [] }) {
  background(ctx);
  const out = 1 - seg(t, d - 0.45, d - 0.12);
  const n = items.length, colW = (W - 2 * M) / n;
  const up = items.map((s) => s.toUpperCase());
  const fs = fitSize(ctx, up, (s) => `${s}px ${DISPLAY}`, 150, colW - 70, 40);
  const step = Math.min(0.45, (d * 0.3) / n);
  const tStrike = 0.3 + n * step + 0.4;
  ctx.save();
  ctx.globalAlpha = out;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  up.forEach((w, i) => {
    const cx = M + colW * (i + 0.5);
    const u = ease.out(seg(t, 0.3 + i * step, 0.3 + i * step + 0.6));
    if (u <= 0) return;
    const struck = strike.includes(i);
    const su = struck ? ease.inOut(seg(t, tStrike + strike.indexOf(i) * 0.3, tStrike + strike.indexOf(i) * 0.3 + 0.6)) : 0;
    const by = H / 2 + fs * 0.35;
    ctx.save();
    ctx.globalAlpha = out * u;
    ctx.font = `bold 24px ${MONO}`;
    ctx.fillStyle = P.dim;
    ctx.fillText(String(i + 1).padStart(2, '0'), cx, H / 2 - fs * 0.75 - 30);
    ctx.font = `${fs}px ${DISPLAY}`;
    ctx.fillStyle = rgba(P.ink, 1 - su * 0.62);
    ctx.fillText(w, cx, by + (1 - u) * 30);
    if (i > 0) { ctx.fillStyle = P.faint; ctx.fillRect(M + colW * i - 1, H / 2 - 180, 2, 360); }
    if (su > 0) {
      const ww = ctx.measureText(w).width + 40;
      ctx.fillStyle = P.red;
      ctx.fillRect(cx - ww / 2, by - fs * 0.36, ww * su, Math.max(6, fs * 0.06));
      const gu = ease.outBack(seg(su, 0.5, 1));
      ctx.globalAlpha = out * seg(su, 0.5, 0.8);
      gear(ctx, cx, by + 110, 34 * gu, t * 1.6, P.red);
    }
    ctx.restore();
  });
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------------------------
// clock: the minute hand slows and stops.
// ---------------------------------------------------------------------------------------------------------------

export function clock(ctx, t, d) {
  background(ctx);
  const out = 1 - seg(t, d - 0.45, d - 0.12);
  const cx = W / 2, cy = H / 2, R = 360;
  // angular position: starts fast (1.2 rev/s) and decays to rest by 75 % of the shot
  const T = d * 0.75, w0 = 1.2 * TAU;
  const tt = Math.min(t, T);
  const ang = w0 * (tt - (tt * tt) / (2 * T)) - Math.PI / 2 + 0.6;
  ctx.save();
  ctx.globalAlpha = out * ease.out(seg(t, 0, 0.5));
  ctx.strokeStyle = rgba(P.ink, 0.85);
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TAU);
  ctx.stroke();
  for (let k = 0; k < 60; k++) {
    const a = (k / 60) * TAU, big = k % 5 === 0;
    ctx.strokeStyle = big ? P.ink : rgba(P.ink, 0.35);
    ctx.lineWidth = big ? 6 : 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (R - (big ? 46 : 22)), cy + Math.sin(a) * (R - (big ? 46 : 22)));
    ctx.lineTo(cx + Math.cos(a) * (R - 10), cy + Math.sin(a) * (R - 10));
    ctx.stroke();
  }
  const hand = (a, len, wdt, col) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = wdt;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(a) * len * 0.12, cy - Math.sin(a) * len * 0.12);
    ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    ctx.stroke();
  };
  hand(ang / 12 + 3.6, R * 0.5, 12, P.ink);
  // motion trail on the minute hand while it is still moving
  const speed = Math.max(0, 1 - tt / T);
  for (let k = 1; k <= 4; k++) hand(ang - k * 0.05 * speed * 3, R * 0.78, 7, rgba(P.ink, 0.12 * speed));
  hand(ang, R * 0.78, 7, P.ink);
  ctx.fillStyle = P.red;
  ctx.beginPath();
  ctx.arc(cx, cy, 14, 0, TAU);
  ctx.fill();
  ctx.restore();
}

// ===============================================================================================================
// Modern look (episode.json "look": "modern"): Inter type, near-black background, one warm accent (PM.accent)
// and one cool colour (PM.cool) used only for AI / machine elements.
// ===============================================================================================================

const F = (weight, size) => `${weight} ${size}px Inter`;
const TONE = { accent: PM.accent, cool: PM.cool, muted: PM.dim, ink: PM.ink };

function modernBg(ctx) {
  ctx.fillStyle = PM.bg;
  ctx.fillRect(0, 0, W, H);
  const g = ctx.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, W * 0.62);
  g.addColorStop(0, 'rgba(255,255,255,0.04)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

/** Small uppercase letter-spaced label. */
function kicker(ctx, text, x, y, color = PM.dim, size = 22, align = 'left') {
  ctx.font = F(700, size);
  ctx.fillStyle = color;
  return spaced(ctx, text.toUpperCase(), x, y, size * 0.16, align);
}

/** Draw `text` truncated with an ellipsis to maxW. */
function fitText(ctx, text, x, y, maxW) {
  let s = text;
  while (s.length > 1 && ctx.measureText(s).width > maxW) s = s.slice(0, -2) + '…';
  ctx.fillText(s, x, y);
}

const fmtNum = (v, decimals = 0) => {
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return (v < 0 && Number(s.replace(/,/g, '')) !== 0 ? '\u2212' : '') + s;
};

/** A generated "image": gradient sky, sun, layered hills; CW x CH like productCard. */
function imageCard(ctx, v) {
  const r = rng(500 + v * 31);
  const hue = Math.floor(r() * 360);
  ctx.save();
  roundRect(ctx, 0, 0, CW, CH, 22);
  ctx.clip();
  const g = ctx.createLinearGradient(0, 0, 0, CH);
  g.addColorStop(0, `hsl(${hue},48%,64%)`);
  g.addColorStop(1, `hsl(${(hue + 40) % 360},45%,28%)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CW, CH);
  ctx.fillStyle = `hsl(${(hue + 25) % 360},85%,86%)`;
  ctx.beginPath();
  ctx.arc(CW * (0.25 + r() * 0.5), CH * (0.28 + r() * 0.12), 38 + r() * 30, 0, TAU);
  ctx.fill();
  for (let L = 0; L < 3; L++) {
    const base = CH * (0.55 + L * 0.13);
    ctx.fillStyle = `hsl(${(hue + 190) % 360},${22 - L * 4}%,${30 - L * 9}%)`;
    ctx.beginPath();
    ctx.moveTo(0, CH);
    for (let x = 0; x <= CW; x += CW / 6) ctx.lineTo(x, base - r() * 70);
    ctx.lineTo(CW, CH);
    ctx.fill();
  }
  ctx.restore();
}

const OUT_KINDS = ['image', 'song', 'app', 'book'];
/** One generated output card (CW x CH at the origin). */
function outputCard(ctx, kind, v) {
  if (kind === 'image') imageCard(ctx, v);
  else productCard(ctx, kind === 'song' ? 'album' : kind, v, true);
}

const thumbCache = new Map();
/** Square thumbnail (size px) of an output card, cropped from its middle; cached. */
function thumb(kind, v, size) {
  const key = `${kind}:${v}:${size}`;
  if (!thumbCache.has(key)) {
    const c = createCanvas(size, size);
    const g = c.getContext('2d');
    roundRect(g, 0, 0, size, size, size * 0.1);
    g.clip();
    const k = size / (CW - 52);
    g.scale(k, k);
    g.translate(-26, -(CH - (CW - 52)) / 2);
    outputCard(g, kind, v);
    thumbCache.set(key, c);
  }
  return thumbCache.get(key);
}

// ---------------------------------------------------------------------------------------------------------------
// chat: a generic AI chat window. The prompt types into the input, is sent, "thinking" dots, then the reply
// streams word by word or a grid of generated outputs pops in.
// ---------------------------------------------------------------------------------------------------------------

export function chat(ctx, t, d, { prompt, reply, outputs, cps = 32 }) {
  if (!prompt) throw new Error('chat: prompt is required');
  modernBg(ctx);
  ctx.save();
  push(ctx, 1 + 0.025 * ease.smooth(seg(t, 0, d)));
  ctx.globalAlpha = env(t, d, 0, 0.5);
  ctx.translate(0, (1 - ease.out(seg(t, 0, 0.6))) * 40);
  const x0 = 330, y0 = 100, w = W - 660, h = 880;
  roundRect(ctx, x0, y0, w, h, 28);
  ctx.fillStyle = PM.panel;
  ctx.fill();
  ctx.strokeStyle = PM.line;
  ctx.lineWidth = 2;
  ctx.stroke();
  for (let k = 0; k < 3; k++) {
    ctx.fillStyle = PM.faint;
    ctx.beginPath();
    ctx.arc(x0 + 40 + k * 28, y0 + 38, 7, 0, TAU);
    ctx.fill();
  }
  ctx.font = F(600, 24);
  ctx.fillStyle = PM.dim;
  ctx.textAlign = 'center';
  ctx.fillText('New chat', W / 2, y0 + 46);
  ctx.fillStyle = PM.line;
  ctx.fillRect(x0, y0 + 76, w, 2);

  const tType = 0.6, tSend = tType + prompt.length / cps + 0.3, tThink = tSend + 0.35, tAns = tThink + 0.9;

  // input field
  const ih = 84, ix = x0 + 30, iw = w - 60, iy = y0 + h - ih - 30;
  roundRect(ctx, ix, iy, iw, ih, 42);
  ctx.fillStyle = '#1f2228';
  ctx.fill();
  ctx.strokeStyle = PM.line;
  ctx.stroke();
  const inText = t < tSend ? typed(prompt, t - tType, cps) : '';
  ctx.font = F(400, 30);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const tw = ctx.measureText(inText).width, room = iw - 150;
  ctx.save();
  ctx.beginPath();
  ctx.rect(ix + 30, iy, room + 10, ih);
  ctx.clip();
  const tx = ix + 36 - Math.max(0, tw - room);
  if (inText) {
    ctx.fillStyle = PM.ink;
    ctx.fillText(inText, tx, iy + ih / 2 + 1);
  } else {
    ctx.fillStyle = PM.faint;
    ctx.fillText('Ask anything…', ix + 36, iy + ih / 2 + 1);
  }
  if (t < tSend && Math.floor(t * 2.2) % 2 === 0) {
    ctx.fillStyle = PM.ink;
    ctx.fillRect(tx + tw + 4, iy + ih / 2 - 18, 3, 36);
  }
  ctx.restore();
  const sx = ix + iw - 44, sy = iy + ih / 2;
  const press = 1 - 0.15 * Math.sin(Math.PI * seg(t, tSend - 0.2, tSend + 0.05));
  ctx.fillStyle = inText ? PM.ink : PM.faint;
  ctx.beginPath();
  ctx.arc(sx, sy, 28 * press, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = PM.bg;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(sx, sy + 12); ctx.lineTo(sx, sy - 12);
  ctx.moveTo(sx - 10, sy - 2); ctx.lineTo(sx, sy - 12); ctx.lineTo(sx + 10, sy - 2);
  ctx.stroke();
  ctx.textBaseline = 'alphabetic';

  // user bubble
  let ay = y0 + 120;
  if (t >= tSend) {
    ctx.font = F(400, 36);
    const lines = wrap(ctx, prompt, 720);
    const bw = Math.max(...lines.map((l) => ctx.measureText(l.text).width)) + 64, bh = lines.length * 50 + 40;
    const u = ease.out(seg(t, tSend, tSend + 0.45));
    const bx = x0 + w - 50 - bw, by = lerp(iy - bh, y0 + 110, u);
    ctx.save();
    ctx.globalAlpha *= seg(t, tSend, tSend + 0.2);
    roundRect(ctx, bx, by, bw, bh, 24);
    ctx.fillStyle = '#262a32';
    ctx.fill();
    ctx.fillStyle = PM.ink;
    lines.forEach((l, k) => ctx.fillText(l.text, bx + 32, by + 56 + k * 50));
    ctx.restore();
    ay = y0 + 110 + bh + 44;
  }

  // assistant: avatar, thinking dots, answer
  if (t >= tSend + 0.2) {
    const ax = x0 + 72;
    ctx.save();
    ctx.globalAlpha *= seg(t, tSend + 0.2, tSend + 0.5);
    ctx.fillStyle = PM.cool;
    ctx.beginPath();
    ctx.arc(ax, ay + 24, 24, 0, TAU);
    ctx.fill();
    ctx.fillStyle = PM.bg;
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const rr = k % 2 ? 4 : 13, an = (k / 8) * TAU - Math.PI / 2;
      ctx.lineTo(ax + Math.cos(an) * rr, ay + 24 + Math.sin(an) * rr);
    }
    ctx.fill();
    ctx.restore();
    const cx = ax + 54;
    if (t >= tThink && t < tAns) {
      for (let k = 0; k < 3; k++) {
        const b = Math.max(0, Math.sin((t - tThink) * 7 - k * 0.9));
        ctx.fillStyle = rgba(PM.cool, 0.45 + 0.55 * b);
        ctx.beginPath();
        ctx.arc(cx + 14 + k * 30, ay + 28 - b * 8, 8, 0, TAU);
        ctx.fill();
      }
    }
    if (t >= tAns && reply) {
      // largest size (40 px down to 28 px) at which the whole reply fits above the input field
      const rw = x0 + w - 60 - cx;
      let fs = 40, lines;
      for (;;) {
        ctx.font = F(400, fs);
        lines = wrap(ctx, reply, rw);
        if (ay + 38 + (lines.length - 1) * fs * 1.5 <= iy - 40 || fs <= 28) break;
        fs -= 2;
      }
      const words = reply.split(' ');
      const rate = Math.max(9, words.length / Math.max(1, d - tAns - 1.5)); // words per second, done ~1.5 s before the cut
      const n = clamp(Math.floor((t - tAns) * rate) + 1, 0, words.length);
      const shown = words.slice(0, n).join(' ').length;
      ctx.fillStyle = PM.ink;
      lines.forEach((l, k) => {
        const vis = l.text.slice(0, clamp(shown - l.from, 0, l.text.length));
        ctx.fillText(vis, cx, ay + 38 + k * fs * 1.5);
      });
    }
    if (t >= tAns && outputs) {
      const count = outputs.count ?? 8, kind = outputs.kind ?? 'mixed';
      const noun = { image: 'images', song: 'songs', app: 'apps', book: 'books', mixed: 'results' }[kind];
      ctx.font = F(500, 28);
      ctx.fillStyle = PM.dim;
      ctx.fillText(`Here are ${count} ${noun}.`, cx, ay + 36);
      const gx = cx, gy = ay + 70, aw = x0 + w - 50 - gx, ah = iy - 30 - gy, gap = 18;
      if (kind === 'song') {
        songList(ctx, t - tAns, count, gx, gy, aw, ah);
        ctx.restore();
        return;
      }
      let best = { s: 0 };
      for (let cols = 1; cols <= count; cols++) {
        const rows = Math.ceil(count / cols);
        const s = Math.min((aw - (cols - 1) * gap) / (cols * CW), (ah - (rows - 1) * gap) / (rows * CH));
        if (s > best.s) best = { s, cols };
      }
      const { s, cols } = best;
      const stagger = Math.min(0.14, 1.4 / count);
      for (let i = 0; i < count; i++) {
        const pop = seg(t, tAns + 0.2 + i * stagger, tAns + 0.55 + i * stagger);
        if (pop <= 0) continue;
        const k = kind === 'mixed' ? OUT_KINDS[i % 4] : kind;
        ctx.save();
        ctx.translate(gx + (i % cols) * (CW * s + gap) + (CW * s) / 2, gy + Math.floor(i / cols) * (CH * s + gap) + (CH * s) / 2);
        ctx.scale(s * ease.outBack(pop), s * ease.outBack(pop));
        ctx.globalAlpha *= pop;
        ctx.translate(-CW / 2, -CH / 2);
        outputCard(ctx, k, i * 3 + 11);
        ctx.restore();
      }
    }
  }
  ctx.restore();
}

const SONG_TITLES = ['Midnight Drive', 'Ocean Rain Beats', 'Summer Static', 'Neon Heartbeat', 'Calm Focus Mix', 'Velvet Skyline',
  'Rainy Window Tapes', 'Slow Coffee Morning', 'Glass City Nights', 'Paper Planes', 'Static Bloom', 'Low Sun Drive'];
const GENRES = ['lo-fi', 'synthwave', 'ambient', 'indie pop', 'chillhop', 'acoustic'];

/** Generated songs as a track list: cover, title, genre line, play button, duration; rows slide in one by one. */
function songList(ctx, t, count, gx, gy, aw, ah) {
  const rowGap = 14, colGap = 18;
  const maxRows = Math.max(1, Math.floor((ah + rowGap) / (84 + rowGap)));
  const cols = count > maxRows ? 2 : 1, perCol = Math.ceil(count / cols);
  const rh = Math.min(108, (ah - (perCol - 1) * rowGap) / perCol), cw = (aw - (cols - 1) * colGap) / cols;
  const stagger = Math.min(0.16, 1.6 / count);
  for (let i = 0; i < count; i++) {
    const pop = ease.out(seg(t, 0.2 + i * stagger, 0.55 + i * stagger));
    if (pop <= 0) continue;
    const r = rng(9100 + i * 23);
    const x = gx + Math.floor(i / perCol) * (cw + colGap) + (1 - pop) * -30, y = gy + (i % perCol) * (rh + rowGap);
    ctx.save();
    ctx.globalAlpha *= pop;
    roundRect(ctx, x, y, cw, rh, 16);
    ctx.fillStyle = '#1f2228';
    ctx.fill();
    const cs = Math.round(rh - 20);
    ctx.drawImage(thumb('image', i * 5 + 3, cs), x + 10, y + 10); // generated cover art
    const tx = x + cs + 30, ts = clamp(rh * 0.3, 22, 32);
    ctx.textAlign = 'left';
    ctx.font = F(700, ts);
    ctx.fillStyle = PM.ink;
    fitText(ctx, SONG_TITLES[(i * 7 + 3) % SONG_TITLES.length], tx, y + rh * 0.46, cw - cs - 200);
    ctx.font = F(500, ts * 0.78);
    ctx.fillStyle = PM.dim;
    ctx.fillText(`AI generated · ${GENRES[Math.floor(r() * GENRES.length)]}`, tx, y + rh * 0.8);
    ctx.font = F(600, ts * 0.85);
    ctx.textAlign = 'right';
    ctx.fillText(`${2 + Math.floor(r() * 2)}:${String(Math.floor(r() * 60)).padStart(2, '0')}`, x + cw - 24, y + rh * 0.5 + ts * 0.3);
    const px = x + cw - 110, py = y + rh / 2, pr = rh * 0.22;
    ctx.fillStyle = PM.ink;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, TAU);
    ctx.fill();
    ctx.fillStyle = PM.bg;
    ctx.beginPath();
    ctx.moveTo(px - pr * 0.3, py - pr * 0.45);
    ctx.lineTo(px + pr * 0.5, py);
    ctx.lineTo(px - pr * 0.3, py + pr * 0.45);
    ctx.fill();
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// feed: an endless vertical feed of generic posts, accelerating; AI badges; optional live counter.
// ---------------------------------------------------------------------------------------------------------------

const FEED_TITLES = {
  song: ['Midnight Drive (lo-fi)', 'Ocean Rain Beats', 'Summer Static', 'Neon Heartbeat', 'Calm Focus Mix', 'Velvet Skyline'],
  book: ['The Last Lighthouse', 'Ten Habits of Calm', 'Love in Paris, Again', 'The Dragon Heir', 'Passive Income Now', 'Whispering Pines'],
  app: ['FocusFlow', 'HabitPal', 'NoteGenie', 'BudgetBee', 'SleepWell AI', 'TaskMint'],
  image: ['Golden hour city', 'Neon koi pond', 'Cozy cabin, snow', 'Astronaut cat', 'Misty mountains', 'Retro diner at dusk'],
};
const FEED_VERB = { song: 'plays', book: 'reads', app: 'installs', image: 'likes' };
const HANDLES = ['lofi', 'studio', 'daily', 'pixel', 'dream', 'byte', 'nova', 'echo', 'quiet', 'muse'];
const POST_W = 760, POST_H = 190, POST_GAP = 22;

function feedIcon(ctx, kind, x, y, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  if (kind === 'song') { ctx.moveTo(x, y - 10); ctx.lineTo(x + 16, y); ctx.lineTo(x, y + 10); ctx.closePath(); } else if (kind === 'image') {
    ctx.arc(x + 4, y - 3, 6, Math.PI, 0); ctx.arc(x + 14, y - 3, 6, Math.PI, 0); ctx.lineTo(x + 9, y + 11); ctx.closePath();
  } else if (kind === 'app') { ctx.moveTo(x + 2, y - 2); ctx.lineTo(x + 18, y - 2); ctx.lineTo(x + 10, y + 10); ctx.closePath(); ctx.rect(x + 7, y - 12, 6, 10); } else ctx.rect(x + 1, y - 11, 15, 21);
  ctx.fill();
}

function feedPost(ctx, i, kinds, badge) {
  const r = rng(7000 + i * 17);
  const kind = kinds[Math.floor(r() * kinds.length)];
  roundRect(ctx, 0, 0, POST_W, POST_H, 20);
  ctx.fillStyle = PM.panel;
  ctx.fill();
  ctx.drawImage(thumb(kind, Math.floor(r() * 24), 150), 20, 20);
  ctx.textAlign = 'left';
  ctx.font = F(700, 32);
  ctx.fillStyle = PM.ink;
  fitText(ctx, FEED_TITLES[kind][Math.floor(r() * 6)], 196, 66, POST_W - 196 - 100);
  ctx.font = F(500, 24);
  ctx.fillStyle = PM.dim;
  ctx.fillText(`@${HANDLES[Math.floor(r() * HANDLES.length)]}${HANDLES[Math.floor(r() * HANDLES.length)]}${Math.floor(r() * 900 + 10)}`, 196, 104);
  feedIcon(ctx, kind, 198, 150, PM.dim);
  ctx.font = F(600, 24);
  ctx.fillStyle = PM.dim;
  ctx.fillText(`${Math.floor(r() * r() * 900 + 2)} ${FEED_VERB[kind]}`, 226, 159);
  if (badge && r() < 0.78) {
    const bx = POST_W - 86, by = 22;
    roundRect(ctx, bx, by, 64, 36, 18);
    ctx.fillStyle = rgba(PM.cool, 0.16);
    ctx.fill();
    ctx.strokeStyle = PM.cool;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.font = F(800, 20);
    ctx.fillStyle = PM.cool;
    ctx.textAlign = 'center';
    ctx.fillText(badge, bx + 32, by + 26);
    ctx.textAlign = 'left';
  }
}

export function feed(ctx, t, d, { kinds = ['song', 'book', 'app', 'image'], speed = 1, accel = true, counter, badge = 'AI' }) {
  for (const k of kinds) if (!FEED_TITLES[k]) throw new Error(`feed: unknown kind "${k}" (song, book, app, image)`);
  modernBg(ctx);
  const fade = env(t, d, 0, 0.4);
  const step = POST_H + POST_GAP;
  const pos = speed * (170 * t + (accel ? 150 * t * t : 0));
  const columns = [
    { cx: W / 2, s: 1, a: 1, v: 1, off: 0, seed: 0 },
    { cx: W / 2 - 860, s: 0.82, a: 0.32, v: 0.8, off: 90, seed: 400 },
    { cx: W / 2 + 860, s: 0.82, a: 0.32, v: 0.9, off: 30, seed: 800 },
  ];
  for (const col of columns) {
    const p = pos * col.v + col.off;
    ctx.save();
    ctx.globalAlpha = fade * col.a;
    ctx.translate(col.cx, 0);
    ctx.scale(col.s, col.s);
    const i0 = Math.floor(p / step) - 1, n = Math.ceil(H / col.s / step) + 2;
    for (let i = i0; i < i0 + n; i++) {
      if (i < -2) continue;
      ctx.save();
      ctx.translate(-POST_W / 2, 40 + i * step - p);
      feedPost(ctx, col.seed + i + 3, kinds, badge);
      ctx.restore();
    }
    ctx.restore();
  }
  // top and bottom fade into the background
  for (const [y0, y1] of [[0, 170], [H, H - 170]]) {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, PM.bg);
    g.addColorStop(1, rgba(PM.bg, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, Math.min(y0, y1), W, 170);
  }
  if (counter) {
    const v = lerp(counter.from ?? 0, counter.to, ease.in(seg(t, 0.3, d - 0.3)));
    const x = W - 90, y = 90;
    ctx.save();
    ctx.globalAlpha = env(t, d, 0.3, 0.5);
    ctx.font = F(800, 64);
    const txt = fmtNum(Math.round(v));
    const bw = Math.max(ctx.measureText(fmtNum(Math.round(counter.to))).width, 300) + 60;
    roundRect(ctx, x - bw + 30, y - 50, bw, 170, 20);
    ctx.fillStyle = rgba(PM.bg, 0.88);
    ctx.fill();
    ctx.strokeStyle = PM.line;
    ctx.lineWidth = 2;
    ctx.stroke();
    kicker(ctx, counter.label, x, y, PM.dim, 22, 'right');
    ctx.font = F(800, 64);
    ctx.fillStyle = PM.ink;
    ctx.textAlign = 'right';
    ctx.fillText(txt, x, y + 84);
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// stat: one big number counting to its value, label and a smaller sub line under it.
// ---------------------------------------------------------------------------------------------------------------

/**
 * stat: value counts from `from` (default 0, or the number in `was`); `display` = a fixed string shown instead of the
 * count (scales in); `was` = the before value, shown big first, struck through, then shrunk to the left of the main value.
 */
export function stat(ctx, t, d, { value, display, was, decimals = 0, prefix = '', suffix = '', label, sub, from, color }) {
  if (typeof value !== 'number' && display == null) throw new Error('stat: value (number) or display (string) is required');
  if (from === undefined) {
    const n = was == null ? NaN : parseFloat(String(was).replace('\u2212', '-').replace(/[^\d.-]/g, ''));
    from = Number.isFinite(n) ? n : 0;
  }
  modernBg(ctx);
  ctx.save();
  push(ctx, 1 + 0.03 * ease.smooth(seg(t, 0, d)));
  const a = env(t, d, 0.1, 0.5);
  const t0 = was == null ? 0.3 : 1.3; // main value starts
  const str = (x) => display ?? `${prefix}${fmtNum(x, decimals)}${suffix}`;
  const final = str(value);
  const size = fitSize(ctx, [final], (s) => F(900, s), 300, was == null ? W - 2 * M : W - 2 * M - 620);
  ctx.font = F(900, size);
  const fw = ctx.measureText(final).width;
  const cy = H * 0.5;
  ctx.globalAlpha = a;
  ctx.translate(0, (1 - ease.out(seg(t, 0.1, 0.7))) * 30);
  ctx.textAlign = 'left';
  let mainX = W / 2 - fw / 2;
  if (was != null) {
    const wsBig = fitSize(ctx, [was], (s) => F(900, s), size * 0.8, W - 2 * M), wsEnd = Math.round(size * 0.36);
    ctx.font = F(900, wsEnd);
    const wwEnd = ctx.measureText(was).width, gapW = 170;
    const rowL = W / 2 - (wwEnd + gapW + fw) / 2;
    mainX = rowL + wwEnd + gapW;
    ctx.font = F(900, wsBig);
    const wwBig = ctx.measureText(was).width;
    const m = ease.inOut(seg(t, 1.0, 1.6));
    const ws = lerp(wsBig, wsEnd, m);
    const wx = lerp(W / 2 - wwBig / 2, rowL, m), wy = lerp(cy, cy - 0.36 * size + 0.36 * wsEnd, m);
    ctx.font = F(900, ws);
    const ww = ctx.measureText(was).width;
    ctx.save();
    ctx.globalAlpha = a * seg(t, 0.1, 0.45);
    ctx.fillStyle = PM.dim;
    ctx.fillText(was, wx, wy);
    ctx.globalAlpha = a * seg(t, 0.1, 0.45) * (1 - m);
    ctx.fillStyle = PM.ink;
    ctx.fillText(was, wx, wy);
    const st = ease.out(seg(t, 0.55, 0.9));
    ctx.globalAlpha = a;
    ctx.fillStyle = PM.accent;
    const sh = Math.max(4, ws * 0.07);
    ctx.fillRect(wx - ws * 0.06, wy - ws * 0.36 - sh / 2, (ww + ws * 0.12) * st, sh);
    // arrow to the new value
    const aa = seg(t, 1.4, 1.8);
    if (aa > 0) {
      const ax0 = rowL + wwEnd + 40, ax1 = ax0 + (gapW - 80) * ease.out(aa), ay = cy - 0.36 * size;
      ctx.globalAlpha = a * aa;
      ctx.strokeStyle = PM.dim;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ax0, ay); ctx.lineTo(ax1, ay);
      ctx.moveTo(ax1 - 16, ay - 16); ctx.lineTo(ax1, ay); ctx.lineTo(ax1 - 16, ay + 16);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.font = F(900, size);
  ctx.fillStyle = TONE[color] ?? (value < 0 ? PM.accent : PM.ink);
  if (display != null) {
    const u = seg(t, t0, t0 + 0.6), sc = lerp(0.85, 1, ease.outBack(u));
    ctx.save();
    ctx.globalAlpha = a * seg(t, t0, t0 + 0.35);
    ctx.translate(mainX + fw / 2, cy - 0.36 * size);
    ctx.scale(sc, sc);
    ctx.fillText(display, -fw / 2, 0.36 * size);
    ctx.restore();
  } else {
    ctx.save();
    ctx.globalAlpha = a * seg(t, t0 - 0.2, t0 + 0.2);
    ctx.fillText(str(lerp(from, value, ease.out(seg(t, t0, t0 + 1.6)))), mainX, cy);
    ctx.restore();
  }
  const lt = t0 - 0.3; // label / rule timing follows the main value
  const rw = 160 * ease.out(seg(t, lt + 1.2, lt + 1.9));
  ctx.fillStyle = PM.accent;
  ctx.fillRect(W / 2 - rw / 2, cy + 50, rw, 5);
  ctx.textAlign = 'center';
  if (label) {
    ctx.globalAlpha = a * seg(t, lt + 0.9, lt + 1.4);
    ctx.font = F(600, fitSize(ctx, [label], (s) => F(600, s), 54, W - 2 * M));
    ctx.fillStyle = PM.ink;
    ctx.fillText(label, W / 2, cy + 140);
  }
  if (sub) {
    ctx.globalAlpha = a * seg(t, lt + 1.3, lt + 1.8);
    ctx.font = F(400, fitSize(ctx, [sub], (s) => F(400, s), 32, W - 2 * M));
    ctx.fillStyle = PM.dim;
    ctx.fillText(sub, W / 2, cy + 200);
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------------------------
// lineChart: axes fade in, lines draw left to right over ~60 % of the shot, end labels, annotations when reached.
// ---------------------------------------------------------------------------------------------------------------

function niceStep(range) {
  const raw = range / 4, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

export function lineChart(ctx, t, d, { title, series, xTicks = [], yFormat = '', annotate = [], yMin, yMax }) {
  if (!series?.length) throw new Error('lineChart: series is required');
  modernBg(ctx);
  const L = 250, R = 1540, T = 250, B = 850;
  const pts = series.flatMap((s) => s.points);
  const xmin = Math.min(...pts.map((p) => p[0])), xmax = Math.max(...pts.map((p) => p[0]));
  const dmin = Math.min(...pts.map((p) => p[1])), dmax = Math.max(...pts.map((p) => p[1]));
  let lo = yMin ?? Math.min(0, dmin), hi = yMax ?? dmax;
  const step = niceStep(hi - lo || 1);
  if (yMin === undefined) lo = Math.floor(lo / step) * step;
  if (yMax === undefined) hi = Math.ceil(hi / step) * step;
  const X = (x) => L + ((x - xmin) / (xmax - xmin || 1)) * (R - L);
  const Y = (y) => B - ((y - lo) / (hi - lo || 1)) * (B - T);
  const dec = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const fmt = (v) => `${fmtNum(v, dec)}${yFormat === '%' ? '%' : yFormat === 'k' ? 'k' : ''}`;
  const out = 1 - seg(t, d - 0.45, d - 0.1);
  ctx.save();
  ctx.globalAlpha = Math.min(seg(t, 0, 0.5), out);
  if (title) {
    ctx.font = F(700, fitSize(ctx, [title], (s) => F(700, s), 52, W - 2 * L));
    ctx.fillStyle = PM.ink;
    ctx.textAlign = 'left';
    ctx.fillText(title, L, 160);
  }
  ctx.globalAlpha = Math.min(seg(t, 0.2, 0.8), out);
  ctx.font = F(500, 24);
  ctx.textAlign = 'right';
  for (let v = lo; v <= hi + step * 1e-6; v += step) {
    ctx.fillStyle = Math.abs(v) < step * 1e-6 ? PM.faint : PM.line;
    ctx.fillRect(L, Y(v) - 1, R - L, 2);
    ctx.fillStyle = PM.dim;
    ctx.fillText(fmt(v), L - 24, Y(v) + 8);
  }
  ctx.textAlign = 'center';
  for (const [x, label] of xTicks) {
    ctx.fillStyle = PM.faint;
    ctx.fillRect(X(x) - 1, B, 2, 12);
    ctx.fillStyle = PM.dim;
    ctx.fillText(label, X(x), B + 46);
  }
  const t0 = 0.8, t1 = t0 + 0.6 * d;
  const p = ease.inOut(seg(t, t0, t1));
  const xc = xmin + p * (xmax - xmin);
  // annotations under the lines
  for (const an of annotate) {
    const aa = Math.min(clamp((xc - an.x) / ((xmax - xmin) * 0.04 || 1)), out);
    if (aa <= 0) continue;
    ctx.globalAlpha = aa;
    ctx.strokeStyle = rgba(PM.ink, 0.45);
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 10]);
    ctx.beginPath();
    ctx.moveTo(X(an.x), T - 10);
    ctx.lineTo(X(an.x), B);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = F(600, 26);
    const tw = ctx.measureText(an.text).width;
    const left = X(an.x) + tw + 40 > R + 200;
    const bx = left ? X(an.x) - tw - 40 : X(an.x) + 12;
    roundRect(ctx, bx, T - 32, tw + 28, 44, 10);
    ctx.fillStyle = PM.panel;
    ctx.fill();
    ctx.fillStyle = PM.ink;
    ctx.textAlign = 'left';
    ctx.fillText(an.text, bx + 14, T - 1);
  }
  const ends = [];
  for (const s of series) {
    const color = TONE[s.color ?? 'accent'] ?? s.color;
    const ps = [...s.points].sort((a, b) => a[0] - b[0]);
    const path = [];
    for (let k = 0; k < ps.length; k++) {
      if (ps[k][0] <= xc) path.push(ps[k]);
      else {
        if (k > 0) {
          const [ax, ay] = ps[k - 1], [bx, by] = ps[k];
          path.push([xc, lerp(ay, by, (xc - ax) / (bx - ax))]);
        }
        break;
      }
    }
    if (path.length < 1) continue;
    ctx.globalAlpha = out;
    if (path.length > 1) {
      const g = ctx.createLinearGradient(0, T, 0, B);
      g.addColorStop(0, rgba(color, 0.18));
      g.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(X(path[0][0]), Y(Math.max(lo, 0)));
      for (const [x, y] of path) ctx.lineTo(X(x), Y(y));
      ctx.lineTo(X(path.at(-1)[0]), Y(Math.max(lo, 0)));
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 6;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      path.forEach(([x, y], k) => (k ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
      ctx.stroke();
    }
    const [hx, hy] = path.at(-1);
    ctx.fillStyle = rgba(color, 0.25);
    ctx.beginPath();
    ctx.arc(X(hx), Y(hy), 18, 0, TAU);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(X(hx), Y(hy), 9, 0, TAU);
    ctx.fill();
    ends.push({ y: Y(ps.at(-1)[1]), text: s.label, value: fmt(ps.at(-1)[1]), color });
  }
  // end labels, nudged apart
  ends.sort((a, b) => a.y - b.y);
  for (let k = 1; k < ends.length; k++) ends[k].y = Math.max(ends[k].y, ends[k - 1].y + 70);
  ctx.globalAlpha = Math.min(seg(t, t1 - 0.1, t1 + 0.4), out);
  ctx.textAlign = 'left';
  for (const e of ends) {
    ctx.font = F(800, 34);
    ctx.fillStyle = e.color;
    ctx.fillText(e.value, R + 34, e.y + 4);
    if (e.text) {
      ctx.font = F(500, 22);
      ctx.fillStyle = PM.dim;
      fitText(ctx, e.text, R + 34, e.y + 34, W - R - 60);
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------------------------
// ladder: a career ladder; the lowest rungs crack and fall away, the figure at the bottom cannot step up.
// ---------------------------------------------------------------------------------------------------------------

function person(ctx, x, y, s, color, arm = 0) {
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(x, y - 78 * s, 14 * s, 0, TAU);
  ctx.fill();
  roundRect(ctx, x - 17 * s, y - 58 * s, 34 * s, 40 * s, 12 * s);
  ctx.fill();
  ctx.lineWidth = 9 * s;
  ctx.beginPath();
  ctx.moveTo(x - 8 * s, y - 22 * s); ctx.lineTo(x - 9 * s, y);
  ctx.moveTo(x + 8 * s, y - 22 * s); ctx.lineTo(x + 9 * s, y);
  ctx.stroke();
  if (arm > 0) { // one arm reaching up
    ctx.lineWidth = 8 * s;
    ctx.beginPath();
    ctx.moveTo(x + 14 * s, y - 52 * s);
    ctx.lineTo(x + 14 * s + 14 * s * arm, y - 52 * s - 52 * s * arm);
    ctx.stroke();
  }
}

export function ladder(ctx, t, d, { rungs = 6, remove = [0, 1], labels = {}, at }) {
  modernBg(ctx);
  const tc0 = at ?? d * 0.35;
  const lx = W / 2 - 170, rx = W / 2 + 170, ground = 960, yb = 840, yt = 190;
  const gap = (yb - yt) / Math.max(1, rungs - 1);
  const ry = (i) => yb - i * gap;
  const order = [...remove].sort((a, b) => a - b);
  const crackAt = (i) => tc0 + order.indexOf(i) * 0.6;
  ctx.save();
  push(ctx, 1 + 0.03 * ease.smooth(seg(t, 0, d)), W / 2, H * 0.55);
  ctx.globalAlpha = env(t, d, 0, 0.5);
  ctx.fillStyle = PM.line;
  ctx.fillRect(W / 2 - 520, ground, 1040, 3);
  ctx.fillStyle = PM.ink;
  ctx.fillRect(lx - 6, yt - 70, 12, ground - yt + 70);
  ctx.fillRect(rx - 6, yt - 70, 12, ground - yt + 70);
  for (let i = 0; i < rungs; i++) {
    const y = ry(i);
    if (!order.includes(i)) {
      ctx.fillStyle = PM.ink;
      roundRect(ctx, lx, y - 6, rx - lx, 12, 6);
      ctx.fill();
      continue;
    }
    const tc = crackAt(i);
    const flash = seg(t, tc - 0.15, tc), fall = seg(t, tc + 0.25, tc + 1.3);
    if (fall >= 1) continue;
    const color = flash > 0 ? PM.accent : PM.ink;
    for (const side of [-1, 1]) {
      const pivot = side < 0 ? lx : rx;
      ctx.save();
      ctx.globalAlpha *= 1 - fall;
      ctx.translate(pivot, y + 900 * fall * fall);
      ctx.rotate(side * -1 * (0.3 * flash + 1.4 * ease.in(fall)) * -1);
      ctx.fillStyle = color;
      const half = (rx - lx) / 2 - (flash > 0 ? 6 : 0);
      ctx.beginPath();
      // jagged break at the middle once cracked
      const ex = side < 0 ? half : -half;
      ctx.moveTo(0, -6);
      ctx.lineTo(ex - side * 4, -6);
      if (flash > 0) { ctx.lineTo(ex + side * 6, -1); ctx.lineTo(ex - side * 2, 2); ctx.lineTo(ex + side * 4, 6); } else ctx.lineTo(ex, 6);
      ctx.lineTo(0, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
  // people on the upper rungs
  const lowest = order.length ? order.at(-1) + 1 : 1;
  for (let i = Math.max(lowest, 1); i < rungs; i++) {
    person(ctx, W / 2 + (i % 2 ? -60 : 60), ry(i) - 6, 0.85, rgba(PM.ink, 0.55));
  }
  // the figure at the bottom, reaching for a rung that is no longer there
  const reach = order.length ? seg(t, crackAt(order.at(-1)) + 1.0, crackAt(order.at(-1)) + 1.6) : 0;
  const bob = reach > 0 ? Math.max(0, Math.sin((t - crackAt(order.at(-1)) - 1.6) * 5)) * 10 * reach : 0;
  person(ctx, W / 2, ground - bob, 1.05, PM.accent, ease.out(reach));
  ctx.textAlign = 'right';
  if (labels.top) kicker(ctx, labels.top, lx - 60, ry(rungs - 1) + 8, PM.dim, 26, 'right');
  if (labels.bottom) kicker(ctx, labels.bottom, lx - 60, ry(0) + 8, order.includes(0) && t > crackAt(0) ? PM.accent : PM.dim, 26, 'right');
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------------------------
// inbox: an email list filling fast (newest on top, the list pushes down), optional counter in the header.
// ---------------------------------------------------------------------------------------------------------------

export function inbox(ctx, t, d, { header = 'Inbox', items, counter }) {
  if (!items?.length) throw new Error('inbox: items is required');
  modernBg(ctx);
  const arrivals = [];
  for (let k = 0, tk = 0.6; tk < d; k++) { arrivals.push(tk); tk += Math.max(0.11, 0.8 * 0.86 ** k); }
  const n = arrivals.filter((a) => a <= t).length;
  const x0 = 300, y0 = 110, w = W - 600, h = 860, hh = 110, rh = 108;
  ctx.save();
  push(ctx, 1 + 0.025 * ease.smooth(seg(t, 0, d)));
  ctx.globalAlpha = env(t, d, 0, 0.5);
  roundRect(ctx, x0, y0, w, h, 26);
  ctx.fillStyle = PM.panel;
  ctx.fill();
  ctx.strokeStyle = PM.line;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.font = F(800, 46);
  ctx.fillStyle = PM.ink;
  ctx.textAlign = 'left';
  ctx.fillText(header, x0 + 50, y0 + 72);
  ctx.font = F(600, 26);
  ctx.fillStyle = PM.dim;
  ctx.fillText(`${fmtNum(n)} unread`, x0 + 60 + ctx.measureText(header).width * (46 / 26) + 24, y0 + 70);
  if (counter) {
    const v = Math.round(counter.value * ease.in(seg(t, 0.5, d - 0.4)));
    ctx.font = F(800, 46);
    ctx.fillStyle = PM.accent;
    ctx.textAlign = 'right';
    ctx.fillText(fmtNum(v), x0 + w - 50, y0 + 72);
    const vw = ctx.measureText(fmtNum(counter.value)).width;
    kicker(ctx, counter.label, x0 + w - 70 - vw, y0 + 66, PM.dim, 22, 'right');
  }
  ctx.fillStyle = PM.line;
  ctx.fillRect(x0, y0 + hh, w, 2);
  ctx.beginPath();
  ctx.rect(x0, y0 + hh + 2, w, h - hh - 4);
  ctx.clip();
  for (let k = n - 1; k >= 0 && k >= n - 12; k--) {
    let slot = 0;
    for (let m = k + 1; m < n; m++) slot += ease.out(seg(t, arrivals[m], arrivals[m] + 0.25));
    const y = y0 + hh + 2 + slot * rh;
    if (y > y0 + h) continue;
    const ina = ease.out(seg(t, arrivals[k], arrivals[k] + 0.3));
    const it = items[k % items.length];
    ctx.save();
    ctx.globalAlpha *= ina;
    ctx.translate((1 - ina) * -60, 0);
    if (k === n - 1) {
      ctx.fillStyle = rgba(PM.accent, 0.07 * (1 - seg(t, arrivals[k] + 0.3, arrivals[k] + 1)));
      ctx.fillRect(x0, y, w, rh);
    }
    ctx.fillStyle = PM.accent;
    ctx.beginPath();
    ctx.arc(x0 + 48, y + 42, 7, 0, TAU);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.font = F(700, 30);
    ctx.fillStyle = PM.ink;
    fitText(ctx, it.from, x0 + 76, y + 52, w - 300);
    ctx.font = F(400, 28);
    ctx.fillStyle = PM.dim;
    fitText(ctx, it.subject, x0 + 76, y + 90, w - 200);
    ctx.font = F(500, 24);
    ctx.textAlign = 'right';
    const age = t - arrivals[k];
    ctx.fillText(age < 3 ? 'now' : `${Math.floor(age / 3)}m`, x0 + w - 50, y + 52);
    ctx.fillStyle = PM.line;
    ctx.fillRect(x0 + 40, y + rh - 1, w - 80, 1);
    ctx.restore();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------------------------
// newsCard: typographic reconstruction of a news item or statement (not a screenshot).
// ---------------------------------------------------------------------------------------------------------------

export function newsCard(ctx, t, d, { outlet, date, headline, deck, quote: q, by, mark = [] }) {
  if (!headline) throw new Error('newsCard: headline is required');
  modernBg(ctx);
  const x = 220, maxW = W - 2 * x;
  ctx.save();
  push(ctx, 1 + 0.03 * ease.smooth(seg(t, 0, d)), x, H / 2);
  const out = 1 - seg(t, d - 0.45, d - 0.1);
  let y = q ? 190 : 250;
  ctx.globalAlpha = Math.min(seg(t, 0, 0.5), out);
  ctx.fillStyle = PM.accent;
  ctx.fillRect(x, y - 26, 8, 30);
  const ow = outlet ? kicker(ctx, outlet, x + 26, y, PM.ink, 26) : 0;
  if (date) {
    ctx.font = F(500, 26);
    ctx.fillStyle = PM.dim;
    ctx.textAlign = 'left';
    ctx.fillText(`·  ${date}`, x + 26 + ow + 20, y);
  }
  y += 50;
  const hs = q ? 66 : 84;
  ctx.font = F(800, hs);
  const hl = wrap(ctx, headline, maxW);
  hl.forEach((l, k) => {
    const u = ease.out(seg(t, 0.3 + k * 0.15, 0.9 + k * 0.15));
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y + k * hs * 1.15, W, hs * 1.2);
    ctx.clip();
    ctx.globalAlpha = out;
    ctx.fillStyle = PM.ink;
    ctx.fillText(l.text, x, y + k * hs * 1.15 + hs * 0.95 + (1 - u) * hs * 1.2);
    ctx.restore();
  });
  y += hl.length * hs * 1.15 + 30;
  if (deck) {
    ctx.globalAlpha = Math.min(seg(t, 0.9, 1.4), out);
    ctx.font = F(400, 34);
    ctx.fillStyle = PM.dim;
    const dl = wrap(ctx, deck, maxW * 0.85);
    dl.forEach((l, k) => ctx.fillText(l.text, x, y + 34 + k * 48));
    y += dl.length * 48 + 30;
  }
  if (q) {
    y += 30;
    const qa = Math.min(seg(t, 1.3, 1.8), out);
    ctx.globalAlpha = qa;
    ctx.fillStyle = PM.line;
    ctx.fillRect(x, y, maxW, 2);
    y += 40;
    ctx.fillStyle = PM.accent;
    ctx.font = `120px ${SERIF}`;
    ctx.fillText('\u201C', x - 8, y + 100);
    const qs = 44;
    ctx.font = `${qs}px ${SERIF}`;
    const ql = wrap(ctx, q, maxW - 90);
    const ranges = markRanges(q, mark);
    // karaoke: words light up from dim to ink in reading order; marked words turn accent
    const tq = 1.6, rate = (q.length / Math.max(1, d - tq - 1.2));
    const lit = (t - tq) * rate;
    ql.forEach((l, k) => {
      const ly = y + 60 + k * qs * 1.6;
      // dim base, then the lit prefix (whole words) over it
      ctx.fillStyle = PM.faint;
      ctx.fillText(l.text, x + 90, ly);
      const litChars = clamp(Math.floor(lit - l.from), 0, l.text.length);
      const cut = litChars >= l.text.length ? l.text.length : l.text.lastIndexOf(' ', litChars) + 1;
      if (cut > 0) fillMarked(ctx, { text: l.text.slice(0, cut), from: l.from }, x + 90, ly, ranges, PM.ink, PM.accent);
    });
    y += 60 + ql.length * qs * 1.6;
    if (by) {
      ctx.globalAlpha = Math.min(seg(t, 2.0, 2.5), out);
      ctx.font = F(600, 28);
      ctx.fillStyle = PM.dim;
      ctx.fillText(`— ${by}`, x + 90, y + 10);
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------------------------
// points: 3-5 big words / short phrases, one at a time, newest underlined by a thin accent rule, older ones dimmed.
// ---------------------------------------------------------------------------------------------------------------

export function points(ctx, t, d, { title: ttl, items, at }) {
  if (!items?.length) throw new Error('points: items is required');
  modernBg(ctx);
  const n = items.length;
  const times = at ?? items.map((_, k) => 0.4 + k * ((d * 0.62 - 0.4) / Math.max(1, n - 1)));
  const x = 260, top = ttl ? 300 : 240, avail = H - top - 160;
  const lh = Math.min(200, avail / n);
  const size = fitSize(ctx, items, (s) => F(900, s), Math.min(120, lh * 0.66), W - 2 * x);
  ctx.save();
  push(ctx, 1 + 0.03 * ease.smooth(seg(t, 0, d)), x, H / 2);
  const out = 1 - seg(t, d - 0.45, d - 0.1);
  const y0 = top + (avail - n * lh) / 2;
  if (ttl) {
    ctx.globalAlpha = Math.min(seg(t, 0, 0.5), out);
    kicker(ctx, ttl, x, y0 - 50, PM.dim, 28);
  }
  items.forEach((it, k) => {
    const a = seg(t, times[k], times[k] + 0.45);
    if (a <= 0) return;
    const next = k + 1 < n ? seg(t, times[k + 1], times[k + 1] + 0.4) : 0;
    const y = y0 + k * lh + lh * 0.72;
    ctx.globalAlpha = a * (1 - 0.6 * next) * out;
    ctx.font = F(900, size);
    ctx.textAlign = 'left';
    ctx.fillStyle = PM.ink;
    ctx.fillText(it, x, y + (1 - ease.out(a)) * 36);
    const rw = ctx.measureText(it).width * ease.out(seg(t, times[k] + 0.15, times[k] + 0.7)) * (1 - next);
    ctx.fillStyle = PM.accent;
    ctx.fillRect(x, y + size * 0.16, rw, 5);
  });
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------------------------
// Text over footage: clip / photo `text: { lines, mark?, pos?: 'center' | 'lower', at?: [s per line] }`, drawn by the main loop.
// ---------------------------------------------------------------------------------------------------------------

export function textOverlay(ctx, t, d, { lines, mark = [], pos = 'lower', at }) {
  if (!lines?.length) throw new Error('text overlay: lines is required');
  if (at && at.length !== lines.length) throw new Error(`text overlay: at needs one time per line (${lines.length}), got ${at.length}`);
  const start = at ? at[0] : 0.3;
  const a = Math.min(seg(t, start, start + 0.5), 1 - seg(t, d - 0.45, d - 0.1));
  if (a <= 0) return;
  ctx.save();
  ctx.globalAlpha = a;
  if (pos === 'center') {
    ctx.fillStyle = 'rgba(8,9,12,0.5)';
    ctx.fillRect(0, 0, W, H);
  } else {
    const g = ctx.createLinearGradient(0, H * 0.35, 0, H);
    g.addColorStop(0, 'rgba(8,9,12,0)');
    g.addColorStop(1, 'rgba(8,9,12,0.88)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  const max = pos === 'center' ? 110 : 84;
  const size = fitSize(ctx, lines, (s) => F(900, s), max, W - 2 * M);
  const lh = size * 1.12;
  ctx.font = F(900, size);
  ctx.textAlign = 'left';
  // lower text sits above the source/caption strap (bottom ~110 px)
  const yTop = pos === 'center' ? H / 2 - (lines.length * lh) / 2 + size * 0.85 : H - 190 - (lines.length - 1) * lh;
  lines.forEach((line, k) => {
    const t0 = at ? at[k] : 0.3 + k * 0.18;
    const u = ease.out(seg(t, t0, t0 + 0.6));
    const lw = ctx.measureText(line).width;
    const lx = pos === 'center' ? W / 2 - lw / 2 : M;
    ctx.globalAlpha = a * u;
    fillMarked(ctx, { text: line, from: 0 }, lx, yTop + k * lh + (1 - u) * 30, markRanges(line, mark), PM.ink, PM.accent);
  });
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------------------------
// kinetic: words punched in over footage one at a time, landing on the narration's word timings (timeline.json
// shot.words). shot.kinetic = { words: ["hell", "is", {"text": "OTHER PEOPLE", "match": "other people"},
// {"text": "us", "at": 1.2}], style: "stamp" | "slam" | "type" | "subtle", pos: "auto" | "left" | "right" | "lower",
// accent: ["people"] }. A word string is looked up (case/punctuation-insensitive, in order) in the shot's narration;
// "match" looks up other spoken words, "at" gives the time in seconds from the shot start.
//   stamp: a stack of big condensed words down one side, each stamped in (scale 1.5 -> 1 with overshoot)
//   slam:  one huge word at a time, replacing the previous, slammed in with a frame shake; placement varies
//   type:  bold lower-third words typed in with a wipe and a blinking caret, accent bar on the edge
//   subtle: smaller words that fade up in the lower third (quiet moments)
// ---------------------------------------------------------------------------------------------------------------

export const KINETIC_STYLES = ['stamp', 'slam', 'type', 'subtle'];
export const KINETIC_POS = ['auto', 'left', 'right', 'lower'];
const KIN_LEAD = 0.06; // a word lands a hair before its syllable
const KIN_INK = '#fbf8f2';
const KIN_FONT = (s) => `${s}px ${DISPLAY}`;
const wordKey = (s) => s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^a-z0-9']/g, '');
const strHash = (s) => {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
};

/** Validate a kinetic spec and time its words against the shot's narration words (video-time {w, start, end}). */
export function kineticPlan(k, words, shotStart, shotId) {
  const where = `kinetic (shot ${shotId})`;
  if (!Array.isArray(k?.words) || !k.words.length) throw new Error(`${where}: words is required`);
  const style = k.style ?? 'stamp', pos = k.pos ?? 'auto';
  if (!KINETIC_STYLES.includes(style)) throw new Error(`${where}: unknown style "${style}" (${KINETIC_STYLES.join(', ')})`);
  if (!KINETIC_POS.includes(pos)) throw new Error(`${where}: unknown pos "${pos}" (${KINETIC_POS.join(', ')})`);
  const spoken = (words ?? []).map((w) => ({ key: wordKey(w.w), t: w.start - shotStart }));
  const accent = new Set((k.accent ?? []).map(wordKey));
  const items = [];
  let from = 0;
  for (const e of k.words) {
    const o = typeof e === 'string' ? { text: e } : e;
    if (!o?.text) throw new Error(`${where}: every word needs text`);
    const item = { text: o.text, accent: o.text.split(/\s+/).some((x) => accent.has(wordKey(x))) };
    if (o.at != null) {
      item.t = o.at;
    } else {
      const toks = (o.match ?? o.text).split(/\s+/).map(wordKey).filter(Boolean);
      let hit = -1;
      for (let i = from; hit < 0 && i + toks.length <= spoken.length; i++) {
        if (toks.every((x, j) => spoken[i + j].key === x)) hit = i;
      }
      if (hit < 0) {
        throw new Error(`${where}: "${o.match ?? o.text}" is not in the narration after word ${from} ` +
          `("${spoken.slice(from).map((w) => w.key).join(' ')}"); use {"text", "match"} or {"text", "at"}`);
      }
      item.t = spoken[hit].t;
      from = hit + toks.length;
    }
    item.t = Math.max(0, item.t - KIN_LEAD);
    items.push(item);
  }
  const seed = strHash(shotId);
  // auto: stamp / type / subtle pick a side per shot; slam moves every word
  const side = pos === 'auto' && style !== 'slam' ? (seed % 2 ? 'left' : 'right') : pos;
  return { style, pos: side, items, seed, layout: null };
}

function kinScrim(ctx, side, a) {
  if (a <= 0.01) return;
  let g;
  if (side === 'left') g = ctx.createLinearGradient(0, 0, 1150, 0);
  else if (side === 'right') g = ctx.createLinearGradient(W, 0, W - 1150, 0);
  else g = ctx.createLinearGradient(0, H, 0, H - 560);
  g.addColorStop(0, `rgba(0,0,0,${0.55 * a})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

/** One word with a soft cast shadow and a short hard one (reads over any footage), then a crisp fill. */
function kinWord(ctx, text, x, y, color, blur = 34) {
  ctx.shadowColor = 'rgba(0,0,0,0.62)';
  ctx.shadowBlur = blur;
  ctx.shadowOffsetY = blur * 0.3;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = Math.max(2, blur * 0.12);
  ctx.shadowOffsetY = Math.max(2, blur * 0.15);
  ctx.fillText(text, x, y);
  ctx.shadowColor = 'rgba(0,0,0,0)';
  ctx.shadowOffsetX = ctx.shadowOffsetY = 0;
  ctx.fillText(text, x, y);
}

/** Words of a flowing block (type / subtle / stamp lower): wrapped lines, last baseline at `bottom`. */
function flowLayout(ctx, texts, font, size, maxW, side, bottom) {
  ctx.font = font(size);
  const space = ctx.measureText(' ').width;
  const lines = [[]];
  let lw = 0;
  texts.forEach((text, i) => {
    const w = ctx.measureText(text).width;
    if (lines.at(-1).length && lw + space + w > maxW) { lines.push([]); lw = 0; }
    lines.at(-1).push({ i, text, w, x: lw ? lw + space : 0 });
    lw = (lw ? lw + space : 0) + w;
  });
  const lh = size * 1.12, out = [];
  lines.forEach((ln, k) => {
    const width = ln.at(-1).x + ln.at(-1).w;
    const x0 = side === 'right' ? W - M - width : M + (side === 'left' || side === 'lower' ? 30 : 0);
    for (const wd of ln) out[wd.i] = { text: wd.text, w: wd.w, x: x0 + wd.x, y: bottom - (lines.length - 1 - k) * lh, size };
  });
  return out;
}

const KIN_LAYOUT = {
  stamp(ctx, plan) {
    const texts = plan.items.map((it) => it.text.toUpperCase());
    if (plan.pos === 'lower') {
      let size = 150;
      for (; size > 80; size -= 6) {
        ctx.font = KIN_FONT(size);
        if (ctx.measureText(texts.join(' ')).width <= 2 * (W - 2 * M - 60)) break;
      }
      return flowLayout(ctx, texts, KIN_FONT, size, W - 2 * M - 60, 'lower', H - 190);
    }
    // a stack down one side: long words fill the column, short ones stay smaller
    const colW = 760, gap = 18;
    let rows = texts.map((text) => {
      ctx.font = KIN_FONT(100);
      const size = clamp((100 * colW) / ctx.measureText(text).width, 72, text.length <= 3 ? 120 : 240);
      return { text, size };
    });
    const measure = () => rows.map((r) => {
      ctx.font = KIN_FONT(r.size);
      const m = ctx.measureText(r.text);
      return { ...r, w: m.width, asc: m.actualBoundingBoxAscent };
    });
    rows = measure();
    const total = () => rows.reduce((a, r) => a + r.asc, 0) + gap * (rows.length - 1);
    if (total() > H - 300) {
      const k = (H - 300) / total();
      rows = rows.map((r) => ({ ...r, size: r.size * k }));
      rows = measure();
    }
    let y = H * 0.47 - total() / 2;
    return rows.map((r) => {
      y += r.asc;
      const out = { ...r, x: plan.pos === 'right' ? W - M - r.w : M, y };
      y += gap;
      return out;
    });
  },
  slam(ctx, plan) {
    const anchors = {
      left: { x: M, y: H * 0.58, align: 'left' },
      right: { x: W - M, y: H * 0.58, align: 'right' },
      lower: { x: M, y: H - 170, align: 'left' },
      high: { x: W - M, y: H * 0.36, align: 'right' },
    };
    const cycle = ['left', 'right', 'lower', 'high'];
    let prev = -1;
    return plan.items.map((it, i) => {
      let a = plan.pos;
      if (a === 'auto') {
        let k = (plan.seed + i * 7) % cycle.length;
        if (k === prev) k = (k + 1) % cycle.length;
        prev = k;
        a = cycle[k];
      }
      const text = it.text.toUpperCase();
      ctx.font = KIN_FONT(100);
      const size = clamp((100 * 1050) / ctx.measureText(text).width, 140, 300);
      ctx.font = KIN_FONT(size);
      const m = ctx.measureText(text);
      const A = anchors[a];
      return { text, size, w: m.width, asc: m.actualBoundingBoxAscent, x: A.align === 'right' ? A.x - m.width : A.x, y: A.y };
    });
  },
  type(ctx, plan) {
    return flowLayout(ctx, plan.items.map((it) => it.text), (s) => F(800, s), 76, 1250, plan.pos, H - 200);
  },
  subtle(ctx, plan) {
    return flowLayout(ctx, plan.items.map((it) => it.text), (s) => F(600, s), 56, 1150, plan.pos, H - 190);
  },
};

const KIN_DRAW = {
  stamp(ctx, t, plan) {
    kinScrim(ctx, plan.pos, seg(t, plan.items[0].t - 0.05, plan.items[0].t + 0.2));
    plan.items.forEach((it, i) => {
      const age = t - it.t;
      if (age < 0) return;
      const P = plan.layout[i];
      const s = lerp(1.5, 1, ease.outBack(seg(age, 0, 0.16)));
      const rot = (rng(plan.seed + i)() - 0.5) * 0.05;
      ctx.save();
      ctx.globalAlpha = seg(age, 0, 0.04);
      ctx.translate(P.x + P.w / 2, P.y - P.size * 0.36);
      ctx.rotate(rot);
      ctx.scale(s, s);
      ctx.font = KIN_FONT(P.size);
      kinWord(ctx, P.text, -P.w / 2, P.size * 0.36, it.accent ? PM.accent : KIN_INK, Math.min(40, P.size * 0.2));
      ctx.restore();
    });
  },
  slam(ctx, t, plan) {
    let i = -1;
    plan.items.forEach((it, k) => { if (t >= it.t) i = k; });
    if (i < 0) return;
    const it = plan.items[i], P = plan.layout[i], age = t - it.t;
    const u = seg(age, 0, 0.1);
    const s = (1 + 1.3 * (1 - u * u)) * (1 + 0.06 * Math.sin(Math.PI * seg(age, 0.1, 0.26)));
    const cx = P.x + P.w / 2, cy = P.y - P.asc / 2;
    ctx.font = KIN_FONT(P.size);
    const color = it.accent ? PM.accent : KIN_INK;
    if (u < 1) { // speed trail on the way in
      ctx.save();
      ctx.globalAlpha = 0.2 * (1 - u);
      ctx.translate(cx, cy);
      ctx.scale(s * 1.18, s * 1.18);
      ctx.fillStyle = color;
      ctx.fillText(P.text, -P.w / 2, P.asc / 2);
      ctx.restore();
    }
    ctx.save();
    ctx.globalAlpha = seg(age, 0, 0.03);
    ctx.translate(cx, cy);
    ctx.scale(s, s);
    kinWord(ctx, P.text, -P.w / 2, P.asc / 2, color, 40);
    ctx.restore();
  },
  type(ctx, t, plan) {
    const first = plan.items[0].t;
    kinScrim(ctx, 'lower', 0.8 * seg(t, first - 0.05, first + 0.2));
    const L = plan.layout;
    const top = Math.min(...L.map((P) => P.y)) - L[0].size * 0.8, bottom = Math.max(...L.map((P) => P.y)) + L[0].size * 0.2;
    const grow = ease.out(seg(t, first - 0.05, first + 0.25));
    if (grow > 0) { // accent bar on the block's outer edge
      ctx.fillStyle = PM.accent;
      const bx = plan.pos === 'right' ? W - M + 18 : M;
      ctx.fillRect(bx, bottom - (bottom - top) * grow, 8, (bottom - top) * grow);
    }
    ctx.font = F(800, L[0].size);
    let last = null;
    plan.items.forEach((it, i) => {
      const age = t - it.t;
      if (age < 0) return;
      const P = L[i];
      const r = ease.out(seg(age, 0, 0.08));
      ctx.save();
      ctx.beginPath();
      ctx.rect(P.x - 20, P.y - P.size * 1.2, (P.w + 40) * r, P.size * 1.6);
      ctx.clip();
      kinWord(ctx, it.text, P.x, P.y, it.accent ? PM.accent : KIN_INK, 18);
      ctx.restore();
      last = { P, age };
    });
    if (last) { // caret after the newest word: solid while typing, then blinking
      const on = t - plan.items.at(-1).t < 0.3 || last.age < 0.3 || (t * 2) % 1 < 0.6;
      if (on) {
        ctx.fillStyle = PM.accent;
        ctx.fillRect(last.P.x + last.P.w + 12, last.P.y - last.P.size * 0.72, last.P.size * 0.42, last.P.size * 0.78);
      }
    }
  },
  subtle(ctx, t, plan) {
    const first = plan.items[0].t;
    kinScrim(ctx, 'lower', 0.6 * seg(t, first - 0.1, first + 0.3));
    ctx.font = F(600, plan.layout[0].size);
    plan.items.forEach((it, i) => {
      const age = t - it.t;
      if (age < 0) return;
      const P = plan.layout[i];
      const u = ease.out(seg(age, 0, 0.22));
      ctx.save();
      ctx.globalAlpha = u;
      kinWord(ctx, it.text, P.x, P.y + (1 - u) * 16, it.accent ? PM.accent : KIN_INK, 16);
      ctx.restore();
    });
  },
};

/** Draw a kinetic plan at shot time t. */
export function kineticOverlay(ctx, t, plan) {
  plan.layout ??= KIN_LAYOUT[plan.style](ctx, plan);
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  KIN_DRAW[plan.style](ctx, t, plan);
  ctx.restore();
}

/** Frame shake caused by slammed / stamped words at shot time t: {x, y} in px, or null. */
export function kineticShake(t, plan) {
  const amp = plan.style === 'slam' ? 16 : plan.style === 'stamp' ? 6 : 0;
  if (!amp) return null;
  const hit = plan.style === 'slam' ? 0.1 : 0.05; // impact moment after the word appears
  let x = 0, y = 0;
  plan.items.forEach((it, i) => {
    const age = t - it.t - hit;
    if (age < 0 || age > 0.3) return;
    const a = amp * (1 - age / 0.3) ** 2;
    x += Math.sin(age * 95 + i * 1.7) * a;
    y += Math.cos(age * 83 + i * 2.3) * a * 0.7;
  });
  return x || y ? { x, y } : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Dialogue subtitle: the show's own line, burned in while its audio plays (fair use rule 16: on-screen subtitle).
// ---------------------------------------------------------------------------------------------------------------

/** `a`, `b` = start / end of the line in shot time. */
export function dialogueSubtitle(ctx, t, { text, speaker }, a, b) {
  const vis = Math.min(seg(t, a - 0.06, a + 0.04), 1 - seg(t, b + 0.12, b + 0.22));
  if (vis <= 0) return;
  ctx.save();
  ctx.globalAlpha = vis;
  ctx.font = F(600, 46);
  const lines = wrap(ctx, text, 1400).map((l) => l.text);
  const lh = 58, base = H - 175;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  lines.forEach((line, k) => {
    const y = base - (lines.length - 1 - k) * lh;
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(0,0,0,0.82)';
    ctx.strokeText(line, W / 2, y);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(line, W / 2, y);
  });
  if (speaker) {
    ctx.font = F(800, 30);
    const y = base - (lines.length - 1) * lh - 56;
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    const label = speaker.toUpperCase();
    ctx.strokeText(label, W / 2, y);
    ctx.fillStyle = PM.accent;
    ctx.fillText(label, W / 2, y);
  }
  ctx.restore();
}

/** Lines of one subtitle cue: "A / B" (two speakers) -> "- A", "- B"; otherwise wrapped to the subtitle width. */
function cueLines(ctx, text) {
  const turns = text.split(/\s+\/\s+/);
  if (turns.length > 1) return turns.map((x) => `- ${x.trim()}`);
  return text.split('\n').flatMap((p) => wrap(ctx, p.trim(), 1500).map((l) => l.text));
}

/**
 * TV-style subtitles of a show line: one short cue at a time, timed to the words, no speaker label, no fade.
 * A cue stays up through a pause shorter than CUE_BRIDGE before the next one (no flicker between cues).
 * cues = [{ start, end, text }] in source-file seconds; `at(src)` maps a source time to shot time.
 */
const CUE_BRIDGE = 0.5;
export function dialogueCues(ctx, t, cues, at) {
  const cue = cues.find((c, k) => {
    const next = cues[k + 1];
    const end = next && next.start - c.end < CUE_BRIDGE ? next.start : c.end;
    return t >= at(c.start) - 1e-6 && t < at(end);
  });
  if (!cue) return;
  ctx.save();
  ctx.font = F(600, 44);
  const lines = cueLines(ctx, cue.text);
  const lh = 56, base = H - 168; // last line just above the lower-third source tag (look.js sourceTag, top at H - 142)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  lines.forEach((line, k) => {
    const y = base - (lines.length - 1 - k) * lh;
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 10;
    ctx.lineWidth = 7;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.strokeText(line, W / 2, y);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(line, W / 2, y);
  });
  ctx.restore();
}

export const ESSAY_SHOT_TYPES = {
  clip, quote, title, comments, bars, hookWall, split, columns, clock,
  chat, feed, stat, lineChart, ladder, inbox, newsCard, points,
};

// ---------------------------------------------------------------------------------------------------------------
// Modern variants of the older essay shots (same props), used when the episode has "look": "modern".
// ---------------------------------------------------------------------------------------------------------------

/** comments (modern): 1-3 anonymous cards, each with an optional `meta` line (e.g. "Forum · June 2026"). */
function commentsModern(ctx, t, d, { items, header }) {
  if (!items?.length) throw new Error('comments: items is required');
  if (items.length > 3) throw new Error(`comments (modern look): at most 3 cards per shot, got ${items.length}; split the shot`);
  modernBg(ctx);
  const cw = 1280, x = (W - cw) / 2, pad = 44, av = 60, gap = 30;
  const tx = x + pad * 2 + av, textW = cw - pad * 3 - av;
  const headH = header ? 100 : 0;
  let fs = items.length === 1 ? 58 : 44, cards, total; // a lone comment reads as a pull-quote
  for (;;) {
    ctx.font = F(500, fs);
    cards = items.map((it) => {
      const lines = wrap(ctx, it.text, textW);
      return { ...it, lines, h: pad + 40 + 26 + lines.length * fs * 1.36 + pad - fs * 0.3 };
    });
    total = cards.reduce((s, c) => s + c.h, 0) + gap * (cards.length - 1) + headH;
    if (total <= H - 180 || fs <= 34) break;
    fs -= 2;
  }
  const out = 1 - seg(t, d - 0.45, d - 0.12);
  const step = Math.min(0.9, (d * 0.55) / cards.length);
  ctx.save();
  push(ctx, 1 + 0.025 * ease.smooth(seg(t, 0, d)));
  let y = (H - total) / 2;
  if (header) {
    ctx.globalAlpha = seg(t, 0, 0.5) * out;
    ctx.fillStyle = PM.accent;
    ctx.fillRect(x, y + 6, 8, 30);
    kicker(ctx, header, x + 26, y + 32, PM.dim, 26);
    y += headH;
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  cards.forEach((c, i) => {
    const u = ease.out(seg(t, 0.3 + i * step, 0.3 + i * step + 0.55));
    const cy = y + (1 - u) * 40;
    y += c.h + gap;
    if (u <= 0) return;
    ctx.save();
    ctx.globalAlpha = u * out;
    roundRect(ctx, x, cy, cw, c.h, 22);
    ctx.fillStyle = PM.panel;
    ctx.fill();
    ctx.strokeStyle = PM.line;
    ctx.lineWidth = 2;
    ctx.stroke();
    const ax = x + pad + av / 2, ayc = cy + pad + av / 2 - 6;
    ctx.fillStyle = PM.faint;
    ctx.beginPath();
    ctx.arc(ax, ayc, av / 2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#5a5e68';
    ctx.beginPath();
    ctx.arc(ax, ayc - av * 0.1, av * 0.17, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ax, ayc + av * 0.45, av * 0.3, Math.PI, TAU);
    ctx.fill();
    ctx.font = F(700, 26);
    ctx.fillStyle = PM.ink;
    ctx.fillText('Anonymous', tx, cy + pad + 26);
    if (c.meta) {
      const nw = ctx.measureText('Anonymous').width;
      ctx.font = F(500, 26);
      ctx.fillStyle = PM.dim;
      fitText(ctx, `·  ${c.meta}`, tx + nw + 16, cy + pad + 26, textW - nw - 16);
    }
    ctx.font = F(500, fs);
    ctx.fillStyle = PM.ink;
    c.lines.forEach((l, j) => ctx.fillText(l.text, tx, cy + pad + 40 + 26 + fs * 0.8 + j * fs * 1.36));
    ctx.restore();
  });
  ctx.restore();
}

/** bars (modern): same props as bars; `accent` items in the warm accent, `cool` items (AI) in the cool colour. */
function barsModern(ctx, t, d, { title: ttl, items, unit, source }) {
  if (!items?.length) throw new Error('bars: items is required');
  modernBg(ctx);
  const out = 1 - seg(t, d - 0.45, d - 0.12);
  const L = 220, R = W - 220;
  ctx.save();
  push(ctx, 1 + 0.025 * ease.smooth(seg(t, 0, d)));
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  let y = 190;
  if (ttl) {
    ctx.globalAlpha = out * ease.out(seg(t, 0.05, 0.55));
    ctx.font = F(700, fitSize(ctx, [ttl], (s) => F(700, s), 60, R - L));
    ctx.fillStyle = PM.ink;
    ctx.fillText(ttl, L, y);
    if (unit) {
      ctx.font = F(400, 30);
      ctx.fillStyle = PM.dim;
      ctx.fillText(unit, L, y + 52);
    }
    y += unit ? 120 : 80;
  }
  const n = items.length;
  const rowH = Math.min(130, (H - y - 150) / n), barH = Math.min(52, rowH * 0.5);
  const ls = fitSize(ctx, items.map((i) => i.label), (s) => F(600, s), 36, 460, 22);
  ctx.font = F(600, ls);
  const lw = Math.min(500, Math.max(...items.map((i) => ctx.measureText(i.label).width)) + 44);
  const bx = L + lw, bw = R - bx - 180;
  const max = Math.max(...items.map((i) => i.value)) || 1;
  const step = Math.min(0.35, (d * 0.45) / n);
  items.forEach((it, i) => {
    const ry = y + i * rowH + (rowH - barH) / 2;
    const u = ease.out(seg(t, 0.4 + i * step, 1.4 + i * step));
    const color = it.accent ? PM.accent : it.cool ? PM.cool : rgba(PM.ink, 0.78);
    ctx.globalAlpha = out * seg(t, 0.3 + i * step, 0.6 + i * step);
    ctx.font = F(600, ls);
    ctx.fillStyle = it.accent || it.cool ? PM.ink : PM.dim;
    ctx.textBaseline = 'middle';
    ctx.fillText(it.label, L, ry + barH / 2);
    roundRect(ctx, bx, ry, bw, barH, barH / 2);
    ctx.fillStyle = PM.panel;
    ctx.fill();
    const w = Math.max(barH, bw * (it.value / max) * u);
    roundRect(ctx, bx, ry, w, barH, barH / 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.font = F(800, Math.round(barH * 0.8));
    ctx.fillStyle = it.accent ? PM.accent : it.cool ? PM.cool : PM.ink;
    ctx.globalAlpha *= seg(u, 0.5, 1);
    ctx.fillText(it.display ?? String(it.value), bx + w + 24, ry + barH / 2 + 2);
  });
  if (source) {
    ctx.globalAlpha = out * seg(t, 1, 1.6);
    ctx.font = F(400, 24);
    ctx.fillStyle = PM.dim;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(source, L, H - 80);
  }
  ctx.restore();
}

/** Shot types that look different under "look": "modern" (same props as their default versions). */
export const MODERN_SHOT_TYPES = {
  title: (ctx, t, d, p) => titleShot(ctx, t, d, p, TITLE_STYLE.modern),
  quote: (ctx, t, d, p) => quoteShot(ctx, t, d, p, QUOTE_STYLE.modern),
  comments: commentsModern,
  bars: barsModern,
};
