// Shared look of the documentary format (siyaset channel): frame size, palette, fonts, film grain.
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { join } from 'node:path';
import { clamp, rng } from '../lib/util.js';

/** Frame size: 1920x1080 (default) or 1080x1920 (9:16, Shorts). Live bindings: read W/H at draw time, never cache
 *  them at import; createComposition (and every renderAt) calls setFrame with the episode's size. W/H-sized caches
 *  elsewhere compare their canvas size with W/H and rebuild. */
export let W = 1920, H = 1080;
export const FRAME_SIZES = ['1920x1080', '1080x1920'];
export function setFrame(w, h) {
  if (!FRAME_SIZES.includes(`${w}x${h}`)) throw new Error(`frame size must be ${FRAME_SIZES.join(' or ')} (got ${w}x${h})`);
  W = w;
  H = h;
}

/** Black-grey with one accent (red); paper tones only for on-screen documents. */
export const P = {
  bg: '#0a0a0b',
  ink: '#e8e4dc',
  dim: '#8f8b83',
  faint: '#34332f',
  land: '#141413',
  red: '#c1121f',
  paper: '#d6cdb9',
  paperInk: '#1d1a16',
};

const FONTS = join(import.meta.dir, '../../assets/fonts');
GlobalFonts.registerFromPath(join(FONTS, 'CourierPrime-Regular.ttf'), 'Courier Prime');
GlobalFonts.registerFromPath(join(FONTS, 'CourierPrime-Bold.ttf'), 'Courier Prime');
GlobalFonts.registerFromPath(join(FONTS, 'LibreBaskerville-Regular.ttf'), 'Libre Baskerville');
GlobalFonts.registerFromPath(join(FONTS, 'Anton-Regular.ttf'), 'Anton');
// Inter (OFL, rsms/inter v4.1): the modern sans of the video-essay look
for (const w of ['Regular', 'SemiBold', 'Bold', 'Black']) GlobalFonts.registerFromPath(join(FONTS, `Inter-${w}.ttf`), 'Inter');

/** Modern video-essay palette (episode.json "look": "modern"): one warm accent, one cool colour only for AI/machine. */
export const PM = {
  bg: '#0c0d10',
  panel: '#16181d',
  line: '#2a2d34',
  ink: '#f3f1ec',
  dim: '#8d9099',
  faint: '#3a3d45',
  accent: '#ff5a36',
  cool: '#6fa8ff',
};

/** Frame-wide finishing per look: grain amount, exposure flicker, vignette strength. */
export const LOOKS = {
  default: { grain: 0.1, flicker: 0.035, vignette: 0.75 },
  modern: { grain: 0.03, flicker: 0.01, vignette: 0.35 },
};

export function background(ctx, color = P.bg) {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, H);
}

/** Scale the frame around (cx, cy): slow push-ins without moving the subject off its point. */
export function push(ctx, s, cx = W / 2, cy = H / 2) {
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.translate(-cx, -cy);
}

/** Characters of `text` typed by time t at `cps` characters per second. */
export const typed = (text, t, cps) => text.slice(0, clamp(Math.floor(t * cps), 0, text.length));

const GRAIN = Array.from({ length: 6 }, (_, k) => {
  const c = createCanvas(256, 256);
  const g = c.getContext('2d');
  const img = g.createImageData(256, 256);
  const r = rng(101 + k);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = r() * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
});

/** Film grain + a faint exposure flicker; `f` is the frame number so the noise never repeats in place. */
export function grain(ctx, f, amount = 0.1, flickerMax = 0.035) {
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = amount;
  ctx.fillStyle = ctx.createPattern(GRAIN[f % GRAIN.length], 'repeat');
  ctx.translate(-((f * 37) % 256), -((f * 91) % 256));
  ctx.fillRect(0, 0, W + 256, H + 256);
  ctx.restore();
  const flicker = rng(f * 7919)() * flickerMax;
  ctx.fillStyle = `rgba(0,0,0,${flicker})`;
  ctx.fillRect(0, 0, W, H);
}

export function vignette(ctx, strength = 0.75) {
  const R = Math.min(W, H); // the short side: the same falloff in 16:9 and 9:16
  const g = ctx.createRadialGradient(W / 2, H / 2, R * 0.35, W / 2, H / 2, R * 1.05);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

/** Black over the frame: a = 1 fully black. */
export function black(ctx, a) {
  if (a <= 0) return;
  ctx.fillStyle = `rgba(0,0,0,${clamp(a)})`;
  ctx.fillRect(0, 0, W, H);
}

/** Lower-third source line: short red bar + monospace text, bottom left. */
export function sourceTag(ctx, text, alpha = 1) {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = '30px "Courier Prime"';
  ctx.fillStyle = 'rgba(8,8,8,0.82)';
  ctx.fillRect(84, H - 142, ctx.measureText(text).width + 64, 64);
  ctx.fillStyle = P.red;
  ctx.fillRect(96, H - 132, 6, 44);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = P.ink;
  ctx.fillText(text, 122, H - 110);
  ctx.restore();
}

/** Slide/fade envelope for overlays: in over [a, a+0.5], out over [d-0.4-0.5, d-0.4]; 0..1. */
export function strapAlpha(t, d, a = 0.4) {
  return Math.min(clamp((t - a) / 0.5), 1 - clamp((t - (d - 0.9)) / 0.5));
}

/** Name strap (kim kimdir): red bar, name in Anton, role in monospace; slides in from the left. */
export function whoisStrap(ctx, { name, role }, alpha) {
  if (alpha <= 0) return;
  const e = 1 - (1 - alpha) ** 3;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(-(1 - e) * 60, 0);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const nm = name.toLocaleUpperCase('tr');
  ctx.font = '58px "Anton"';
  const nameW = ctx.measureText(nm).width;
  ctx.font = '28px "Courier Prime"';
  const roleW = role ? ctx.measureText(role).width : 0;
  const y = H - 304, h = role ? 136 : 92;
  ctx.fillStyle = 'rgba(8,8,8,0.82)';
  ctx.fillRect(84, y, Math.max(nameW, roleW) + 64, h);
  ctx.fillStyle = P.red;
  ctx.fillRect(96, y + 12, 6, h - 24);
  ctx.fillStyle = P.ink;
  ctx.font = '58px "Anton"';
  ctx.fillText(nm, 122, y + 66);
  if (role) {
    ctx.font = '28px "Courier Prime"';
    ctx.fillStyle = P.dim;
    ctx.fillText(role, 122, y + 110);
  }
  ctx.restore();
}

/** Small label top right (e.g. "CANLANDIRMA"): red bar + bold monospace text on a dark plate. */
export function tagLabel(ctx, text, alpha = 1) {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = 'bold 26px "Courier Prime"';
  const w = ctx.measureText(text).width + 56;
  ctx.fillStyle = 'rgba(8,8,8,0.82)';
  ctx.fillRect(W - 84 - w, 64, w, 52);
  ctx.fillStyle = P.red;
  ctx.fillRect(W - 84 - w + 12, 72, 5, 36);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = P.ink;
  ctx.fillText(text, W - 84 - w + 34, 91);
  ctx.restore();
}

/** Small credit line, bottom left, under any lower-third (photo captions). */
export function captionLine(ctx, text, alpha = 1) {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = '24px "Courier Prime"';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(8,8,8,0.72)';
  ctx.fillRect(84, H - 80, ctx.measureText(text).width + 24, 38);
  ctx.fillStyle = P.ink;
  ctx.globalAlpha = alpha * 0.85;
  ctx.fillText(text, 96, H - 52);
  ctx.restore();
}
