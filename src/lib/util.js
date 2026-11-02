export const TAU = Math.PI * 2;
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
/** 0..1 progress of t through [a, b]. */
export const seg = (t, a, b) => clamp((t - a) / (b - a));

export const ease = {
  in: (t) => t * t * t,
  out: (t) => 1 - (1 - t) ** 3,
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  smooth: (t) => t * t * (3 - 2 * t),
  outBack: (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
  outElastic: (t) => (t === 0 || t === 1 ? t : 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * (TAU / 3)) + 1),
};

/** Deterministic PRNG (mulberry32). */
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const osc = (t, hz, amp = 1, phase = 0) => Math.sin(t * hz * TAU + phase) * amp;

/** Eyes closed (1) for ~0.12 s every few seconds, offset per character. */
export function blink(t, seed = 0) {
  const period = 2.7 + (seed % 5) * 0.37;
  const p = ((t + seed * 0.61) % period) / period;
  const w = 0.12 / period;
  return p < w ? Math.sin((p / w) * Math.PI) : 0;
}
