// Keyframe tracks of the toon engine: `keys: [[t, {field: value, ..., ease}], ...]` (t = seconds from the part start).
// Every field is interpolated between the keys that set it (numbers and number arrays), eased by the arriving key's
// `ease`; strings / booleans / objects are stepped (held from the key that set them). Before the first key that sets
// a field it keeps its base value (the spec's top-level field, else the default) and takes the key's value at the
// key time (no easing into a field's first key); after its last key it holds the last value.
import { clamp, ease as E, lerp } from '../../lib/util.js';

const inBack = (t) => t * t * (2.70158 * t - 1.70158);
const inOutBack = (t) => {
  const c = 1.70158 * 1.525;
  return t < 0.5 ? ((2 * t) ** 2 * ((c + 1) * 2 * t - c)) / 2 : ((2 * t - 2) ** 2 * ((c + 1) * (t * 2 - 2) + c) + 2) / 2;
};

/** Ease names a key may carry: the curve of every field arriving at that key. */
export const EASES = {
  inOut: E.inOut, smooth: E.smooth, linear: (t) => t, in: E.in, out: E.out,
  back: E.outBack, // overshoot then settle (comedic snap)
  antic: inBack, // pull back first, then go (anticipation)
  snap: inOutBack, // anticipation + overshoot
  elastic: E.outElastic,
  hold: (t) => (t >= 1 ? 1 : 0), // keep the old value until the key time, then jump
};

const isNumArr = (v) => Array.isArray(v) && v.length && v.every((x) => typeof x === 'number');

/** Compile keys into per-field tracks: { field: [[t, value, easeFn]...] } (fields of nested `arms`/`legs` as "arms.l"). */
export function compileKeys(keys, where, nested = ['arms', 'legs']) {
  if (keys === undefined) return {};
  if (!Array.isArray(keys)) throw new Error(`${where}: keys must be [[t, {pose}], ...]`);
  const tracks = {};
  let last = -Infinity;
  keys.forEach((k, i) => {
    if (!Array.isArray(k) || typeof k[0] !== 'number' || typeof k[1] !== 'object' || !k[1]) {
      throw new Error(`${where}: keys[${i}] must be [t, {pose}] (got ${JSON.stringify(k)?.slice(0, 80)})`);
    }
    const [t, pose] = k;
    if (t < last) throw new Error(`${where}: key times must not decrease (${last} -> ${t})`);
    last = t;
    const name = pose.ease ?? 'inOut';
    const fn = EASES[name];
    if (!fn) throw new Error(`${where}: keys[${i}] unknown ease "${name}" (${Object.keys(EASES).join(', ')})`);
    const put = (f, v) => (tracks[f] ??= []).push([t, v, fn]);
    for (const [f, v] of Object.entries(pose)) {
      if (f === 'ease') continue;
      if (nested.includes(f) && v && typeof v === 'object' && !Array.isArray(v)) {
        for (const [side, sv] of Object.entries(v)) put(`${f}.${side}`, sv);
      } else put(f, v);
    }
  });
  return tracks;
}

/** Value of a track at t (eased between bracketing keys); before its first key: `dflt` (undefined if not given). */
export function sample(track, t, dflt) {
  if (!track) return dflt;
  if (t < track[0][0] - 1e-9) return dflt;
  if (t <= track[0][0]) return track[0][1];
  for (let k = 1; k < track.length; k++) {
    const [tb, vb, fn] = track[k];
    if (t < tb) {
      const [ta, va] = track[k - 1];
      const u = fn(clamp((t - ta) / (tb - ta || 1)));
      return mixValue(va, vb, u);
    }
  }
  return track[track.length - 1][1];
}

/** Interpolate numbers / number arrays / {target} objects; anything else steps at u >= 1 (held until the key). */
export function mixValue(a, b, u) {
  if (typeof a === 'number' && typeof b === 'number') return lerp(a, b, u);
  if (isNumArr(a) && isNumArr(b) && a.length === b.length) return a.map((x, i) => lerp(x, b[i], u));
  return u >= 1 ? b : a;
}

/** Stepped value: the last key at or before t that set the field (undefined before its first key). */
export function stepped(track, t) {
  if (!track) return undefined;
  let v;
  for (const [tk, vk] of track) { if (tk <= t + 1e-9) v = vk; else break; }
  return v;
}

/** Times at which a stepped track changes value (after its first key). */
export function changes(track) {
  const out = [];
  if (!track) return out;
  for (let k = 1; k < track.length; k++) if (JSON.stringify(track[k][1]) !== JSON.stringify(track[k - 1][1])) out.push(track[k][0]);
  return out;
}

/**
 * Distance travelled along x by time t (sum of |dx| over key intervals; eased intervals are monotonic) and the
 * speed (units/s) at t, from an x track mapped through `toUnits`. Before the first key: no motion.
 */
export function travel(track, t, toUnits) {
  if (!track || track.length < 2) return { dist: 0, speed: 0, dir: 0 };
  let dist = 0, dir = 0;
  for (let k = 1; k < track.length; k++) {
    const [ta, va] = track[k - 1], [tb, vb] = track[k];
    if (typeof va !== 'number' || typeof vb !== 'number') continue;
    if (t <= ta) break;
    const xe = t >= tb ? vb : sample(track, t);
    dist += Math.abs(toUnits(xe) - toUnits(va));
    if (vb !== va) dir = Math.sign(vb - va);
  }
  const h = 1 / 60, a = sample(track, t - h), b = sample(track, t + h);
  const vNow = typeof a === 'number' && typeof b === 'number' ? toUnits(b) - toUnits(a) : 0;
  return { dist, speed: Math.abs(vNow) / (2 * h), dir: vNow ? Math.sign(vNow) : dir };
}

// ---------- automatic life ----------
const hashU = (i, seed) => {
  let h = Math.imul(i ^ 0x27d4eb2d, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h ^= h >>> 15; h = Math.imul(h, 0x85ebca77); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
};

/** Eyelid closure 0..1 at absolute time T: irregular blinks (every ~2.2-4.6 s, sometimes double) + forced times. */
export function blinkAt(T, seed, extra = []) {
  const CELL = 3.4, LEN = 0.16;
  const pulse = (dt) => (dt >= 0 && dt < LEN ? Math.sin((dt / LEN) * Math.PI) : 0);
  let v = 0;
  const c = Math.floor(T / CELL);
  for (const k of [c - 1, c]) {
    const at = k * CELL + 0.3 + hashU(k, seed) * (CELL - 0.8);
    v = Math.max(v, pulse(T - at));
    if (hashU(k, seed + 7) < 0.22) v = Math.max(v, pulse(T - at - 0.24));
  }
  for (const at of extra) v = Math.max(v, pulse(T - at + 0.02));
  return v;
}

/** Talking-emphasis bump at absolute T from word starts: { nod (0..~1), brow (stressed words only) }. */
export function emphasisAt(T, words) {
  let nod = 0, brow = 0;
  if (!words) return { nod, brow };
  for (const w of words) {
    const dt = T - w.start;
    if (dt < 0) break;
    if (dt > 0.6) continue;
    const p = (dt / 0.09) * Math.exp(1 - dt / 0.09); // peaks at 0.09 s
    nod += p * (w.stress ? 1 : 0.35);
    if (w.stress) brow = Math.max(brow, p);
  }
  return { nod: Math.min(nod, 1.3), brow };
}

/** Whether a timeline word is stressed: long, exclaimed / asked, shouted, or the first word of a line. */
export function isStressed(w, first) {
  const txt = String(w.w ?? '');
  return first || w.end - w.start > 0.34 || /[!?]/.test(txt) || (txt.length > 1 && txt === txt.toUpperCase() && /[A-Z]/.test(txt));
}
