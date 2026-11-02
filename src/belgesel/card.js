// "card": restrained film-title typography over any part (the Sinema hero, out/onizleme/stil2/4-sinema-kahraman.jpg;
// prototype render/stil_lab/hibrit/sinema.py). Part-level prop inside any shot spec (compose.js draws it after the
// part, inside the part's transforms, so whips / punches carry it):
//   "card": {
//     "letterbox": true,        2.39:1 bars ease in over 0.5 s from the first item's `at` (or 0)
//     "pos": "center" | "lowerLeft" | "upperCenter"     (default center)
//     "scrim": 0.35,            soft darkening behind the type block (0 = none, default 0.35)
//     "items": [{"role": "kicker"|"title"|"quote"|"by"|"rule", "text": "…", "at": 0.4, "out": 3.2, "size": px}]
//   }
// Roles: kicker = small spaced Inter caps (ink 70 %); title = large letter-spaced Cormorant Garamond Light caps,
// warm off-white (shrinks to fit the safe width; lowerLeft uses a smaller default); quote = Libre Baskerville Italic;
// by = tiny spaced Inter caps (ink 55 %); rule = short #FF5A36 line (60 x 3 px). `size` overrides the role's px size.
// Items stack top to bottom in array order. Each fades / rises in over 0.5 s from `at` (seconds from the part start);
// `out` = gone at that time (0.4 s fade before it). The whole card fades out over the last 0.3 s of the part unless
// the next part carries the same card; a part continuing the previous part's card shows it at once (no ease-in).
import { GlobalFonts } from '@napi-rs/canvas';
import { join } from 'node:path';
import { clamp, ease, seg } from '../lib/util.js';
import { H, W } from './look.js';

const FONTS = join(import.meta.dir, '../../assets/fonts');
GlobalFonts.registerFromPath(join(FONTS, 'CormorantGaramond-Light.ttf'), 'Cormorant Garamond');
GlobalFonts.registerFromPath(join(FONTS, 'CormorantGaramond-Medium.ttf'), 'Cormorant Garamond');
GlobalFonts.registerFromPath(join(FONTS, 'LibreBaskerville-Italic.ttf'), 'Libre Baskerville Italic');

const INK = '236,228,214';
const ACCENT = '#FF5A36';
const bar = () => (H - W / 2.39) / 2; // letterbox bar height
const SAFE = 140; // side margin
export const CARD_POS = ['center', 'lowerLeft', 'upperCenter'];
export const CARD_ROLES = ['kicker', 'title', 'quote', 'by', 'rule'];

/** Per role: font (size px), tracking (px), ink alpha, line box height (x size) and the gap below it (px). */
const ROLE = {
  kicker: { size: 22, font: (s) => `600 ${s}px Inter`, track: 7 / 22, alpha: 0.7, box: 1.0, gap: 26 },
  title: { size: 150, font: (s) => `300 ${s}px "Cormorant Garamond"`, track: 24 / 150, alpha: 1, box: 0.66, gap: 46 },
  quote: { size: 34, font: (s) => `${s}px "Libre Baskerville Italic"`, track: 0, alpha: 0.92, box: 1.0, gap: 24 },
  by: { size: 17, font: (s) => `600 ${s}px Inter`, track: 6 / 17, alpha: 0.55, box: 1.0, gap: 20 },
  rule: { size: 3, alpha: 1, box: 1, gap: 30 },
};
const LOWER_LEFT_TITLE = 88;

/** Validate a card spec once; throws with `where`. */
export function cardPlan(card, where) {
  if (!card || typeof card !== 'object') throw new Error(`${where}: card must be an object`);
  const pos = card.pos ?? 'center';
  if (!CARD_POS.includes(pos)) throw new Error(`${where}: card.pos "${pos}" (${CARD_POS.join(', ')})`);
  if (!Array.isArray(card.items) || !card.items.length) throw new Error(`${where}: card.items must be a non-empty array`);
  const items = card.items.map((it, k) => {
    if (!CARD_ROLES.includes(it?.role)) throw new Error(`${where}: card.items[${k}].role "${it?.role}" (${CARD_ROLES.join(', ')})`);
    if (it.role !== 'rule' && typeof it.text !== 'string') throw new Error(`${where}: card.items[${k}] (${it.role}) needs text`);
    for (const f of ['at', 'out', 'size']) {
      if (it[f] !== undefined && typeof it[f] !== 'number') throw new Error(`${where}: card.items[${k}].${f} must be a number`);
    }
    const size = it.size ?? (it.role === 'title' && pos === 'lowerLeft' ? LOWER_LEFT_TITLE : ROLE[it.role].size);
    return { role: it.role, text: it.role === 'rule' ? '' : it.text, at: it.at ?? 0, out: it.out ?? null, size };
  });
  const scrim = card.scrim ?? 0.35;
  if (!(scrim >= 0 && scrim <= 1)) throw new Error(`${where}: card.scrim must be within 0..1`);
  return { pos, scrim, letterbox: Boolean(card.letterbox), items, start: Math.min(...items.map((i) => i.at)), key: JSON.stringify(card), layout: null };
}

/** Width of `text` with `track` px after every glyph but the last. */
function spacedWidth(ctx, text, track) {
  let w = 0;
  for (const ch of text) w += ctx.measureText(ch).width + track;
  return w - (text.length ? track : 0);
}

/** Lay the block out once (needs a context for measuring): per item x anchor, top y, font, size. */
function layout(ctx, plan) {
  const left = plan.pos === 'lowerLeft';
  const maxW = W - 2 * SAFE;
  const rows = plan.items.map((it) => {
    const r = ROLE[it.role];
    if (it.role === 'rule') return { it, h: r.size, gap: r.gap, w: 60 };
    let size = it.size;
    ctx.font = r.font(size);
    let w = spacedWidth(ctx, it.text, r.track * size);
    if (w > maxW) { // shrink to fit the safe width
      size *= maxW / w;
      ctx.font = r.font(size);
      w = spacedWidth(ctx, it.text, r.track * size);
    }
    return { it, size, font: r.font(size), track: r.track * size, h: size * r.box, gap: r.gap * (size / r.size) ** 0.5, w };
  });
  const total = rows.reduce((a, r, i) => a + r.h + (i < rows.length - 1 ? r.gap : 0), 0);
  let y = plan.pos === 'upperCenter' ? 250 : left ? H - 150 - total : H / 2 - total / 2;
  for (const r of rows) { r.y = y; y += r.h + r.gap; }
  return { rows, x: left ? SAFE : W / 2, left, top: rows[0].y, bottom: rows[rows.length - 1].y + rows[rows.length - 1].h };
}

/** Alpha 0..1 of an item at part time t (in: 0.5 s from `at`; out: 0.4 s fade ending at `out`). */
function itemIn(it, t, cont) { return cont ? 1 : ease.out(seg(t, it.at, it.at + 0.5)); }
function itemOut(it, t) { return it.out == null ? 1 : 1 - seg(t, it.out - 0.4, it.out); }

/**
 * Draw the card at part time t (part length d). cont = the previous part carries the same card (no ease-in);
 * keep = the next part does (no fade-out at the end).
 */
export function drawCard(ctx, plan, t, d, { cont = false, keep = false } = {}) {
  const lay = plan.layout ??= layout(ctx, plan);
  const end = keep ? 1 : 1 - seg(t, d - 0.3, d);
  if (end <= 0) return;
  // scrim: soft vertical darkening behind the block, following the card's envelope
  const env = end * Math.max(...plan.items.map((it) => Math.min(itemIn(it, t + 0.2, cont), itemOut(it, t))));
  if (plan.scrim > 0 && env > 0) {
    const a = plan.scrim * env;
    let g;
    if (plan.pos === 'upperCenter') {
      g = ctx.createLinearGradient(0, 0, 0, lay.bottom + 260);
      g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(0.2, `rgba(0,0,0,${a})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    } else if (plan.pos === 'lowerLeft') {
      g = ctx.createLinearGradient(0, H, 0, lay.top - 260);
      g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(0.2, `rgba(0,0,0,${a})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    } else {
      const c = (lay.top + lay.bottom) / 2, r = (lay.bottom - lay.top) / 2 + 230;
      g = ctx.createLinearGradient(0, c - r, 0, c + r);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, `rgba(0,0,0,${a})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  if (plan.letterbox) {
    const b = bar() * end * (cont ? 1 : ease.inOut(seg(t, plan.start, plan.start + 0.5)));
    if (b > 0) {
      ctx.fillStyle = 'rgb(6,6,7)';
      ctx.fillRect(-W, -H, 3 * W, H + b);
      ctx.fillRect(-W, H - b, 3 * W, H + b);
    }
  }
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  for (const r of lay.rows) {
    const u = itemIn(r.it, t, cont);
    const a = clamp(Math.min(u, itemOut(r.it, t)) * end);
    if (a <= 0) continue;
    const y = r.y + (1 - u) * 14; // rise
    if (r.it.role === 'rule') {
      ctx.fillStyle = ACCENT;
      ctx.globalAlpha = a;
      ctx.fillRect(lay.left ? lay.x : lay.x - r.w / 2, y, r.w, r.h);
      continue;
    }
    ctx.globalAlpha = 1;
    ctx.font = r.font;
    ctx.fillStyle = `rgba(${INK},${ROLE[r.it.role].alpha * a})`;
    const base = y + r.h * (r.it.role === 'title' ? 1 : 0.78);
    let x = lay.left ? lay.x : lay.x - r.w / 2;
    if (!r.track) { ctx.fillText(r.it.text, x, base); continue; }
    for (const ch of r.it.text) { ctx.fillText(ch, x, base); x += ctx.measureText(ch).width + r.track; }
  }
  ctx.restore();
}
