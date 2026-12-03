// Coded shots for the documentary format: no generated image needed. Every shot is draw(ctx, t, d, props)
// with t = seconds into the shot and d = shot length.
import { createCanvas } from '@napi-rs/canvas';
import REGION from '../../assets/geo/region.json';
import { clamp, ease, lerp, osc, rng, seg, TAU } from '../lib/util.js';
import { background, captionLine, H, P, push, sourceTag, tagLabel, typed, W } from './look.js';

/** Typewriter date/place card: "3 MART 1924" types out, a red rule grows under it, then the place line. */
export function dateCard(ctx, t, d, { date, place }) {
  background(ctx);
  ctx.save();
  push(ctx, 1 + 0.035 * ease.smooth(t / d));
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = '42px "Courier Prime"';
  const placeW = ctx.measureText(place).width;
  ctx.font = 'bold 104px "Courier Prime"';
  const x0 = (W - Math.max(ctx.measureText(date).width, placeW)) / 2;
  const cps = 12;
  const t1 = 0.35, t2 = t1 + date.length / cps;
  const line1 = typed(date, t - t1, cps);
  ctx.fillStyle = P.ink;
  ctx.fillText(line1, x0, 520);
  const rule = ease.out(seg(t, t2, t2 + 0.6));
  ctx.fillStyle = P.red;
  ctx.fillRect(x0, 556, ctx.measureText(date).width * rule, 5);
  ctx.font = '42px "Courier Prime"';
  const t3 = t2 + 0.5;
  const line2 = typed(place, t - t3, 22);
  ctx.fillStyle = P.dim;
  ctx.fillText(line2, x0, 640);
  // cursor sits on whichever line is being typed and blinks at 2 Hz
  if (osc(t, 2) > 0) {
    const onSecond = t >= t3;
    ctx.font = onSecond ? '42px "Courier Prime"' : 'bold 104px "Courier Prime"';
    const cx = x0 + ctx.measureText(onSecond ? line2 : line1).width + 6;
    ctx.fillStyle = onSecond ? P.dim : P.ink;
    ctx.fillRect(cx, onSecond ? 604 : 436, onSecond ? 22 : 52, onSecond ? 44 : 96);
  }
  ctx.restore();
}

const COS_LAT = Math.cos((39 * Math.PI) / 180);

/** Equirectangular projection around cam = { lon, lat, k } (k = pixels per degree of latitude). */
const project = (lon, lat, cam) => [W / 2 + (lon - cam.lon) * cam.k * COS_LAT, H / 2 - (lat - cam.lat) * cam.k];

function ringPath(ctx, ring, cam) {
  ctx.beginPath();
  let len = 0, px, py;
  ring.forEach(([lon, lat], i) => {
    const [x, y] = project(lon, lat, cam);
    if (i === 0) ctx.moveTo(x, y);
    else {
      ctx.lineTo(x, y);
      len += Math.hypot(x - px, y - py);
    }
    px = x;
    py = y;
  });
  ctx.closePath();
  return len;
}

/** Point at u (0..1) on a quadratic arc from a to b bowed sideways by `bow` (fraction of the distance). */
function arcPoint(a, b, u, bow) {
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
  const nx = -(b[1] - a[1]) * bow, ny = (b[0] - a[0]) * bow;
  const cx = mx + nx, cy = my + ny;
  const v = 1 - u;
  return [v * v * a[0] + 2 * v * u * cx + u * u * b[0], v * v * a[1] + 2 * v * u * cy + u * u * b[1]];
}

/**
 * Map of the region: the focus country's border draws itself, cities pulse in, red route arcs draw between them.
 * cam0 -> cam1 is the camera move ({ lon, lat, k }); cities: [{ name, lon, lat, at, side }]; routes (or the single
 * `route`): [{ from, to, at, dur, label, bow }]; pulse: names of cities that keep pulsing (red) after their entrance.
 */
export function mapShot(ctx, t, d, { focus = 'TUR', cam0, cam1, cities = [], route, routes, pulse = [] }) {
  const routeList = routes ?? (route ? [route] : []);
  const pulseSet = new Set(pulse);
  for (const n of pulse) if (!cities.some((c) => c.name === n)) throw new Error(`mapShot: pulse city not in cities: ${n}`);
  background(ctx, '#0b0c0d');
  const u = ease.inOut(seg(t, 0, d));
  const cam = { lon: lerp(cam0.lon, cam1.lon, u), lat: lerp(cam0.lat, cam1.lat, u), k: lerp(cam0.k, cam1.k, u) };
  // graticule every 2 degrees over the whole region box (lon -10..52, lat 28..58)
  ctx.strokeStyle = 'rgba(255,255,255,0.045)';
  ctx.lineWidth = 1;
  for (let lon = REGION.box[0]; lon <= REGION.box[2]; lon += 2) {
    const [x] = project(lon, 0, cam);
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let lat = REGION.box[1]; lat <= REGION.box[3]; lat += 2) {
    const [, y] = project(0, lat, cam);
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }
  for (const c of REGION.countries) {
    if (c.iso === focus) continue;
    for (const ring of c.rings) {
      ringPath(ctx, ring, cam);
      ctx.fillStyle = P.land;
      ctx.fill();
      ctx.strokeStyle = P.faint;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
  const draw = ease.inOut(seg(t, 0.2, 2.2));
  const country = REGION.countries.find((c) => c.iso === focus);
  for (const ring of country.rings) {
    const len = ringPath(ctx, ring, cam);
    ctx.fillStyle = `rgba(36,34,31,${draw})`;
    ctx.fill();
    ctx.setLineDash([len * draw, len]);
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const r of routeList) {
    const a = cities.find((c) => c.name === r.from), b = cities.find((c) => c.name === r.to);
    if (!a || !b) throw new Error(`mapShot: route ${r.from} -> ${r.to} needs both cities in \`cities\``);
    const pa = project(a.lon, a.lat, cam), pb = project(b.lon, b.lat, cam);
    const rdur = r.dur ?? 1.4, bow = r.bow ?? 0.25;
    const prog = ease.inOut(seg(t, r.at, r.at + rdur));
    if (prog <= 0) continue;
    ctx.beginPath();
    for (let i = 0; i <= 60; i++) {
      const [x, y] = arcPoint(pa, pb, (i / 60) * prog, bow);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = P.red;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.stroke();
    const [hx, hy] = arcPoint(pa, pb, prog, bow);
    ctx.beginPath(); ctx.arc(hx, hy, 9, 0, TAU); ctx.fillStyle = P.red; ctx.fill();
    if (r.label) {
      const la = seg(t, r.at + rdur, r.at + rdur + 0.5);
      const [mx, my] = arcPoint(pa, pb, 0.5, bow);
      ctx.globalAlpha = la;
      ctx.font = 'bold 34px "Courier Prime"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = P.red;
      // set the label off the convex side of the arc so it never sits on the line
      const ox = mx - (pa[0] + pb[0]) / 2, oy = my - (pa[1] + pb[1]) / 2, ol = Math.hypot(ox, oy) || 1;
      const lx = mx + (ox / ol) * 56, ly = my + (oy / ol) * 56 + 12;
      ctx.lineWidth = 10;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(11,12,13,0.9)';
      ctx.strokeText(r.label, lx, ly);
      ctx.fillText(r.label, lx, ly);
      ctx.globalAlpha = 1;
    }
  }
  for (const c of cities) {
    const a = seg(t, c.at, c.at + 0.4);
    if (a <= 0) continue;
    const [x, y] = project(c.lon, c.lat, cam);
    const ping = seg(t, c.at, c.at + 1.2);
    if (ping < 1) {
      ctx.beginPath(); ctx.arc(x, y, 10 + 50 * ease.out(ping), 0, TAU);
      ctx.strokeStyle = `rgba(232,228,220,${0.6 * (1 - ping)})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (pulseSet.has(c.name) && t > c.at + 1.2) { // keeps pulsing: red rings, 1.8 s period, two phases
      for (const ph of [0, 0.5]) {
        const r = (((t - c.at - 1.2) / 1.8 + ph) % 1);
        ctx.beginPath(); ctx.arc(x, y, 12 + 54 * ease.out(r), 0, TAU);
        ctx.strokeStyle = `rgba(193,18,31,${0.85 * (1 - r)})`;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = a;
    ctx.beginPath(); ctx.arc(x, y, 9, 0, TAU); ctx.fillStyle = pulseSet.has(c.name) ? P.red : P.ink; ctx.fill();
    ctx.font = '36px "Courier Prime"';
    ctx.textBaseline = 'middle';
    ctx.textAlign = c.side === 'left' ? 'right' : 'left';
    const name = c.name.toLocaleUpperCase('tr'), nx = x + (c.side === 'left' ? -24 : 24);
    ctx.lineWidth = 10;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(11,12,13,0.9)';
    ctx.strokeText(name, nx, y);
    ctx.fillStyle = P.ink;
    ctx.fillText(name, nx, y);
    ctx.globalAlpha = 1;
  }
}

/** Wrap words into lines no wider than maxW; returns [{ words: [{ text, x, w, mark }], y }] in sheet space. */
function layoutWords(ctx, words, maxW, lineH, y0) {
  const space = ctx.measureText(' ').width;
  const lines = [];
  let cur = [], x = 0;
  for (const w of words) {
    const ww = ctx.measureText(w.text).width;
    if (cur.length && x + ww > maxW) {
      lines.push(cur);
      cur = [];
      x = 0;
    }
    cur.push({ ...w, x, w: ww });
    x += ww + space;
  }
  if (cur.length) lines.push(cur);
  return lines.map((words, i) => ({ words, y: y0 + i * lineH }));
}

/** Split `body` into words, flagging those inside the `mark` phrase. */
function markWords(body, mark) {
  const start = mark ? body.indexOf(mark) : -1;
  if (mark && start < 0) throw new Error(`documentShot: phrase not found in body: ${mark}`);
  const end = start + (mark?.length ?? 0);
  const words = [];
  let i = 0;
  for (const text of body.split(' ')) {
    words.push({ text, mark: start >= 0 && i < end && i + text.length > start });
    i += text.length + 1;
  }
  return words;
}

const SHEET_W = 1200, SHEET_H = 1500, MARGIN = 120;

/** Paper sheet with a centred title block and a body paragraph, built once per document. */
function buildSheet({ title, meta, body, mark }) {
  const c = createCanvas(SHEET_W, SHEET_H);
  const g = c.getContext('2d');
  g.fillStyle = P.paper;
  g.fillRect(0, 0, SHEET_W, SHEET_H);
  const img = g.getImageData(0, 0, SHEET_W, SHEET_H);
  const r = rng(7);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * 22;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  for (let k = 0; k < 5; k++) { // age stains
    const x = r() * SHEET_W, y = r() * SHEET_H, rad = 120 + r() * 260;
    const st = g.createRadialGradient(x, y, 0, x, y, rad);
    st.addColorStop(0, 'rgba(120,90,50,0.10)');
    st.addColorStop(1, 'rgba(120,90,50,0)');
    g.fillStyle = st;
    g.fillRect(0, 0, SHEET_W, SHEET_H);
  }
  g.fillStyle = P.paperInk;
  g.textBaseline = 'alphabetic';
  g.font = '34px "Libre Baskerville"';
  const titleLines = layoutWords(g, title.split(' ').map((text) => ({ text })), SHEET_W - 2 * MARGIN, 52, 220);
  for (const ln of titleLines) {
    const lw = ln.words.at(-1).x + ln.words.at(-1).w;
    for (const w of ln.words) g.fillText(w.text, (SHEET_W - lw) / 2 + w.x, ln.y);
  }
  let y = titleLines.at(-1).y + 90;
  g.font = '28px "Courier Prime"';
  g.textAlign = 'center';
  for (const m of meta) { g.fillText(m, SHEET_W / 2, y); y += 44; }
  g.textAlign = 'left';
  g.fillRect(SHEET_W / 2 - 160, y, 320, 2);
  g.font = '40px "Libre Baskerville"';
  const lines = layoutWords(g, markWords(body, mark), SHEET_W - 2 * MARGIN, 72, y + 120);
  for (const ln of lines) for (const w of ln.words) g.fillText(w.text, MARGIN + w.x, ln.y);
  // marked spans per line, in sheet space, for the highlighter pass
  const spans = lines.flatMap((ln) => {
    const m = ln.words.filter((w) => w.mark);
    return m.length ? [{ x: MARGIN + m[0].x - 8, y: ln.y - 44, w: m.at(-1).x + m.at(-1).w - m[0].x + 16, h: 62 }] : [];
  });
  return { canvas: c, spans };
}

const sheets = new Map();

/**
 * A document recreated as typography (law text, telegram, minutes): the whole sheet, then a slow push to the marked
 * phrase, which a red highlighter sweeps across at `markAt`. `source` is the lower-third citation.
 */
export function documentShot(ctx, t, d, p) {
  const key = JSON.stringify([p.title, p.meta, p.body, p.mark]);
  if (!sheets.has(key)) sheets.set(key, buildSheet(p));
  const { canvas, spans } = sheets.get(key);
  background(ctx, '#0c0b0a');
  const focus = spans.length ? spans.reduce((a, s) => ({ x: a.x + (s.x + s.w / 2) / spans.length, y: a.y + (s.y + s.h / 2) / spans.length }), { x: 0, y: 0 }) : { x: SHEET_W / 2, y: SHEET_H / 2 };
  const u = ease.inOut(seg(t, 0.4, d));
  const s0 = (H * 0.9) / SHEET_H, s1 = 1.05;
  const s = lerp(s0, s1, u);
  const cx = lerp(SHEET_W / 2, focus.x, u), cy = lerp(SHEET_H / 2, focus.y, u);
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-0.012);
  ctx.scale(s, s);
  ctx.translate(-cx, -cy);
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 60;
  ctx.drawImage(canvas, 0, 0);
  ctx.shadowBlur = 0;
  const total = spans.reduce((a, sp) => a + sp.w, 0);
  let left = total * ease.inOut(seg(t, p.markAt, p.markAt + 1.2));
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgba(193,18,31,0.55)';
  for (const sp of spans) {
    const w = Math.min(sp.w, left);
    if (w <= 0) break;
    ctx.fillRect(sp.x, sp.y, w, sp.h);
    left -= w;
  }
  ctx.restore();
  // dim the edges so the eye stays on the sheet
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0.35)');
  g.addColorStop(0.25, 'rgba(0,0,0,0)');
  g.addColorStop(0.75, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  if (p.source) sourceTag(ctx, p.source, seg(t, 0.8, 1.3));
}

/** Timeline: the axis draws left to right, each { year, label, at } drops in; the last one is the red "now". */
export function timelineShot(ctx, t, d, { items }) {
  background(ctx);
  ctx.save();
  push(ctx, 1 + 0.03 * ease.smooth(t / d), W * 0.65, H / 2);
  const x0 = 260, x1 = W - 260, y = 560;
  ctx.fillStyle = P.faint;
  ctx.fillRect(x0, y - 2, (x1 - x0) * ease.inOut(seg(t, 0, 1.2)), 4);
  items.forEach((it, i) => {
    const x = lerp(x0 + 120, x1 - 120, items.length > 1 ? i / (items.length - 1) : 0.5);
    const a = seg(t, it.at, it.at + 0.45);
    if (a <= 0) return;
    const last = i === items.length - 1;
    const col = last ? P.red : P.ink;
    ctx.globalAlpha = a;
    const drop = (1 - ease.out(a)) * 30;
    if (last) {
      const ring = (t * 0.8) % 1;
      ctx.beginPath(); ctx.arc(x, y, 14 + 36 * ring, 0, TAU);
      ctx.strokeStyle = `rgba(193,18,31,${0.7 * (1 - ring) * a})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(x, y, 14, 0, TAU); ctx.fillStyle = col; ctx.fill();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = '96px "Anton"';
    ctx.fillStyle = col;
    ctx.fillText(it.year, x, y - 70 - drop);
    ctx.font = '32px "Courier Prime"';
    ctx.fillStyle = last ? P.ink : P.dim;
    it.label.split('\n').forEach((ln, k) => ctx.fillText(ln, x, y + 80 + k * 42 + drop));
    ctx.globalAlpha = 1;
  });
  ctx.restore();
}

/** The episode question, word by word in large condensed type; words listed in `red` are set in the accent. */
export function questionCard(ctx, t, d, { text, red = [] }) {
  background(ctx);
  ctx.save();
  push(ctx, 1 + 0.04 * ease.smooth(t / d));
  ctx.font = '120px "Anton"';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const words = text.toLocaleUpperCase('tr').split(' ');
  const redSet = new Set(red.map((w) => w.toLocaleUpperCase('tr')));
  const lines = layoutWords(ctx, words.map((text) => ({ text })), 1500, 150, 0);
  const top = H / 2 - ((lines.length - 1) * 150) / 2 + 40;
  let k = 0;
  for (const ln of lines) {
    const lw = ln.words.at(-1).x + ln.words.at(-1).w;
    for (const w of ln.words) {
      const a = ease.out(seg(t, 0.3 + k * 0.16, 0.3 + k * 0.16 + 0.35));
      k++;
      if (a <= 0) continue;
      ctx.globalAlpha = a;
      ctx.fillStyle = redSet.has(w.text.replace(/[?.,!]/g, '')) ? P.red : P.ink;
      ctx.fillText(w.text, (W - lw) / 2 + w.x, top + ln.y + (1 - a) * 24);
    }
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------------------------
// Archive photos and charcoal reconstructions: graded once on load, then a Ken Burns move per shot.
// ---------------------------------------------------------------------------------------------------------------

/** Grade curves on 0..1 luminance. Photos: lifted blacks, slightly stronger mid contrast. Drawings: dimmed paper. */
const GRADES = {
  photo: (v) => 0.04 + (v + (v * v * (3 - 2 * v) - v) * 0.45) * 0.9,
  drawing: (v) => 0.02 + v * 0.8,
};
const MAX_SIDE = 3840;
const media = new Map();
// grade: undefined = the channel's monochrome grade for that kind; 'modern' = clean colour (video-essay modern look);
// 'cinema' = the film-print grade of clips (clip_node.js), pointwise part only (no expo, halation or bloom)
const mediaKey = (kind, src, grade) => (grade && grade !== 'bw' ? `${kind}:${src}:${grade}` : `${kind}:${src}`);

/** Clean colour grade: slight S-curve contrast, natural saturation, blacks barely lifted. */
function gradeModern(a) {
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    lut[i] = (0.012 + (v + (v * v * (3 - 2 * v) - v) * 0.22) * 0.976) * 255;
  }
  for (let i = 0; i < a.length; i += 4) {
    const r = lut[a[i]], g = lut[a[i + 1]], b = lut[a[i + 2]];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    a[i] = y + (r - y) * 0.96;
    a[i + 1] = y + (g - y) * 0.96;
    a[i + 2] = y + (b - y) * 0.96;
    a[i + 3] = 255;
  }
}

/** "cinema" film print (same math as assets/luts/cinema_lut.py): filmic curve, print black/white, saturation, split tone. */
function gradeCinema(a) {
  const A = 0.22, B = 0.30, C = 0.10, D = 0.20, E = 0.01, F = 0.30;
  const f = (v) => (v * (A * v + C * B) + D * E) / (v * (A * v + B) + D * F) - E / F;
  const tone = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const x = i / 255, lin = x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    const t = 0.035 + Math.min(1, Math.max(0, f(lin * 2.2) / f(5))) * 0.925;
    tone[i] = t <= 0.0031308 ? t * 12.92 : 1.055 * t ** (1 / 2.4) - 0.055;
  }
  for (let i = 0; i < a.length; i += 4) {
    let r = tone[a[i]], g = tone[a[i + 1]], b = tone[a[i + 2]];
    const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const sat = 0.78 - 0.25 * Math.max(0, L - 0.6);
    const sh = Math.max(0, 1 - L / 0.45) ** 1.5, hi = Math.min(1, Math.max(0, (L - 0.5) / 0.5));
    r = L + (r - L) * sat - 0.020 * sh + 0.035 * hi + 0.012;
    g = L + (g - L) * sat + 0.008 * sh + 0.012 * hi + 0.004;
    b = L + (b - L) * sat + 0.030 * sh - 0.030 * hi - 0.010;
    a[i] = r * 255; a[i + 1] = g * 255; a[i + 2] = b * 255; a[i + 3] = 255;
  }
}

/**
 * Grade a decoded image (anything drawImage takes, with width/height) into the media store, so draw() stays
 * synchronous: monochrome unless grade 'modern' / 'cinema'. The platform decodes the file (Bun render: media_node.js loadMedia;
 * browser editor: its loader) and calls this once per kind + src + grade.
 */
export function registerMedia(kind, src, grade, img) {
  const k = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const c = createCanvas(Math.round(img.width * k), Math.round(img.height * k));
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  const px = g.getImageData(0, 0, c.width, c.height);
  const a = px.data;
  if (grade === 'modern') gradeModern(a);
  else if (grade === 'cinema') gradeCinema(a);
  else {
    const lut = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) lut[i] = GRADES[kind](i / 255) * 255;
    for (let i = 0; i < a.length; i += 4) {
      const v = lut[(a[i] * 77 + a[i + 1] * 150 + a[i + 2] * 29) >> 8];
      a[i] = a[i + 1] = a[i + 2] = v;
      a[i + 3] = 255;
    }
  }
  g.putImageData(px, 0, 0);
  media.set(mediaKey(kind, src, grade), c);
}

/** Whether registerMedia already holds this kind + src + grade. */
export const hasMedia = (kind, src, grade) => media.has(mediaKey(kind, src, grade));

/**
 * Source rectangle { sx, sy, sw, sh } (image pixels) of a Ken Burns frame: focus (x, y) as image fractions, zoom z
 * (1 = the image just covers the frame). The window is clamped inside the image, so there are never black bars.
 */
export function coverRect(iw, ih, { x = 0.5, y = 0.5, z = 1 }) {
  const sc = Math.max(W / iw, H / ih) * Math.max(1, z);
  const sw = W / sc, sh = H / sc;
  return { sx: clamp(x * iw - sw / 2, 0, iw - sw), sy: clamp(y * ih - sh / 2, 0, ih - sh), sw, sh };
}

function plate(kind) {
  return function draw(ctx, t, d, { src, from, to, caption, grade }) {
    const img = media.get(mediaKey(kind, src, grade));
    if (!img) throw new Error(`${kind}: image not loaded (registerMedia it first): ${src}`);
    const a = { x: 0.5, y: 0.5, z: 1, ...from };
    const b = { ...a, z: a.z + 0.08, ...to };
    // mostly linear with a touch of ease, so a Ken Burns move never feels like it stops and starts
    const raw = seg(t, 0, d), u = lerp(raw, ease.smooth(raw), 0.4);
    const r = coverRect(img.width, img.height, { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), z: lerp(a.z, b.z, u) });
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, 0, 0, W, H);
    // darker edges, stronger on photos than on the paper-textured drawings
    const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 1.0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,0,${kind === 'photo' ? (grade === 'modern' ? 0.4 : 0.6) : 0.45})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    if (kind === 'drawing') tagLabel(ctx, 'CANLANDIRMA', seg(t, 0.2, 0.6));
    if (caption) captionLine(ctx, caption, Math.min(seg(t, 0.6, 1.1), 1 - seg(t, d - 0.5, d - 0.2)));
  };
}

/** Archive photo: graded black & white, Ken Burns from -> to. caption = small credit line, bottom left. */
export const photo = plate('photo');
/** AI charcoal reconstruction: same motion as photo, always carries the CANLANDIRMA tag. */
export const drawing = plate('drawing');

/** Pure black with grain (the main loop adds it); optional faint centred monospace text. */
export function blackShot(ctx, t, d, { text } = {}) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  if (!text) return;
  const lines = text.split('\n');
  let fs = 40;
  ctx.font = `${fs}px "Courier Prime"`;
  const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
  if (widest > 1500) { fs = Math.floor((fs * 1500) / widest); ctx.font = `${fs}px "Courier Prime"`; }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = `rgba(143,139,131,${0.6 * seg(t, 0.5, 1.4) * (1 - seg(t, d - 0.6, d - 0.2))})`;
  lines.forEach((l, i) => ctx.fillText(l, W / 2, H / 2 + (i - (lines.length - 1) / 2) * fs * 1.5));
}

// ---------------------------------------------------------------------------------------------------------------
// Newspaper front page recreated as typography.
// ---------------------------------------------------------------------------------------------------------------

const NP_W = 1500, NP_H = 1900, NP_PAD = 90, NP_INK = '#1d1a16';

function buildPaper({ paper, date, headline, sub }) {
  const c = createCanvas(NP_W, NP_H);
  const g = c.getContext('2d');
  g.fillStyle = '#c9bfa6';
  g.fillRect(0, 0, NP_W, NP_H);
  const img = g.getImageData(0, 0, NP_W, NP_H);
  const r = rng(11);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * 26;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  for (let k = 0; k < 7; k++) { // age stains
    const x = r() * NP_W, y = r() * NP_H, rad = 140 + r() * 300;
    const st = g.createRadialGradient(x, y, 0, x, y, rad);
    st.addColorStop(0, 'rgba(110,80,40,0.13)');
    st.addColorStop(1, 'rgba(110,80,40,0)');
    g.fillStyle = st;
    g.fillRect(0, 0, NP_W, NP_H);
  }
  const inner = NP_W - 2 * NP_PAD;
  g.fillStyle = NP_INK;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'center';
  // masthead between a heavy double rule and a plain rule
  g.fillRect(NP_PAD, 70, inner, 7);
  g.fillRect(NP_PAD, 86, inner, 2);
  let fs = 104;
  const mast = paper.toLocaleUpperCase('tr');
  g.font = `${fs}px "Libre Baskerville"`;
  while (g.measureText(mast).width > inner - 40 && fs > 40) { fs -= 4; g.font = `${fs}px "Libre Baskerville"`; }
  g.fillText(mast, NP_W / 2, 220);
  g.fillRect(NP_PAD, 252, inner, 3);
  g.font = '27px "Courier Prime"';
  g.fillText(date.toLocaleUpperCase('tr'), NP_W / 2, 298);
  g.fillRect(NP_PAD, 322, inner, 2);
  // headline: biggest size that keeps it within three lines
  const words = headline.toLocaleUpperCase('tr').split(' ').map((text) => ({ text }));
  let size = 150, lines;
  for (; size >= 84; size -= 12) {
    g.font = `${size}px "Anton"`;
    lines = layoutWords(g, words, inner - 40, size * 1.14, 0);
    if (lines.length <= 3) break;
  }
  g.textAlign = 'left';
  const top = 380, headTop = top;
  lines.forEach((ln) => {
    const lw = ln.words.at(-1).x + ln.words.at(-1).w;
    for (const w of ln.words) g.fillText(w.text, (NP_W - lw) / 2 + w.x, top + size * 0.95 + ln.y);
  });
  let y = top + size * 0.95 + lines.at(-1).y + 36;
  const headBottom = y - 36 + size * 0.1;
  if (sub) {
    g.fillRect(NP_W / 2 - 120, y, 240, 3);
    g.font = '38px "Libre Baskerville"';
    const sl = layoutWords(g, sub.split(' ').map((text) => ({ text })), inner - 160, 58, 0);
    y += 70;
    for (const ln of sl) {
      const lw = ln.words.at(-1).x + ln.words.at(-1).w;
      for (const w of ln.words) g.fillText(w.text, (NP_W - lw) / 2 + w.x, y + ln.y);
    }
    y += sl.at(-1).y + 40;
  }
  g.fillRect(NP_PAD, y, inner, 3);
  g.fillRect(NP_PAD, y + 8, inner, 1);
  y += 40;
  // dense filler columns: grey line blocks, blurred so no fake text is ever readable
  const cols = 5, gap = 34, cw = (inner - gap * (cols - 1)) / cols;
  const fc = createCanvas(NP_W, NP_H);
  const f = fc.getContext('2d');
  f.fillStyle = NP_INK;
  for (let k = 0; k < cols; k++) {
    const x = NP_PAD + k * (cw + gap);
    let yy = y;
    while (yy < NP_H - 130) {
      if (r() < 0.45) { // small bold sub-headline
        const hw = cw * (0.55 + r() * 0.4);
        f.globalAlpha = 0.85;
        f.fillRect(x, yy, hw, 20);
        yy += 36;
      }
      f.globalAlpha = 0.6;
      const n = 6 + Math.floor(r() * 9);
      for (let i = 0; i < n && yy < NP_H - 130; i++, yy += 14) {
        f.fillRect(x, yy, i === n - 1 ? cw * (0.25 + r() * 0.5) : cw, 6);
      }
      yy += 26;
    }
  }
  g.save();
  g.filter = 'blur(1.8px)';
  g.globalAlpha = 0.9;
  g.drawImage(fc, 0, 0);
  g.restore();
  for (let k = 1; k < cols; k++) g.fillRect(NP_PAD + k * (cw + gap) - gap / 2, y, 1.5, NP_H - 130 - y);
  // folds and worn edges
  g.fillStyle = 'rgba(0,0,0,0.10)';
  g.fillRect(0, NP_H / 2 - 1, NP_W, 3);
  g.fillRect(NP_W / 2 - 1, 0, 3, NP_H);
  const edge = g.createLinearGradient(0, 0, NP_W, 0);
  edge.addColorStop(0, 'rgba(60,40,20,0.28)');
  edge.addColorStop(0.06, 'rgba(60,40,20,0)');
  edge.addColorStop(0.94, 'rgba(60,40,20,0)');
  edge.addColorStop(1, 'rgba(60,40,20,0.28)');
  g.fillStyle = edge;
  g.fillRect(0, 0, NP_W, NP_H);
  let maxW = 0;
  for (const ln of lines) maxW = Math.max(maxW, ln.words.at(-1).x + ln.words.at(-1).w);
  return { canvas: c, focusY: (headTop + headBottom) / 2 + 20, s1: Math.min(1.3, 1500 / Math.max(maxW, 900)) };
}

const papers = new Map();

/** 1920s front page: masthead, date line, big headline, optional sub-headline, blurred filler columns; slow push to the headline. */
export function headline(ctx, t, d, p) {
  const key = JSON.stringify([p.paper, p.date, p.headline, p.sub]);
  if (!papers.has(key)) papers.set(key, buildPaper(p));
  const { canvas, focusY, s1 } = papers.get(key);
  background(ctx, '#0c0b0a');
  const u = ease.smooth(seg(t, 0, d));
  const s0 = 0.78;
  const s = lerp(s0, s1, u);
  const cy = lerp((H / 2 - 50) / s0, Math.min(focusY, H / 2 / s1 + 50), u); // end view keeps the masthead rule in frame
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-0.01);
  ctx.scale(s, s);
  ctx.translate(-NP_W / 2, -cy);
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 60;
  ctx.drawImage(canvas, 0, 0);
  ctx.restore();
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0.3)');
  g.addColorStop(0.25, 'rgba(0,0,0,0)');
  g.addColorStop(0.75, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.5)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

// ---------------------------------------------------------------------------------------------------------------
// Vote counter and typewriter list.
// ---------------------------------------------------------------------------------------------------------------

const COUNT_DUR = 1.5;

/** Counter: each row's number counts up from 0 over 1.5 s (rows stagger by 0.35 s from `at`); red rows get a red bar. */
export function counter(ctx, t, d, { title, rows, at = 0.6 }) {
  background(ctx);
  ctx.save();
  push(ctx, 1 + 0.03 * ease.smooth(t / d));
  const n = rows.length;
  const rowH = n <= 2 ? 270 : n === 3 ? 230 : 180;
  const numSize = Math.round(rowH * 0.78);
  const vals = rows.map((r) => {
    const v = Number(r.value);
    if (!Number.isFinite(v)) throw new Error(`counter: row value is not a number: ${r.label}`);
    return v;
  });
  const fmt = (v) => Math.round(v).toLocaleString('tr-TR');
  ctx.textBaseline = 'alphabetic';
  ctx.font = `${numSize}px "Anton"`;
  const numW = Math.max(...vals.map((v) => ctx.measureText(fmt(v)).width));
  let lfs = 46;
  ctx.font = `${lfs}px "Courier Prime"`;
  const labelW = () => Math.max(...rows.map((r) => ctx.measureText(r.label.toLocaleUpperCase('tr')).width));
  let lw = labelW();
  const gapX = 56;
  while (numW + gapX + lw > 1560 && lfs > 26) { lfs -= 2; ctx.font = `${lfs}px "Courier Prime"`; lw = labelW(); }
  const x0 = (W - (numW + gapX + lw)) / 2;
  const blockH = n * rowH;
  const top = (H - blockH) / 2 + (title ? 50 : 0);
  if (title) {
    ctx.font = '40px "Courier Prime"';
    ctx.textAlign = 'left';
    ctx.fillStyle = `rgba(143,139,131,${ease.out(seg(t, 0.1, 0.6))})`;
    ctx.fillText(title.toLocaleUpperCase('tr'), x0, top - 70);
    ctx.fillStyle = `rgba(52,51,47,${ease.out(seg(t, 0.1, 0.6))})`;
    ctx.fillRect(x0, top - 44, numW + gapX + lw, 3);
  }
  const maxV = Math.max(...vals, 1);
  rows.forEach((row, i) => {
    const red = row.color === 'red';
    const a = ease.out(seg(t, at + i * 0.35 - 0.2, at + i * 0.35 + 0.2));
    if (a <= 0) return;
    const p = ease.out(seg(t, at + i * 0.35, at + i * 0.35 + COUNT_DUR));
    const base = top + i * rowH + numSize + 14;
    ctx.globalAlpha = a;
    ctx.fillStyle = red ? P.red : P.ink;
    ctx.textAlign = 'right';
    ctx.font = `${numSize}px "Anton"`;
    ctx.fillText(fmt(vals[i] * p), x0 + numW, base);
    ctx.textAlign = 'left';
    ctx.font = `${lfs}px "Courier Prime"`;
    ctx.fillStyle = red ? P.ink : P.dim;
    ctx.fillText(row.label.toLocaleUpperCase('tr'), x0 + numW + gapX, base - numSize * 0.18);
    // value bar under the row
    ctx.fillStyle = P.faint;
    ctx.fillRect(x0, base + 16, numW + gapX + lw, 4);
    ctx.fillStyle = red ? P.red : P.dim;
    ctx.fillRect(x0, base + 16, (numW + gapX + lw) * (vals[i] / maxV) * p, 4);
    ctx.globalAlpha = 1;
  });
  ctx.restore();
}

/** Typewriter list: title (optional), then one line after another at `cps` characters per second with a blinking cursor. */
export function list(ctx, t, d, { title, lines, cps = 20 }) {
  background(ctx);
  ctx.save();
  push(ctx, 1 + 0.03 * ease.smooth(t / d));
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const n = lines.length;
  let fs = Math.min(54, Math.floor((H - 380) / (Math.max(n, 1) * 1.55)));
  ctx.font = `${fs}px "Courier Prime"`;
  let widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
  if (widest > 1480) { fs = Math.floor((fs * 1480) / widest); ctx.font = `${fs}px "Courier Prime"`; widest = Math.max(...lines.map((l) => ctx.measureText(l).width)); }
  const lh = fs * 1.55;
  const markW = fs * 1.1;
  const x0 = (W - (widest + markW)) / 2;
  const titleH = title ? 120 : 0;
  const top = (H - (n * lh + titleH)) / 2 + titleH + fs * 0.8;
  let clock = 0.4, cursor = null;
  if (title) {
    ctx.font = 'bold 44px "Courier Prime"';
    const tt = typed(title.toLocaleUpperCase('tr'), t - clock, cps * 1.4);
    ctx.fillStyle = P.ink;
    ctx.fillText(tt, x0, top - fs * 0.8 - 76);
    const tw = ctx.measureText(title.toLocaleUpperCase('tr')).width;
    ctx.fillStyle = P.red;
    ctx.fillRect(x0, top - fs * 0.8 - 52, tw * ease.out(seg(t, clock + 0.2, clock + 0.9)), 4);
    clock += title.length / (cps * 1.4) + 0.5;
    if (t < clock) cursor = { x: x0 + ctx.measureText(tt).width + 6, y: top - fs * 0.8 - 114, h: 50, w: 24, c: P.ink };
  }
  ctx.font = `${fs}px "Courier Prime"`;
  lines.forEach((ln, i) => {
    const s = typed(ln, t - clock, cps);
    const y = top + i * lh;
    if (t >= clock) {
      ctx.fillStyle = P.red;
      ctx.fillRect(x0, y - fs * 0.42, fs * 0.3, fs * 0.3);
      ctx.fillStyle = P.ink;
      ctx.fillText(s, x0 + markW, y);
      if (s.length < ln.length || i === n - 1) cursor = { x: x0 + markW + ctx.measureText(s).width + 6, y: y - fs * 0.82, h: fs * 0.95, w: fs * 0.5, c: P.ink };
    }
    clock += ln.length / cps + 0.35;
  });
  if (cursor && osc(t, 2) > 0) {
    ctx.fillStyle = cursor.c;
    ctx.fillRect(cursor.x, cursor.y, cursor.w, cursor.h);
  }
  ctx.restore();
}

/** Every shot type the episode renderer understands. */
export const SHOT_TYPES = { dateCard, mapShot, documentShot, timelineShot, questionCard, photo, drawing, black: blackShot, headline, counter, list };
