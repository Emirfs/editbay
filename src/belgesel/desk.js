// "Desk": the fictional office OS of the Harman look (port of stil_lab/hibrit/masaustu/ui.js, made time-based).
// Design: graphite surfaces, warm paper ink, Inter, 12 px window radii, soft two-layer shadows; the accent #FF5A36
// marks only the never-finishing task (menu-bar progress), the inbox counter and the notification dot.
// Two entry points:
//   shot type "desk" (no footage)            -> DESK_SHOT_TYPES.desk(ctx, t, d, p) with p.desk = the spec below
//   clip prop "desk" (essay_shots.js clip()) -> drawDesk(ctx, t, d, spec, frame), frame = { canvas, sx, sy, sw, sh }
//                                               (the clip's graded W×H frame + the clip camera's source rect)
// Everything is drawn in LOGICAL units of a (W/scale)×(H/scale) desktop (1536×864 at the default scale 1.25), then
// finished (halation from a 1/8-size blur + 6 % vignette) and drawn opaque over the whole frame. Times = seconds
// from the part start.
// Spec ("desk": {...}):
//   scale 1.25 | clock "Mon 9:04 AM" | {from, to, at, until} (minutes tick linearly) | task 0.99 (menu-bar progress)
//   wallpaper "dawn" | "night" | dim 0 | {from, to, at, dur} (black level over everything)
//   windows [{ id, kind: player|calendar|inbox|sheet|note, title, meta, x, y, w, h, open, close, minimize, focus }]
//     player:   aspect (16/9 default; content height = w / aspect), the clip frame cover-cropped into it
//     calendar: view day|week, day "MONDAY", events [{day 0..5, start "06:30", end "07:15", label, at}],
//               hours [6, 18] (optional row range), copyWeek {at, dur}, rename [{event, at, label}]
//     inbox:    items [{from, subject, at, time}] (newest on top), base (count already unread, default 0)
//     sheet:    rows [[week, day, done, target, delta, note]…] (optional)
//     note:     lines ["look up."] (sticky note; w/h default 210×190)
//   toast {app, title, body, at, type, when, snooze {at, options [{text, at}], pick, pickAt}}
//   cursor [{at, x, y}…] (ease in-out between keyframes), click [t…]
//   minimizeAll t | icons true | [{kind: video|sheet|doc|folder, label}]
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { join } from 'node:path';
import { clamp, ease, lerp, seg } from '../lib/util.js';
import { H, W } from './look.js';

if (typeof Bun !== 'undefined') GlobalFonts.registerFromPath(join(import.meta.dir, '../../assets/fonts/Caveat-SemiBold.ttf'), 'Caveat Desk');

const ACCENT = '#FF5A36';
const INK = [236, 232, 225]; // warm paper
const ink = (a = 1) => `rgba(${INK[0]},${INK[1]},${INK[2]},${a})`;
const SURF = { body: '#131416', bar: '#202125', barDim: '#1A1B1E', strip: '#17181B', card: 'rgba(22,23,26,0.82)', side: '#16171A' };
const WEIGHT = { r: 400, sb: 600, b: 700 };
const font = (w, px) => `${WEIGHT[w]} ${px}px Inter`;
const MENU_H = 34, TITLE_H = 40, STRIP_H = 44, SHELF_H = 44;
const APP = { player: 'Player', calendar: 'Calendar', inbox: 'Mail', sheet: 'Sheets', note: 'Notes' };
const ICON = { player: 'film', calendar: 'cal', inbox: 'mail', sheet: 'grid', note: 'doc' };
const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const OPEN_DUR = 0.25, CLOSE_DUR = 0.2, MIN_DUR = 0.35, DROP_DUR = 0.18;

// ---------------------------------------------------------------- primitives

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function text(ctx, s, x, y, { f = font('r', 14), c = ink(0.92), align = 'left', base = 'middle', ls = 0 } = {}) {
  ctx.font = f; ctx.fillStyle = c; ctx.textAlign = align; ctx.textBaseline = base;
  if (!ls) { ctx.fillText(s, x, y); return; }
  // letter-spaced caps drawn glyph by glyph (canvas letterSpacing is not reliable across backends)
  const ws = [...s].map((ch) => ctx.measureText(ch).width);
  const total = ws.reduce((a, b) => a + b, 0) + ls * (ws.length - 1);
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  ctx.textAlign = 'left';
  [...s].forEach((ch, i) => { ctx.fillText(ch, cx, y); cx += ws[i] + ls; });
}

const measure = (ctx, s, f) => { ctx.font = f; return ctx.measureText(s).width; };

/** Soft two-layer drop shadow under a rounded rect (k scales the opacity). Each layer is a cached 9-slice sprite
 *  (blurring a large rect every frame is the slowest thing on the desk). */
function shadow(ctx, x, y, w, h, r, k = 1) {
  if (k <= 0.01) return;
  ctx.save();
  for (const [oy, blur, a] of [[2, 6, 0.35], [22, 48, 0.5]]) {
    ctx.globalAlpha *= a * k;
    nineSlice(ctx, shadowSprite(blur, r), x, y + oy, w, h);
    ctx.globalAlpha /= a * k;
  }
  ctx.restore();
}

const sprites = new Map();
const SPRITE_RES = 2; // sprite pixels per logical unit (the desk is drawn at 1.25×)

/** Blurred black rounded rect: pad p = blur extent around a (2r+8)² core; corners E = p + r + 4. */
function shadowSprite(blur, r) {
  const key = `${blur}/${r}`;
  if (sprites.has(key)) return sprites.get(key);
  const p = blur + 2, core = 2 * r + 8, S = 2 * p + core;
  const c = createCanvas(Math.ceil(S * SPRITE_RES), Math.ceil(S * SPRITE_RES)), g = c.getContext('2d');
  g.scale(SPRITE_RES, SPRITE_RES);
  g.filter = `blur(${(blur / 2) * SPRITE_RES}px)`;
  g.fillStyle = '#000'; rr(g, p, p, core, core, r); g.fill();
  const s = { c, p, E: p + r + 4, S };
  sprites.set(key, s);
  return s;
}

function nineSlice(ctx, { c, p, E, S }, x, y, w, h) {
  const X = [x - p, x - p + E, x + w + p - E, x + w + p], Y = [y - p, y - p + E, y + h + p - E, y + h + p];
  if (X[2] < X[1] || Y[2] < Y[1]) { ctx.drawImage(c, X[0], Y[0], X[3] - X[0], Y[3] - Y[0]); return; }
  const k = SPRITE_RES, U = [0, E * k, (S - E) * k, S * k];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
    ctx.drawImage(c, U[i], U[j], U[i + 1] - U[i], U[j + 1] - U[j], X[i], Y[j], X[i + 1] - X[i], Y[j + 1] - Y[j]);
  }
}

/** Frosted card used by the shelf, toasts and menus. */
function card(ctx, x, y, w, h, r = 14, k = 0.6) {
  shadow(ctx, x, y, w, h, r, k);
  rr(ctx, x, y, w, h, r); ctx.fillStyle = SURF.card; ctx.fill();
  rr(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r); ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 1; ctx.stroke();
}

/** 1.5 px line glyphs in a 16 px box. */
function glyph(ctx, kind, x, y, c = ink(0.6), s = 1) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.strokeStyle = c; ctx.fillStyle = c; ctx.lineWidth = 1.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  if (kind === 'min') { ctx.moveTo(-5, 0); ctx.lineTo(5, 0); ctx.stroke(); }
  else if (kind === 'max') { rr(ctx, -5, -5, 10, 10, 1.5); ctx.stroke(); }
  else if (kind === 'close') { ctx.moveTo(-4.5, -4.5); ctx.lineTo(4.5, 4.5); ctx.moveTo(4.5, -4.5); ctx.lineTo(-4.5, 4.5); ctx.stroke(); }
  else if (kind === 'pause') { ctx.fillRect(-5, -6, 3.5, 12); ctx.fillRect(1.5, -6, 3.5, 12); }
  else if (kind === 'play') { ctx.moveTo(-4, -6.5); ctx.lineTo(6.5, 0); ctx.lineTo(-4, 6.5); ctx.closePath(); ctx.fill(); }
  else if (kind === 'full') {
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.moveTo(a * 6, b * 2); ctx.lineTo(a * 6, b * 6); ctx.lineTo(a * 2, b * 6); }
    ctx.stroke();
  } else if (kind === 'vol') {
    ctx.moveTo(-6, -2.5); ctx.lineTo(-3, -2.5); ctx.lineTo(1, -6); ctx.lineTo(1, 6); ctx.lineTo(-3, 2.5); ctx.lineTo(-6, 2.5); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(1, 0, 5.5, -0.8, 0.8); ctx.stroke();
  } else if (kind === 'film') {
    rr(ctx, -6, -5, 12, 10, 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-1.5, -2.2); ctx.lineTo(2.5, 0); ctx.lineTo(-1.5, 2.2); ctx.closePath(); ctx.fill();
  } else if (kind === 'grid') {
    rr(ctx, -6, -6, 12, 12, 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-6, -1.5); ctx.lineTo(6, -1.5); ctx.moveTo(-1.5, -6); ctx.lineTo(-1.5, 6); ctx.stroke();
  } else if (kind === 'mail') {
    rr(ctx, -7, -5, 14, 10, 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-6, -4); ctx.lineTo(0, 1); ctx.lineTo(6, -4); ctx.stroke();
  } else if (kind === 'cal') {
    rr(ctx, -6.5, -5.5, 13, 12, 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-6.5, -1.5); ctx.lineTo(6.5, -1.5); ctx.moveTo(-3, -7.5); ctx.lineTo(-3, -4); ctx.moveTo(3, -7.5); ctx.lineTo(3, -4); ctx.stroke();
  } else if (kind === 'doc') {
    ctx.moveTo(-5, -7); ctx.lineTo(2, -7); ctx.lineTo(5.5, -3.5); ctx.lineTo(5.5, 7); ctx.lineTo(-5, 7); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-2.5, 0); ctx.lineTo(3, 0); ctx.moveTo(-2.5, 3.5); ctx.lineTo(3, 3.5); ctx.stroke();
  } else if (kind === 'search') { ctx.arc(-1, -1, 4.5, 0, Math.PI * 2); ctx.moveTo(2.4, 2.4); ctx.lineTo(6, 6); ctx.stroke(); }
  else if (kind === 'wifi') {
    for (const r of [3, 6.5, 10]) { ctx.beginPath(); ctx.arc(0, 5, r, -Math.PI * 0.78, -Math.PI * 0.22); ctx.stroke(); }
  } else if (kind === 'bell') {
    ctx.moveTo(-5.5, 3.5); ctx.quadraticCurveTo(-4.5, 1, -4.5, -1.5); ctx.arc(0, -1.5, 4.5, Math.PI, 0); ctx.quadraticCurveTo(4.5, 1, 5.5, 3.5); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-1.6, 6); ctx.lineTo(1.6, 6); ctx.stroke();
  } else if (kind === 'chev') { ctx.moveTo(-3.5, -1.5); ctx.lineTo(0, 2); ctx.lineTo(3.5, -1.5); ctx.stroke(); }
  ctx.restore();
}

/** The OS mark: a small disc resting on a slope (the boulder, quietly). */
function osMark(ctx, x, y, c) {
  ctx.save(); ctx.fillStyle = c; ctx.strokeStyle = c; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x - 10, y + 7); ctx.lineTo(x + 10, y - 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(x - 1.6, y - 3.4, 4.4, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------- time helpers

/** "Mon 9:04 AM" -> { day: "Mon", min: 544 }. */
function parseClock(s) {
  const m = /^\s*(\w+)\s+(\d{1,2}):(\d{2})\s*(AM|PM)\s*$/i.exec(s);
  if (!m) throw new Error(`desk: clock "${s}" must look like "Mon 9:04 AM"`);
  return { day: m[1], min: (Number(m[2]) % 12) * 60 + Number(m[3]) + (m[4].toUpperCase() === 'PM' ? 720 : 0) };
}

function fmtClock(day, min) {
  const h24 = Math.floor(min / 60) % 24, mm = Math.floor(min % 60);
  return `${day} ${h24 % 12 || 12}:${String(mm).padStart(2, '0')} ${h24 < 12 ? 'AM' : 'PM'}`;
}

function clockAt(c, t) {
  if (c === undefined) return 'Mon 9:04 AM';
  if (typeof c === 'string') return c;
  const a = parseClock(c.from), b = parseClock(c.to ?? c.from);
  const at = c.at ?? 0, until = c.until ?? at + 1;
  return fmtClock(a.day, lerp(a.min, b.min, seg(t, at, until)));
}

/** "06:30" -> 6.5 hours. */
const hours = (s) => { const [h, m] = String(s).split(':').map(Number); return h + (m || 0) / 60; };

/** Number or {from, to, at, dur} -> value at t. */
function tween(v, t, dflt = 0) {
  if (v === undefined) return dflt;
  if (typeof v === 'number') return v;
  return lerp(v.from ?? 0, v.to ?? 0, ease.inOut(seg(t, v.at ?? 0, (v.at ?? 0) + (v.dur ?? 0.6))));
}

// ---------------------------------------------------------------- wallpaper (cached graded still)

const WALL_CROP = 'crop=880:495:1040:250'; // dawn sky + cloud sea right of the runner (1920×1080 source still)
const wallCache = {};

/** Times <= 0 (or absent) mean "already happened at the part start": no animation (state carried across cuts). */
const done = (at) => at === undefined || at <= 0;
const anim = (t, at, dur) => (done(at) ? 1 : seg(t, at, at + dur));

/** Pointwise footage grade of the Masaüstü prototype (grade.js gradeFrame), applied once to the still. */
function gradePixels(d, night) {
  const curve = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const x = i / 255, s = x * x * (3 - 2 * x);
    curve[i] = 0.04 + (x + (s - x) * 0.32) * 0.91;
  }
  for (let i = 0; i < d.length; i += 4) {
    let r = curve[d[i]], g = curve[d[i + 1]], b = curve[d[i + 2]];
    const L = 0.2126 * r + 0.7152 * g + 0.0722 * b, ws = (1 - L) * (1 - L), wh = L * L;
    r *= 1 + 0.035 * wh - 0.035 * ws; g *= 1 + 0.008 * wh - 0.004 * ws; b *= 1 - 0.055 * wh + 0.05 * ws;
    const L2 = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    r = L2 + (r - L2) * 0.85; g = L2 + (g - L2) * 0.85; b = L2 + (b - L2) * 0.85;
    if (night) { const n = L2 * 0.42; r = n * 0.62 + r * 0.08; g = n * 0.78 + g * 0.08; b = n * 1.1 + b * 0.1; }
    d[i] = r * 255; d[i + 1] = g * 255; d[i + 2] = b * 255;
  }
}

/** W×H wallpaper canvas (blurred, graded, darkened toward the bottom). Bun: from assets/desk/hill-dawn.jpg;
 *  browser editor: a drawn dusk gradient. */
function wallpaper(kind) {
  const key = `${kind}:${W}x${H}`;
  if (wallCache[key]) return wallCache[key];
  const night = kind === 'night';
  const c = createCanvas(W, H), g = c.getContext('2d');
  const px = typeof Bun !== 'undefined' ? stillPixels() : null;
  if (px) {
    const img = g.createImageData(W, H);
    img.data.set(px);
    gradePixels(img.data, night);
    g.putImageData(img, 0, 0);
  } else {
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, night ? '#1a2230' : '#7d8d96'); sky.addColorStop(0.45, night ? '#20242c' : '#b59a7e'); sky.addColorStop(1, night ? '#0c0e12' : '#4d4a46');
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
  }
  const v = g.createLinearGradient(0, 0, 0, H);
  const k = night ? 1.15 : 1;
  v.addColorStop(0, `rgba(8,10,14,${0.46 * k})`); v.addColorStop(0.5, `rgba(8,10,14,${0.5 * k})`); v.addColorStop(1, `rgba(6,7,9,${Math.min(0.9, 0.74 * k)})`);
  g.fillStyle = v; g.fillRect(0, 0, W, H);
  return (wallCache[key] = c);
}

function stillPixels() {
  const still = join(import.meta.dir, '../../assets/desk/hill-dawn.jpg');
  if (!Bun.file(still).size) throw new Error(`desk: wallpaper still missing: ${still}`);
  const r = Bun.spawnSync(['ffmpeg', '-v', 'error', '-i', still, '-vf', `${WALL_CROP},scale=${W}:${H}:flags=lanczos,gblur=sigma=3`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-']);
  if (r.exitCode !== 0 || r.stdout.length !== W * H * 4) throw new Error(`desk: could not decode ${still}: ${r.stderr}`);
  return r.stdout;
}

// ---------------------------------------------------------------- desktop furniture

function menubar(ctx, LW, { app, clock, task }) {
  ctx.fillStyle = 'rgba(10,11,13,0.62)'; ctx.fillRect(0, 0, LW, MENU_H);
  ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fillRect(0, MENU_H - 1, LW, 1);
  osMark(ctx, 30, 17, ink(0.95));
  text(ctx, 'Desk', 50, 17.5, { f: font('b', 14), c: ink(0.96) });
  let x = 50 + measure(ctx, 'Desk', font('b', 14)) + 22;
  text(ctx, app, x, 17.5, { f: font('sb', 14), c: ink(0.9) });
  x += measure(ctx, app, font('sb', 14)) + 22;
  for (const m of ['File', 'Edit', 'View', 'Window', 'Help']) {
    text(ctx, m, x, 17.5, { f: font('r', 14), c: ink(0.78) });
    x += measure(ctx, m, font('r', 14)) + 22;
  }
  let rx = LW - 24;
  text(ctx, clock, rx, 17.5, { f: font('sb', 14), c: ink(0.92), align: 'right' });
  rx -= measure(ctx, clock, font('sb', 14)) + 26;
  glyph(ctx, 'search', rx, 17, ink(0.8)); rx -= 32;
  glyph(ctx, 'wifi', rx, 15, ink(0.8)); rx -= 30;
  const pct = `${Math.floor(task * 100)}%`;
  text(ctx, pct, rx, 17.5, { f: font('sb', 13), c: ink(0.85), align: 'right' });
  rx -= measure(ctx, pct, font('sb', 13)) + 10;
  const bw = 54;
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; rr(ctx, rx - bw, 15, bw, 5, 2.5); ctx.fill();
  ctx.fillStyle = ACCENT; rr(ctx, rx - bw, 15, bw * task, 5, 2.5); ctx.fill();
}

/** Shelf tab layout (left-aligned, one per present window); returns [{w, x, y, w, h, state}]. */
function shelfLayout(ctx, LH, wins) {
  const y = LH - SHELF_H - 12;
  let x = 24;
  return wins.map((w) => {
    const f = font(w.state === 'focus' ? 'sb' : 'r', 13);
    const tw = 44 + measure(ctx, w.title, f) + 18;
    const tab = { win: w, x, y, w: tw, h: SHELF_H, f };
    x += tw + 8;
    return tab;
  });
}

function shelf(ctx, tabs) {
  for (const { win, x, y, w, h, f } of tabs) {
    card(ctx, x, y, w, h, 10);
    if (win.state === 'focus') { rr(ctx, x, y, w, h, 10); ctx.fillStyle = 'rgba(255,255,255,0.07)'; ctx.fill(); }
    const a = win.state === 'min' ? 0.45 : win.state === 'focus' ? 0.95 : 0.72;
    glyph(ctx, ICON[win.kind], x + 24, y + h / 2, ink(a * 0.85));
    text(ctx, win.title, x + 42, y + h / 2 + 0.5, { f, c: ink(a) });
    if (win.state !== 'min') { ctx.fillStyle = ink(a); rr(ctx, x + w / 2 - 8, y + h - 4, 16, 2, 1); ctx.fill(); }
  }
}

const DEFAULT_ICONS = [
  { kind: 'video', label: 'monday_0900.mov' }, { kind: 'video', label: 'summit_attempt.mov' },
  { kind: 'sheet', label: 'targets_Q3.csv' }, { kind: 'doc', label: 'myth_notes.txt' }, { kind: 'folder', label: 'Archive' },
];

/** Desktop file icon (label under a 64 px glyph area); video thumbs are crops of the wallpaper still. */
function fileIcon(ctx, x, y, { kind = 'video', label }, k, thumb) {
  const cx = x + 48;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 3;
  if (kind === 'video') {
    const w = 76, h = 48, ix = cx - w / 2, iy = y + 14;
    rr(ctx, ix, iy, w, h, 6); ctx.fillStyle = '#000'; ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.save(); rr(ctx, ix, iy, w, h, 6); ctx.clip();
    ctx.drawImage(thumb, (k * 397) % (W - 640), 120 + (k * 211) % 300, 640, 404, ix, iy, w, h);
    ctx.restore();
    rr(ctx, ix + 0.5, iy + 0.5, w - 1, h - 1, 6); ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1; ctx.stroke();
    rr(ctx, ix + 5, iy + h - 17, 20, 12, 3); ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(ix + 12.5, iy + h - 14.5); ctx.lineTo(ix + 18.5, iy + h - 11); ctx.lineTo(ix + 12.5, iy + h - 7.5); ctx.closePath(); ctx.fillStyle = ink(0.95); ctx.fill();
  } else if (kind === 'folder') {
    const w = 72, h = 54, ix = cx - w / 2, iy = y + 10;
    ctx.fillStyle = '#A9A49B';
    rr(ctx, ix, iy, 30, 14, 4); ctx.fill();
    rr(ctx, ix, iy + 6, w, h - 6, 6); ctx.fill();
    ctx.shadowColor = 'transparent';
    const g = ctx.createLinearGradient(0, iy + 14, 0, iy + h);
    g.addColorStop(0, '#E4DFD6'); g.addColorStop(1, '#C9C3B8');
    rr(ctx, ix, iy + 14, w, h - 14, 6); ctx.fillStyle = g; ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(ix + 6, iy + 15, w - 12, 1);
  } else {
    const w = 50, h = 62, ix = cx - w / 2, iy = y + 4;
    ctx.beginPath(); ctx.moveTo(ix, iy + 4); ctx.arcTo(ix, iy, ix + 4, iy, 4); ctx.lineTo(ix + w - 14, iy); ctx.lineTo(ix + w, iy + 14);
    ctx.lineTo(ix + w, iy + h - 4); ctx.arcTo(ix + w, iy + h, ix + w - 4, iy + h, 4); ctx.lineTo(ix + 4, iy + h); ctx.arcTo(ix, iy + h, ix, iy + h - 4, 4); ctx.closePath();
    ctx.fillStyle = '#E6E1D8'; ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.beginPath(); ctx.moveTo(ix + w - 14, iy); ctx.lineTo(ix + w - 14, iy + 14); ctx.lineTo(ix + w, iy + 14); ctx.closePath(); ctx.fillStyle = '#BDB7AC'; ctx.fill();
    ctx.fillStyle = '#8F8A82';
    if (kind === 'sheet') { for (let i = 0; i < 5; i++) ctx.fillRect(ix + 8, iy + 22 + i * 7, w - 16, 1.2); for (let i = 0; i < 3; i++) ctx.fillRect(ix + 8 + i * 12, iy + 22, 1.2, 28); }
    else for (let i = 0; i < 5; i++) ctx.fillRect(ix + 9, iy + 24 + i * 7, (i === 4 ? 0.5 : 1) * (w - 18), 1.6);
  }
  ctx.restore();
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 1;
  text(ctx, label, cx, y + 88, { f: font('sb', 12.5), c: ink(0.95), align: 'center' });
  ctx.restore();
}

function cursorGlyph(ctx, x, y, s = 1.15) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(0, 22); ctx.lineTo(5.2, 17.2); ctx.lineTo(9, 25.6); ctx.lineTo(12.6, 24); ctx.lineTo(8.9, 15.8); ctx.lineTo(15.8, 15.6); ctx.closePath();
  ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
  ctx.fillStyle = '#fff'; ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#111'; ctx.lineWidth = 1.3; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------- windows

/** Window chrome; returns the content rect under the title bar. */
function windowFrame(ctx, { x, y, w, h, title, meta = '', icon, focused }) {
  shadow(ctx, x, y, w, h, 12, focused ? 1 : 0.7);
  rr(ctx, x, y, w, h, 12); ctx.fillStyle = SURF.body; ctx.fill();
  rr(ctx, x, y, w, TITLE_H, [12, 12, 0, 0]); ctx.fillStyle = focused ? SURF.bar : SURF.barDim; ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.055)'; ctx.fillRect(x, y + TITLE_H - 1, w, 1);
  const tc = focused ? 0.94 : 0.55;
  glyph(ctx, icon, x + 22, y + 20, ink(tc * 0.75));
  text(ctx, title, x + 40, y + 20.5, { f: font('sb', 14), c: ink(tc) });
  if (meta) text(ctx, meta, x + 40 + measure(ctx, title, font('sb', 14)) + 12, y + 20.5, { f: font('r', 13), c: ink(tc * 0.55) });
  const bc = ink(focused ? 0.62 : 0.32);
  glyph(ctx, 'close', x + w - 22, y + 20, bc); glyph(ctx, 'max', x + w - 52, y + 20, bc); glyph(ctx, 'min', x + w - 82, y + 20, bc);
  return { x, y: y + TITLE_H, w, h: h - TITLE_H };
}

function frameBorder(ctx, x, y, w, h) {
  rr(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 12); ctx.strokeStyle = 'rgba(255,255,255,0.09)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.07)'; ctx.fillRect(x + 12, y + 1, w - 24, 1);
}

const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function playerWin(ctx, w, t, d, frame) {
  const ch = w.w / (w.aspect ?? 16 / 9);
  const c = windowFrame(ctx, { ...w, h: TITLE_H + ch + STRIP_H, icon: 'film' });
  ctx.fillStyle = '#0B0B0C'; ctx.fillRect(c.x, c.y, c.w, ch);
  if (frame) {
    // cover-crop the camera's source rect to the window's aspect
    let { sx, sy, sw, sh } = frame;
    const a = w.w / ch;
    if (sw / sh > a) { const nw = sh * a; sx += (sw - nw) / 2; sw = nw; } else { const nh = sw / a; sy += (sh - nh) / 2; sh = nh; }
    ctx.imageSmoothingQuality = 'medium'; // 'high' (mipmapped bicubic) is far slower at this size
    ctx.drawImage(frame.canvas, sx, sy, sw, sh, c.x, c.y, c.w, ch);
  }
  const sy = c.y + ch;
  rr(ctx, w.x, sy, w.w, STRIP_H, [0, 0, 12, 12]); ctx.fillStyle = SURF.strip; ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.fillRect(w.x, sy, w.w, 1);
  const my = sy + 22, total = Math.max(d, 1) + (w.offset ?? 0), now = t + (w.offset ?? 0), prog = clamp(now / total);
  glyph(ctx, 'pause', w.x + 26, my, ink(0.9));
  text(ctx, mmss(now), w.x + 50, my + 0.5, { f: font('sb', 13), c: ink(0.86) });
  const tx0 = w.x + 50 + measure(ctx, '00:00', font('sb', 13)) + 18, tx1 = w.x + w.w - 140;
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; rr(ctx, tx0, my - 1.5, tx1 - tx0, 3, 1.5); ctx.fill();
  ctx.fillStyle = ink(0.88); rr(ctx, tx0, my - 1.5, (tx1 - tx0) * prog, 3, 1.5); ctx.fill();
  ctx.beginPath(); ctx.arc(tx0 + (tx1 - tx0) * prog, my, 6, 0, Math.PI * 2); ctx.fillStyle = ink(1); ctx.fill();
  text(ctx, mmss(total), tx1 + 16, my + 0.5, { f: font('r', 13), c: ink(0.55) });
  glyph(ctx, 'vol', w.x + w.w - 58, my, ink(0.6));
  glyph(ctx, 'full', w.x + w.w - 26, my, ink(0.6));
}

/** Calendar events incl. copyWeek clones (built once per window spec). */
const calCache = new WeakMap();
function calEvents(w) {
  if (calCache.has(w)) return calCache.get(w);
  const evs = (w.events ?? []).map((e, i) => ({ ...e, idx: i, day: e.day ?? 0, s: hours(e.start), e: hours(e.end) }));
  if (w.copyWeek) {
    const mon = evs.filter((e) => e.day === 0), at = w.copyWeek.at ?? 0, dur = w.copyWeek.dur ?? 1.2;
    for (let k = 1; k <= 5; k++) mon.forEach((e, j) => evs.push({ ...e, idx: -1, day: k, at: at + ((k - 1) * dur) / 5 + j * 0.03 }));
  }
  calCache.set(w, evs);
  return evs;
}

function calendarWin(ctx, w, t) {
  const week = w.view === 'week';
  const c = windowFrame(ctx, { ...w, title: w.title ?? 'Calendar', meta: w.meta ?? (week ? 'Week' : 'Day'), icon: 'cal' });
  ctx.save();
  rr(ctx, c.x, c.y, c.w, c.h, [0, 0, 12, 12]); ctx.clip();
  const evs = calEvents(w);
  const [h0, h1] = w.hours ?? [Math.floor(Math.min(9, ...evs.map((e) => e.s))), Math.ceil(Math.max(17, ...evs.map((e) => e.e)))];
  const headH = week ? 52 : 64, gut = 66;
  // header
  ctx.fillStyle = '#17181B'; ctx.fillRect(c.x, c.y, c.w, headH);
  ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fillRect(c.x, c.y + headH - 1, c.w, 1);
  const top = c.y + headH + 10, rowH = (c.h - headH - 20) / (h1 - h0);
  const cols = week ? 6 : 1, colW = (c.w - gut - 12) / cols;
  if (week) {
    for (let k = 0; k < 6; k++) {
      const cx = c.x + gut + colW * (k + 0.5);
      text(ctx, DAYS[k], cx, c.y + headH / 2 + 0.5, { f: font('sb', 13), c: ink(k === 0 ? 0.92 : 0.55), align: 'center', ls: 1.6 });
      if (k === 0) { ctx.fillStyle = ink(0.85); rr(ctx, cx - 14, c.y + headH - 6, 28, 2, 1); ctx.fill(); }
    }
  } else {
    text(ctx, w.day ?? 'MONDAY', c.x + 24, c.y + headH / 2 + 0.5, { f: font('sb', 15), c: ink(0.92), ls: 2.4 });
    const n = evs.filter((e) => (e.at ?? -1) <= t).length;
    text(ctx, `${n} event${n === 1 ? '' : 's'}`, c.x + c.w - 24, c.y + headH / 2 + 0.5, { f: font('r', 14), c: ink(0.5), align: 'right' });
  }
  // hour grid
  for (let hr = h0; hr <= h1; hr++) {
    const y = top + (hr - h0) * rowH;
    ctx.fillStyle = 'rgba(255,255,255,0.055)'; ctx.fillRect(c.x + gut, y, c.w - gut, 1);
    if (hr < h1 || rowH > 30) text(ctx, `${String(hr).padStart(2, '0')}:00`, c.x + gut - 14, y, { f: font('r', 13), c: ink(0.42), align: 'right' });
  }
  if (week) for (let k = 1; k < 6; k++) { ctx.fillStyle = 'rgba(255,255,255,0.04)'; ctx.fillRect(c.x + gut + colW * k, c.y + headH, 1, c.h - headH); }
  // events: each drops in at its `at`
  for (const e of evs) {
    const u = anim(t, e.at, DROP_DUR);
    if (u <= 0) continue;
    const ex = c.x + gut + colW * (week ? e.day : 0) + 4, ew = colW - 8;
    const ey = top + (e.s - h0) * rowH + 1.5, eh = Math.max(18, (e.e - e.s) * rowH - 3);
    const dy = -22 * (1 - ease.out(u));
    ctx.save();
    ctx.globalAlpha *= ease.out(u);
    ctx.translate(0, dy);
    rr(ctx, ex, ey, ew, eh, 6); ctx.fillStyle = '#2A2B2F'; ctx.fill();
    const flash = done(e.at) ? 0 : 1 - seg(t, e.at + DROP_DUR, e.at + DROP_DUR + 0.45);
    if (flash > 0) { rr(ctx, ex, ey, ew, eh, 6); ctx.fillStyle = `rgba(255,255,255,${0.16 * flash})`; ctx.fill(); }
    ctx.fillStyle = ink(0.9); rr(ctx, ex, ey, 3, eh, [6, 0, 0, 6]); ctx.fill();
    ctx.save(); rr(ctx, ex, ey, ew, eh, 6); ctx.clip();
    const fs = week ? 14 : 15, ly = eh < 40 ? ey + eh / 2 + 0.5 : ey + 16;
    const ren = (w.rename ?? []).filter((r) => r.event === e.idx && r.at <= t + 0.15).at(-1);
    const label = (o) => text(ctx, o, ex + 12, ly, { f: font('sb', fs), c: ink(0.94) });
    if (ren) {
      const k = seg(t, ren.at - 0.15, ren.at + 0.15);
      const prev = (w.rename ?? []).filter((r) => r.event === e.idx && r.at < ren.at).at(-1)?.label ?? e.label;
      ctx.globalAlpha *= 1; ctx.save(); ctx.globalAlpha *= 1 - k; label(prev); ctx.restore();
      ctx.save(); ctx.globalAlpha *= k; label(ren.label); ctx.restore();
    } else label(e.label);
    if (eh >= 40) text(ctx, `${e.start} – ${e.end}`, ex + 12, ey + 35, { f: font('r', 13), c: ink(0.55) });
    else if (!week) text(ctx, `${e.start} – ${e.end}`, ex + ew - 12, ly, { f: font('r', 13), c: ink(0.5), align: 'right' });
    ctx.restore();
    ctx.restore();
  }
  ctx.restore();
}

function inboxWin(ctx, w, t) {
  const items = (w.items ?? []).map((it, i) => ({ ...it, i })).filter((it) => (it.at ?? -1) <= t).sort((a, b) => (b.at ?? -1) - (a.at ?? -1) || b.i - a.i);
  const c = windowFrame(ctx, { ...w, title: w.title ?? 'Inbox', meta: w.meta ?? '', icon: 'mail' });
  ctx.save();
  rr(ctx, c.x, c.y, c.w, c.h, [0, 0, 12, 12]); ctx.clip();
  // header: big "Inbox" + accent counter that pops when it ticks up
  const headH = 64;
  ctx.fillStyle = '#17181B'; ctx.fillRect(c.x, c.y, c.w, headH);
  ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fillRect(c.x, c.y + headH - 1, c.w, 1);
  text(ctx, 'Inbox', c.x + 24, c.y + headH / 2 + 1, { f: font('b', 22), c: ink(0.96) });
  const n = (w.base ?? 0) + items.length;
  const last = items[0]?.at ?? -9, pop = done(last) ? 1 : 1 + 0.18 * Math.sin(Math.PI * seg(t, last, last + 0.25));
  const label = `${n.toLocaleString('en-US')} unread`;
  const lx = c.x + 24 + measure(ctx, 'Inbox', font('b', 22)) + 16, lw = measure(ctx, label, font('sb', 14)) + 22;
  ctx.save(); ctx.translate(lx + lw / 2, c.y + headH / 2 + 1); ctx.scale(pop, pop);
  rr(ctx, -lw / 2, -13, lw, 26, 13); ctx.fillStyle = 'rgba(255,90,54,0.16)'; ctx.fill();
  text(ctx, label, 0, 0.5, { f: font('sb', 14), c: ACCENT, align: 'center' });
  ctx.restore();
  // rows: the newest slides in at the top, pushing the rest down
  const rh = 70;
  let y = c.y + headH;
  for (const it of items) {
    const u = ease.out(anim(t, it.at, 0.28));
    const hNow = rh * u;
    ctx.save();
    ctx.beginPath(); ctx.rect(c.x, y, c.w, hNow); ctx.clip();
    const ry = y + hNow - rh;
    const glow = done(it.at) ? 0 : 1 - seg(t, it.at + 0.28, it.at + 1.2);
    if (glow > 0) { ctx.fillStyle = `rgba(255,255,255,${0.07 * glow})`; ctx.fillRect(c.x, ry, c.w, rh); }
    ctx.beginPath(); ctx.arc(c.x + 20, ry + 25, 4, 0, Math.PI * 2); ctx.fillStyle = ink(0.85); ctx.fill();
    text(ctx, it.from, c.x + 38, ry + 25, { f: font('sb', 15), c: ink(0.94) });
    text(ctx, it.time ?? 'now', c.x + c.w - 20, ry + 25, { f: font('r', 13), c: ink(0.45), align: 'right' });
    text(ctx, it.subject, c.x + 38, ry + 48, { f: font('r', 14), c: ink(0.6) });
    ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.fillRect(c.x + 38, ry + rh - 1, c.w - 38, 1);
    ctx.restore();
    y += hNow;
    if (y > c.y + c.h) break;
  }
  if (!items.length) text(ctx, 'Nothing new', c.x + c.w / 2, c.y + headH + 60, { f: font('r', 14), c: ink(0.4), align: 'center' });
  ctx.restore();
}

const SHEET_ROWS = [];
for (let wk = 41; wk <= 43; wk++) for (const [d, done, tgt] of [['Mon', 212, 240], ['Tue', 219, 240], ['Wed', 208, 240], ['Thu', 231, 240], ['Fri', 199, 240]]) {
  const a = done + (wk - 41) * 3, b = tgt + (wk - 41) * 6;
  SHEET_ROWS.push([`W${wk}`, d, String(a), String(b), String(a - b), wk === 42 && d === 'Wed' ? 'carry over' : '']);
}

function sheetWin(ctx, w) {
  const c = windowFrame(ctx, { ...w, title: w.title ?? 'targets_Q3.csv', meta: w.meta ?? 'Edited 3 min ago', icon: 'grid' });
  ctx.save();
  rr(ctx, c.x, c.y, c.w, c.h, [0, 0, 12, 12]); ctx.clip();
  ctx.fillStyle = '#18191C'; ctx.fillRect(c.x, c.y, c.w, 36);
  text(ctx, 'E14', c.x + 18, c.y + 18.5, { f: font('sb', 14), c: ink(0.7) });
  text(ctx, '=D14-C14', c.x + 74, c.y + 18.5, { f: font('r', 14), c: ink(0.6) });
  ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fillRect(c.x, c.y + 36, c.w, 1); ctx.fillRect(c.x + 58, c.y + 8, 1, 20);
  const cols = [['', 44], ['Week', 92], ['Day', 82], ['Done', 110], ['Target', 110], ['Delta', 110], ['Note', 400]];
  const top = c.y + 37, rh = 32, rows = w.rows ?? SHEET_ROWS;
  ctx.fillStyle = '#1C1D20'; ctx.fillRect(c.x, top, c.w, rh);
  let cx = c.x;
  for (const [name, cw] of cols) { text(ctx, name, cx + (name ? 12 : 22), top + rh / 2 + 0.5, { f: font('sb', 13), c: ink(0.5), align: name ? 'left' : 'center' }); cx += cw; }
  rows.forEach((r, i) => {
    const ry = top + rh * (i + 1);
    if (i % 2) { ctx.fillStyle = 'rgba(255,255,255,0.018)'; ctx.fillRect(c.x, ry, c.w, rh); }
    let x2 = c.x;
    [String(i + 12), ...r].forEach((v, k) => {
      const cw = cols[k][1], num = k >= 3 && k <= 5;
      text(ctx, v, num ? x2 + cw - 14 : x2 + (k === 0 ? 22 : 12), ry + rh / 2 + 0.5,
        { f: font('r', 14), c: k === 0 ? ink(0.38) : k === 5 ? ink(0.62) : ink(0.84), align: num ? 'right' : k === 0 ? 'center' : 'left' });
      x2 += cw;
    });
  });
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  for (let i = 0; i <= rows.length + 1; i++) ctx.fillRect(c.x, top + rh * i, c.w, 1);
  cx = c.x; for (const [, cw] of cols) { cx += cw; ctx.fillRect(cx, top, 1, c.h); }
  ctx.strokeStyle = ink(0.9); ctx.lineWidth = 2; ctx.strokeRect(c.x + 438 + 1, top + rh * 3 + 1, 108, rh - 2);
  ctx.restore();
}

/** Sticky note in paper colour (no yellow: the palette stays two-colour). */
function noteWin(ctx, w) {
  const nw = w.w ?? 210, nh = w.h ?? 190;
  ctx.save(); ctx.translate(w.x + nw / 2, w.y + nh / 2); ctx.rotate(w.rot ?? -0.03);
  ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 10;
  ctx.fillStyle = '#E8E3D9'; ctx.fillRect(-nw / 2, -nh / 2, nw, nh);
  ctx.shadowColor = 'transparent';
  const g = ctx.createLinearGradient(0, -nh / 2, 0, nh / 2); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.07)');
  ctx.fillStyle = g; ctx.fillRect(-nw / 2, -nh / 2, nw, nh);
  ctx.fillStyle = 'rgba(0,0,0,0.06)'; ctx.fillRect(-nw / 2, -nh / 2, nw, 26);
  (w.lines ?? []).forEach((l, i) => text(ctx, l, -nw / 2 + 22, -nh / 2 + 70 + i * 46, { f: '46px "Caveat Desk"', c: '#26272B' }));
  ctx.restore();
}

const winHeight = (w) => (w.kind === 'player' ? TITLE_H + w.w / (w.aspect ?? 16 / 9) + STRIP_H : w.kind === 'note' ? w.h ?? 190 : w.h);

// ---------------------------------------------------------------- toast + snooze menu

const TOAST_W = 400;

/** Toast geometry at t (null when not on screen); also used to aim the cursor at the snooze controls. */
function toastLayout(ctx, ts, LW) {
  const sn = ts.snooze;
  const h = sn ? 132 : 88, x0 = LW - TOAST_W - 16, y = MENU_H + 14;
  const btn = { x: x0 + 72, y: y + 88, w: 104, h: 30 };
  const opts = (sn?.options ?? []).map((o, i) => ({ ...o, x: btn.x, y: y + h + 8 + 8 + i * 42, w: 300, h: 42 }));
  return { x0, y, h, btn, opts, menu: { x: btn.x, y: y + h + 8, w: 300, h: 16 + 42 * opts.length } };
}

function drawToast(ctx, ts, t, LW, L) {
  const at = ts.at ?? 0;
  if (t < at) return;
  const sn = ts.snooze, leave = sn?.pickAt !== undefined ? sn.pickAt + 0.3 : ts.out;
  const inU = ease.out(anim(t, at, 0.4)), outU = leave === undefined ? 0 : ease.in(anim(t, leave, 0.4));
  if (outU >= 1) return;
  const dx = (1 - inU) * (TOAST_W + 40) + outU * (TOAST_W + 40);
  ctx.save();
  ctx.translate(dx, 0); ctx.globalAlpha *= Math.min(inU * 1.5, 1) * (1 - outU * 0.6);
  const { x0: x, y, h, btn, opts, menu } = L;
  card(ctx, x, y, TOAST_W, h, 14, 0.8);
  rr(ctx, x + 16, y + 18, 40, 40, 10); ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fill();
  glyph(ctx, ts.icon ?? 'bell', x + 36, y + 38, ink(0.9), 1.3);
  ctx.beginPath(); ctx.arc(x + 52, y + 22, 4.5, 0, Math.PI * 2); ctx.fillStyle = ACCENT; ctx.fill(); // notification dot
  text(ctx, (ts.app || 'Desk').toUpperCase(), x + 72, y + 24, { f: font('sb', 11.5), c: ink(0.5), ls: 1.6 });
  text(ctx, ts.when ?? 'now', x + TOAST_W - 18, y + 24, { f: font('r', 12.5), c: ink(0.45), align: 'right' });
  const body = ts.body ?? '';
  let shown = body, caret = false;
  if (ts.type) {
    const k = seg(t, at + 0.3, at + 1.3);
    shown = body.slice(0, Math.floor(body.length * k));
    caret = k < 1 || Math.floor((t - at) * 2.5) % 2 === 0;
  }
  if (ts.title) {
    text(ctx, ts.title, x + 72, y + 47, { f: font('sb', 15.5), c: ink(0.96) });
    text(ctx, shown, x + 72, y + 68, { f: font('r', 14), c: ink(0.66) });
    if (caret) { ctx.fillStyle = ink(0.7); ctx.fillRect(x + 72 + measure(ctx, shown, font('r', 14)) + 2, y + 60, 1.5, 16); }
  } else {
    text(ctx, shown, x + 72, y + 56, { f: font('sb', 16.5), c: ink(0.96) });
    if (caret) { ctx.fillStyle = ink(0.8); ctx.fillRect(x + 72 + measure(ctx, shown, font('sb', 16.5)) + 2, y + 46, 1.5, 20); }
  }
  if (sn) {
    const pressed = sn.at !== undefined && t >= sn.at && t < sn.at + 0.14;
    const open = sn.at !== undefined && t >= sn.at;
    rr(ctx, btn.x, btn.y, btn.w, btn.h, 8); ctx.fillStyle = pressed ? 'rgba(255,255,255,0.22)' : open ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.09)'; ctx.fill();
    text(ctx, 'Snooze', btn.x + 14, btn.y + btn.h / 2 + 0.5, { f: font('sb', 14), c: ink(0.92) });
    glyph(ctx, 'chev', btn.x + btn.w - 16, btn.y + btn.h / 2 + 0.5, ink(0.8));
    const dx2 = btn.x + btn.w + 10, dw = 96;
    rr(ctx, dx2, btn.y, dw, btn.h, 8); ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.fill();
    text(ctx, 'Dismiss', dx2 + dw / 2, btn.y + btn.h / 2 + 0.5, { f: font('r', 14), c: ink(0.6), align: 'center' });
    if (open) {
      const u = ease.out(anim(t, sn.at + 0.05, 0.2));
      const grown = opts.reduce((s, o) => s + ease.out(anim(t, o.at ?? sn.at, 0.2)), 0);
      const mh = (16 + 42 * Math.max(0.6, grown)) * u;
      card(ctx, menu.x, menu.y, menu.w, mh, 10, 0.8);
      ctx.save(); rr(ctx, menu.x, menu.y, menu.w, mh, 10); ctx.clip();
      opts.forEach((o, i) => {
        const oa = anim(t, o.at ?? sn.at, 0.2);
        if (oa <= 0) return;
        const hover = sn.pick === i && sn.pickAt !== undefined ? seg(t, sn.pickAt - 0.25, sn.pickAt - 0.1) : 0;
        const flash = sn.pick === i && sn.pickAt !== undefined && t >= sn.pickAt ? 1 : 0;
        ctx.save(); ctx.globalAlpha *= ease.out(oa); ctx.translate(0, -6 * (1 - ease.out(oa)));
        if (hover > 0) { rr(ctx, o.x + 6, o.y, o.w - 12, o.h - 2, 7); ctx.fillStyle = `rgba(255,255,255,${0.1 * hover + 0.08 * flash})`; ctx.fill(); }
        text(ctx, o.text, o.x + 18, o.y + o.h / 2, { f: font(hover > 0.5 ? 'sb' : 'r', 15), c: ink(0.92) });
        ctx.restore();
      });
      ctx.restore();
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------- cursor

const cursorCache = new WeakMap();

/** Keyframes (+ synthetic moves to the snooze button and the picked option) and click times. */
function cursorPlan(ctx, spec, LW) {
  if (cursorCache.has(spec)) return cursorCache.get(spec);
  const keys = (spec.cursor ?? []).map((k) => ({ ...k })).sort((a, b) => a.at - b.at);
  const clicks = [...(spec.click ?? [])];
  const sn = spec.toast?.snooze;
  if (sn) {
    const L = toastLayout(ctx, spec.toast, LW);
    const aim = (at, x, y) => {
      const p = keys.length ? posAt(keys, at - 0.6) : { x: x - 140, y: y + 160 };
      const pre = { at: at - 0.6, ...p }, hit = { at: at - 0.04, x, y };
      const rest = keys.filter((k) => k.at < pre.at || k.at > at + 0.05);
      keys.length = 0; keys.push(...rest, pre, hit); keys.sort((a, b) => a.at - b.at);
      clicks.push(at);
    };
    if (sn.at !== undefined) aim(sn.at, L.btn.x + 40, L.btn.y + 18);
    if (sn.pickAt !== undefined && L.opts[sn.pick ?? 0]) { const o = L.opts[sn.pick ?? 0]; aim(sn.pickAt, o.x + 60, o.y + o.h / 2 + 2); }
  }
  const plan = { keys, clicks, from: keys.length ? keys[0].at - 0.3 : Infinity };
  cursorCache.set(spec, plan);
  return plan;
}

function posAt(keys, t) {
  if (t <= keys[0].at) return { x: keys[0].x, y: keys[0].y };
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i].at) {
      const a = keys[i - 1], b = keys[i], u = ease.inOut(seg(t, a.at, b.at));
      return { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u) };
    }
  }
  const z = keys.at(-1);
  return { x: z.x, y: z.y };
}

function drawCursor(ctx, plan, t) {
  if (!plan.keys.length || t < plan.from) return;
  const p = posAt(plan.keys, t);
  let press = 1;
  for (const c of plan.clicks) {
    const u = seg(t, c, c + 0.4);
    if (t >= c && u < 1) {
      ctx.beginPath(); ctx.arc(p.x, p.y, 6 + 18 * ease.out(u), 0, Math.PI * 2);
      ctx.strokeStyle = ink(0.6 * (1 - u)); ctx.lineWidth = 2; ctx.stroke();
    }
    if (t >= c - 0.05 && t < c + 0.08) press = 0.88;
  }
  ctx.save(); ctx.globalAlpha *= seg(t, plan.from, plan.from + 0.2);
  cursorGlyph(ctx, p.x, p.y, 1.15 * press);
  ctx.restore();
}

// ---------------------------------------------------------------- composition

/** Window state at t: { vis, alpha, s, tx, ty } before tab targets; minimise needs the shelf tab (filled later). */
function windowStates(spec, t) {
  const wins = (spec.windows ?? []).map((w, i) => {
    if (!w.kind || !APP[w.kind]) throw new Error(`desk: window ${w.id ?? i} needs kind ${Object.keys(APP).join('|')}`);
    const ww = { ...w, i, w: w.w ?? (w.kind === 'note' ? 210 : 800) };
    return { ...ww, h: winHeight(ww), title: w.title ?? (w.kind === 'inbox' ? 'Inbox' : w.kind === 'calendar' ? 'Calendar' : w.kind === 'sheet' ? 'targets_Q3.csv' : 'untitled.mov') };
  });
  const players = wins.filter((w) => w.kind === 'player');
  if (players.length > 1) throw new Error('desk: at most one "player" window');
  let rank = 0;
  for (const w of wins) {
    const open = w.open ?? -1;
    w.present = t >= open && (w.close === undefined || t < w.close + CLOSE_DUR);
    let min = w.minimize;
    if (spec.minimizeAll !== undefined && open < spec.minimizeAll && (w.close === undefined || w.close > spec.minimizeAll)) {
      const m = spec.minimizeAll + 0.05 * rank++;
      min = min === undefined ? m : Math.min(min, m);
    }
    w.minAt = min;
    w.openU = ease.out(anim(t, w.open, OPEN_DUR));
    w.closeU = w.close === undefined ? 0 : ease.in(anim(t, w.close, CLOSE_DUR));
    w.minU = min === undefined ? 0 : ease.inOut(anim(t, min, MIN_DUR));
  }
  const focused = wins.filter((w) => w.present && w.minU < 1 && w.kind !== 'note');
  const f = focused.find((w) => w.focus) ?? focused.reduce((a, w) => (!a || (w.open ?? -1) >= (a.open ?? -1) ? w : a), null);
  for (const w of wins) w.state = w.minU >= 1 ? 'min' : w === f ? 'focus' : 'open';
  return { wins, focus: f };
}

function drawWindow(ctx, w, t, d, frame, tab) {
  const s0 = lerp(0.92, 1, w.openU) * lerp(1, 0.94, w.closeU);
  let alpha = w.openU * (1 - w.closeU);
  const cx = w.x + w.w / 2, cy = w.y + w.h / 2;
  ctx.save();
  if (w.minU > 0 && tab) {
    // fly to the shelf tab: shrink toward the tab, fade out over the last third
    const u = w.minU, tx = tab.x + tab.w / 2, ty = tab.y + tab.h / 2;
    ctx.translate(lerp(cx, tx, u), lerp(cy, ty, u));
    ctx.scale(lerp(s0, tab.w / w.w, u), lerp(s0, tab.h / w.h, u));
    alpha *= 1 - seg(u, 0.55, 1);
  } else {
    ctx.translate(cx, cy); ctx.scale(s0, s0);
    alpha *= 1 - w.minU; // no shelf tab (sticky note): just fades
  }
  ctx.translate(-cx, -cy);
  ctx.globalAlpha = alpha;
  const focused = w.state === 'focus';
  const W2 = { ...w, focused };
  if (w.kind === 'player') playerWin(ctx, W2, t - (w.open ?? 0), d - (w.open ?? 0), frame);
  else if (w.kind === 'calendar') calendarWin(ctx, W2, t);
  else if (w.kind === 'inbox') inboxWin(ctx, W2, t);
  else if (w.kind === 'sheet') sheetWin(ctx, W2);
  if (w.kind === 'note') noteWin(ctx, w);
  else frameBorder(ctx, w.x, w.y, w.w, w.h);
  ctx.restore();
}

let surface = null, glow = null;

/** Draw the whole desk opaque over the W×H frame. `frame` = { canvas, sx, sy, sw, sh } for the player window. */
export function drawDesk(ctx, t, d, spec, frame = null) {
  const scale = spec.scale ?? 1.25, LW = W / scale, LH = H / scale;
  if (surface?.width !== W || surface?.height !== H) { surface = createCanvas(W, H); glow = null; }
  const g = surface.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  const wall = wallpaper(spec.wallpaper ?? 'dawn');
  g.drawImage(wall, 0, 0);
  g.scale(scale, scale);
  g.imageSmoothingQuality = 'medium';
  if (spec.icons) (spec.icons === true ? DEFAULT_ICONS : spec.icons).forEach((it, i) => fileIcon(g, 20, MENU_H + 22 + i * 112, it, i, wall));
  const { wins, focus } = windowStates(spec, t);
  const present = wins.filter((w) => w.present);
  const tabs = shelfLayout(g, LH, present.filter((w) => w.kind !== 'note')); // sticky notes are not windows
  const tabOf = new Map(tabs.map((tb) => [tb.win, tb]));
  const order = present.filter((w) => w.state !== 'min').sort((a, b) => (a === focus) - (b === focus) || a.i - b.i);
  for (const w of order) drawWindow(g, w, t, d, frame, tabOf.get(w));
  shelf(g, tabs);
  menubar(g, LW, { app: focus ? APP[focus.kind] : 'Finder', clock: clockAt(spec.clock, t), task: spec.task ?? 0.99 });
  if (spec.toast) drawToast(g, spec.toast, t, LW, toastLayout(g, spec.toast, LW));
  drawCursor(g, cursorPlan(g, spec, LW), t);
  g.setTransform(1, 0, 0, 1, 0, 0);
  finish(g);
  const dim = clamp(tween(spec.dim, t));
  if (dim > 0) { g.fillStyle = `rgba(0,0,0,${dim})`; g.fillRect(0, 0, W, H); }
  ctx.drawImage(surface, 0, 0, W, H);
}

/** Cheap screen finishing: halation from a 1/8-size blurred, crushed copy screened on top + a 6 % vignette. */
function finish(g) {
  glow ??= createCanvas(W / 8, H / 8);
  const s = glow.getContext('2d');
  s.globalCompositeOperation = 'copy';
  s.filter = 'blur(3px) brightness(0.75) contrast(1.9)';
  s.drawImage(surface, 0, 0, W / 8, H / 8);
  s.filter = 'none';
  g.save();
  g.globalCompositeOperation = 'screen'; g.globalAlpha = 0.16; g.imageSmoothingQuality = 'low';
  g.drawImage(glow, 0, 0, W, H);
  g.restore();
  const v = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, Math.hypot(W, H) / 2);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.12)');
  g.fillStyle = v; g.fillRect(0, 0, W, H);
}

/** Standalone shot type: "type": "desk" with the spec under "desk" (no footage; a player window stays dark). */
export function desk(ctx, t, d, p) {
  if (!p.desk) throw new Error('desk: shot needs a "desk" spec');
  drawDesk(ctx, t, d, p.desk, null);
}

export const DESK_SHOT_TYPES = { desk };
