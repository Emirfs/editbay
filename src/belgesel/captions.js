// Burned word-highlight captions (episode.json "captions"), drawn by compose.js renderAt over every shot that has
// narration words (timeline shots[].words, absolute seconds, optional "who"), after the shot overlays and before the
// frame finish. A shot opts out with shot-level "captions": false.
//   "captions": {"style": "pop", "y": 0.62, "colors": {"<who>": "#ffd23f"}}
//   style  'pop' (Shorts/TikTok): chunks of at most 3 words (a chunk also ends at punctuation, a pause > 0.25 s, a
//          speaker change and the shot end), heavy rounded type (Fredoka Bold), white with a thick dark outline; the
//          word being spoken turns the speaker's colour (colors[who], default yellow) with a small scale pop; each
//          chunk scales in over 0.1 s.
//   y      frame-height fraction of the text centre (default 0.62). Text stays inside the safe zone: at 9:16 the
//          Shorts UI margins (1080x1920: top 288, bottom 672, left 48, right 192 px); the font shrinks to fit the width.
//   colors highlight colour per speaker ("who" of the timeline words; words without "who" use the default).
import { GlobalFonts } from '@napi-rs/canvas';
import { join } from 'node:path';
import { clamp, ease, lerp, seg } from '../lib/util.js';
import { H, W } from './look.js';

GlobalFonts.registerFromPath(join(import.meta.dir, '../../assets/fonts/Fredoka-Bold.ttf'), 'Fredoka Captions');

export const CAPTION_STYLES = ['pop'];
const MAX_WORDS = 3, PAUSE = 0.25, HOLD = 0.35; // words per chunk, pause that ends a chunk (s), shown after the last word (s)
const IN = 0.1, POP = 0.12, POP_SCALE = 1.12; // chunk scale-in (s), word pop length (s) and peak scale
const HIGHLIGHT = '#ffd23f';
const ENDS_PHRASE = /[.,!?;:\u2026\u2014\u2013]["'\u2019\u201d)\]]*$/;

/**
 * Validate episode "captions" and cut the narration of every captioned shot into chunks:
 * { y, colors, chunks: [{ start, end, words: [{ text, start, end, who }] }] } in time order; null when `spec` is absent.
 */
export function captionPlan(spec, shots) {
  if (spec == null) return null;
  if (typeof spec !== 'object' || Array.isArray(spec)) throw new Error('captions must be an object {style, y, colors}');
  const style = spec.style ?? 'pop';
  if (!CAPTION_STYLES.includes(style)) throw new Error(`captions.style: unknown "${style}" (known: ${CAPTION_STYLES.join(', ')})`);
  const y = spec.y ?? 0.62;
  if (typeof y !== 'number' || !(y >= 0 && y <= 1)) throw new Error(`captions.y must be a frame-height fraction 0..1 (got ${spec.y})`);
  const colors = spec.colors ?? {};
  if (typeof colors !== 'object' || Array.isArray(colors) || Object.values(colors).some((c) => typeof c !== 'string')) {
    throw new Error('captions.colors must map a speaker ("who") to a CSS colour string');
  }
  const chunks = [];
  for (const s of shots) {
    // words spoken inside the shot only (keeps the chunks in time order)
    const words = s.captions === false ? [] : (s.words ?? []).filter((w) => w.start >= s.start - 1e-6 && w.start < s.end);
    if (!words.length) continue;
    const first = chunks.length;
    let cur = null;
    words.forEach((w, i) => {
      const prev = words[i - 1];
      const brk = !cur || cur.words.length >= MAX_WORDS || ENDS_PHRASE.test(prev.w) || w.start - prev.end > PAUSE || w.who !== prev.who;
      if (brk) chunks.push(cur = { start: w.start, words: [] });
      // trailing commas / full stops read as noise in big captions; ! and ? stay
      cur.words.push({ text: w.w.replace(/[.,;:]+$/, '') || w.w, start: w.start, end: w.end, who: w.who });
    });
    for (let k = first; k < chunks.length; k++) {
      const c = chunks[k], next = chunks[k + 1];
      c.end = Math.min(c.words.at(-1).end + HOLD, next ? next.start : Infinity, s.end);
    }
  }
  return { y, colors, chunks };
}

/** Text-safe frame margins in px: the Shorts UI at 9:16, plain title-safe margins in 16:9. */
function safeZone() {
  return W < H
    ? { l: (W * 48) / 1080, r: (W * 192) / 1080, t: (H * 288) / 1920, b: (H * 672) / 1920 }
    : { l: W * 0.07, r: W * 0.07, t: H * 0.1, b: H * 0.1 };
}

/** The chunk showing at absolute time T (or nothing between chunks), drawn in W x H coordinates. */
export function drawCaptions(ctx, plan, T) {
  const { chunks } = plan;
  let lo = 0, hi = chunks.length - 1, k = -1;
  while (lo <= hi) { // last chunk starting at or before T
    const m = (lo + hi) >> 1;
    if (chunks[m].start <= T + 1e-6) { k = m; lo = m + 1; } else hi = m - 1;
  }
  const c = chunks[k];
  if (!c || T >= c.end) return;
  const z = safeZone();
  let size = 0.085 * Math.min(W, H);
  ctx.save();
  ctx.font = `${size}px "Fredoka Captions"`;
  let widths = c.words.map((w) => ctx.measureText(w.text).width);
  let space = ctx.measureText(' ').width;
  let total = widths.reduce((a, b) => a + b, 0) + space * (widths.length - 1);
  // fit the width (outline and the active word's pop included)
  const maxW = W - z.l - z.r, need = (total + size * 0.14) * POP_SCALE;
  if (need > maxW) {
    const k2 = maxW / need;
    size *= k2;
    widths = widths.map((w) => w * k2);
    space *= k2;
    total *= k2;
    ctx.font = `${size}px "Fredoka Captions"`;
  }
  const half = (total * POP_SCALE) / 2; // room for the popping word
  const cx = clamp(W / 2, z.l + half, W - z.r - half);
  const cy = clamp(plan.y * H, z.t + size * 0.6, H - z.b - size * 0.6);
  const u = seg(T, c.start, c.start + IN);
  const sc = lerp(0.7, 1, ease.out(u)); // no overshoot: the chunk never grows past its safe-zone fit
  ctx.translate(cx, cy);
  ctx.scale(sc, sc);
  ctx.globalAlpha = Math.min(1, u * 2);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.14;
  ctx.strokeStyle = '#15121b';
  // the active word: the last one started (held through the gaps inside a chunk); it pops and its neighbours make room
  let active = 0;
  c.words.forEach((w, i) => { if (w.start <= T + 1e-6) active = i; });
  const pops = c.words.map((w, i) => (i === active ? 1 + (POP_SCALE - 1) * Math.sin(Math.PI * seg(T, w.start, w.start + POP)) : 1));
  let x = -(total + widths.reduce((a, w, i) => a + w * (pops[i] - 1), 0)) / 2;
  const placed = c.words.map((w, i) => {
    const mid = x + (widths[i] * pops[i]) / 2;
    x += widths[i] * pops[i] + space;
    return { w, mid, pop: pops[i], fill: i === active ? plan.colors[w.who] ?? HIGHLIGHT : '#ffffff' };
  });
  // outlines (with a soft drop shadow) first, then every fill, so no outline cuts into a neighbour
  const pass = (draw) => {
    for (const p of placed) {
      ctx.save();
      ctx.translate(p.mid, 0);
      ctx.scale(p.pop, p.pop);
      draw(p);
      ctx.restore();
    }
  };
  pass((p) => ctx.strokeText(p.w.text, 0, 0));
  ctx.shadowColor = 'rgba(0,0,0,0)';
  pass((p) => { ctx.fillStyle = p.fill; ctx.fillText(p.w.text, 0, 0); });
  ctx.restore();
}
