// Stylised vector effects of toon scenes, drawn in the same ink style as the rigs (boiling outlines, flat fills).
// Each fx: {kind, at (s from the part start), dur, x, y (frame fractions, world space), s (scale), on (actor/prop id:
// follows its anchor; x/y then offset in rig units), ...kind options}. Times on twos follow the scene.
//   smoke      puffs rising and growing then shrinking away; n (8), color ('#e9e4da'), dur 1.6
//   stink      wavy green fumes rising from the point, looping; n (3), color ('#9bc34a'), dur = until the part ends
//   sparkle    four-point stars popping around the point, looping; n (5), r (spread px, 90), color ('#fff6c2')
//   boom       cartoon explosion: spiky burst (yellow/orange/red) + smoke ring; dur 0.9; shakes the camera
//   fire       campfire flames (three flickering tongues, inner yellow) + embers; looping; w (flame width px, 120)
//   speedlines anime focus lines from the frame edges toward x/y (dir: 'radial') or horizontal streaks
//              (dir: 'left' | 'right'); color ('#ffffff'), n (40), dur = until the part ends
//   impact     short white starburst with ink lines; dur 0.35; small camera shake
import { inkFill, inkLine, inkRings, INK, noise1 } from './brush.js';

export const FX_KINDS = ['smoke', 'stink', 'sparkle', 'boom', 'fire', 'speedlines', 'impact'];
const DUR = { smoke: 1.6, boom: 0.9, impact: 0.35, stink: Infinity, sparkle: Infinity, fire: Infinity, speedlines: Infinity };

const rnd = (i, seed) => (noise1(i + 0.5, seed) + 1) / 2; // hashed 0..1 per integer i
const circle = (x, y, r, n = 28) => {
  const pts = [];
  for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; pts.push(x + Math.cos(a) * r, y + Math.sin(a) * r); }
  return { pts, closed: true };
};
const star = (x, y, r0, r1, n, rot = 0, jitter = 0, seed = 0) => {
  const pts = [];
  for (let k = 0; k < n * 2; k++) {
    const a = rot + (k / (n * 2)) * Math.PI * 2, r = (k % 2 ? r1 : r0) * (1 + jitter * (rnd(k, seed) - 0.5));
    pts.push(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  return { pts, closed: true };
};

/** Camera shake (px offset) contributed by boom / impact fx at part time t. */
export function fxShake(fx, t, unit) {
  let amp = 0;
  for (const f of fx ?? []) {
    if (f.shake === false) continue;
    const base = f.kind === 'boom' ? 26 : f.kind === 'impact' ? 12 : 0;
    if (!base) continue;
    const u = (t - f.at) / (f.kind === 'boom' ? 0.5 : 0.25);
    if (u >= 0 && u < 1) amp = Math.max(amp, base * (f.s ?? 1) * unit * (1 - u) ** 2);
  }
  return amp;
}

/**
 * Draw every active fx at part time t. ctx is in frame px (camera applied by M: world -> frame); anchors: id ->
 * world [x, y] for `on`. env: { boilAmp, tick, light, unit, W, H, end (part length) }.
 */
export function drawFx(ctx, fx, t, M, anchors, env, layer) {
  for (const [i, f] of (fx ?? []).entries()) {
    if (Boolean(f.back) !== (layer === 'back')) continue;
    const dur = f.dur ?? DUR[f.kind];
    const tl = t - (f.at ?? 0);
    if (tl < 0 || tl > dur) continue;
    let wx = (f.x ?? 0.5) * env.W, wy = (f.y ?? 0.5) * env.H;
    if (f.on) {
      const a = anchors.get(f.on);
      if (!a) throw new Error(`toon fx[${i}] (${f.kind}): "on" = "${f.on}" is not an actor / prop of this shot`);
      wx = a[0] + (f.x ?? 0) * env.unit; wy = a[1] + (f.y ?? 0) * env.unit;
    }
    const [x, y] = [M[0] * wx + M[2] * wy + M[4], M[1] * wx + M[3] * wy + M[5]];
    const sc = (f.s ?? 1) * env.unit * Math.sqrt(Math.abs(M[0] * M[3] - M[1] * M[2]));
    const seed = 977 * (i + 1);
    const st = { boilAmp: env.boilAmp, tick: env.tick, seed, light: env.light, ow: 4 * sc };
    DRAW[f.kind]?.(ctx, f, tl, dur, x, y, sc, st, env);
    if (!DRAW[f.kind]) throw new Error(`toon fx[${i}]: unknown kind "${f.kind}" (${FX_KINDS.join(', ')})`);
  }
}

function blob(ctx, polys, fill, st, k) {
  const s = { ...st, seed: st.seed + k, fill, shade: null, misreg: [0, 0] };
  inkRings(ctx, polys, s);
  inkFill(ctx, polys, s);
}

const DRAW = {
  smoke(ctx, f, tl, dur, x, y, sc, st) {
    const n = f.n ?? 8, color = f.color ?? '#e9e4da';
    for (let k = 0; k < n; k++) {
      const d = rnd(k, st.seed) * 0.35, u = (tl - d) / (dur - d);
      if (u < 0 || u > 1) continue;
      const a = (rnd(k + 50, st.seed) - 0.5) * 2.2;
      const r = sc * (26 + 30 * rnd(k + 9, st.seed)) * Math.sin(Math.min(1, u * 1.6) * Math.PI * 0.5) * (1 - u * u);
      const px = x + Math.sin(a) * sc * 120 * u, py = y - sc * (40 + 220 * u) * (0.6 + 0.4 * rnd(k + 3, st.seed));
      if (r > 1) blob(ctx, [circle(px, py, r)], color, st, k);
    }
  },
  stink(ctx, f, tl, dur, x, y, sc, st) {
    const n = f.n ?? 3, color = f.color ?? '#9bc34a';
    for (let k = 0; k < n; k++) {
      const cyc = 1.6, ph = ((tl / cyc + k / n) % 1);
      const pts = [];
      const x0 = x + (k - (n - 1) / 2) * 34 * sc;
      for (let j = 0; j <= 16; j++) {
        const v = j / 16;
        pts.push(x0 + Math.sin(v * 7 + tl * 5 + k) * 12 * sc * (0.5 + v), y - sc * (20 + ph * 70 + v * 110));
      }
      const fade = Math.sin(ph * Math.PI);
      ctx.globalAlpha = fade;
      inkLine(ctx, [{ pts, closed: false }], { w: 13 * sc, color: INK, boilAmp: st.boilAmp, seed: st.seed + k, tick: st.tick });
      inkLine(ctx, [{ pts, closed: false }], { w: 7 * sc, color, boilAmp: st.boilAmp, seed: st.seed + k, tick: st.tick });
    }
    ctx.globalAlpha = 1;
  },
  sparkle(ctx, f, tl, dur, x, y, sc, st) {
    const n = f.n ?? 5, spread = (f.r ?? 90) * sc, color = f.color ?? '#fff6c2';
    for (let k = 0; k < n; k++) {
      const cyc = 0.9 + rnd(k, st.seed) * 0.6, cycle = Math.floor((tl + k * 0.37) / cyc), ph = ((tl + k * 0.37) / cyc) % 1;
      const px = x + (rnd(k * 31 + cycle, st.seed) - 0.5) * 2 * spread, py = y + (rnd(k * 17 + cycle, st.seed + 1) - 0.5) * 2 * spread;
      const r = sc * 22 * Math.sin(ph * Math.PI);
      if (r > 1.5) blob(ctx, [star(px, py, r, r * 0.28, 4, Math.PI / 4)], color, { ...st, ow: st.ow * 0.6 }, k);
    }
  },
  boom(ctx, f, tl, dur, x, y, sc, st) {
    const u = tl / dur;
    const grow = Math.min(1, tl / 0.12), shrink = u > 0.45 ? 1 - (u - 0.45) / 0.55 : 1;
    const R0 = sc * 190 * grow * shrink;
    if (R0 > 2) {
      const rot = Math.floor(tl * 12) * 0.13;
      blob(ctx, [star(x, y, R0, R0 * 0.62, 11, rot, 0.4, st.seed)], '#e2412b', st, 1);
      blob(ctx, [star(x, y, R0 * 0.72, R0 * 0.45, 9, -rot, 0.4, st.seed + 3)], '#f59a23', st, 2);
      blob(ctx, [star(x, y, R0 * 0.42, R0 * 0.28, 7, rot * 2, 0.3, st.seed + 5)], '#ffe25a', { ...st, ow: 0 }, 3);
    }
    if (u > 0.3) DRAW.smoke(ctx, { n: 10, color: '#8d8478' }, tl - 0.27, dur - 0.27, x, y + 40 * sc, sc * 1.4, st);
  },
  fire(ctx, f, tl, dur, x, y, sc, st) {
    const w = (f.w ?? 120) / 120;
    const tick = Math.floor(tl * 12);
    const tongue = (cx, h, wd, k) => {
      const pts = [], N = 26;
      for (let j = 0; j <= N; j++) {
        const v = j / N, a = v * Math.PI; // left base -> tip -> right base
        const side = Math.cos(a), lift = Math.sin(a);
        const wob = noise1(tick * 0.7 + v * 3 + k * 5, st.seed + k) * 0.22;
        pts.push(cx - side * wd * (1 - 0.15 * lift) + wob * wd * lift, y - lift ** 1.6 * h * (0.85 + 0.15 * noise1(tick * 0.9 + k, st.seed + 2)));
      }
      // round base
      for (let j = 1; j < 10; j++) { const a = (j / 10) * Math.PI; pts.push(cx + Math.cos(a) * wd, y + Math.sin(a) * wd * 0.35); }
      return { pts, closed: true };
    };
    const L = [[-0.32, 0.72, 0.42], [0.3, 0.8, 0.45], [0, 1, 0.62]];
    L.forEach(([dx, hh, ww], k) => blob(ctx, [tongue(x + dx * 110 * sc * w, 230 * sc * hh * w, 70 * sc * ww * w, k)], '#e85a26', st, 10 + k));
    blob(ctx, [tongue(x, 170 * sc * w, 52 * sc * w, 4)], '#f7a22c', { ...st, ow: 0 }, 20);
    blob(ctx, [tongue(x, 105 * sc * w, 32 * sc * w, 5)], '#ffe57a', { ...st, ow: 0 }, 21);
    for (let k = 0; k < 6; k++) { // embers
      const cyc = 1.3 + rnd(k, st.seed) * 0.8, ph = ((tl + k * 0.41) / cyc) % 1;
      const ex = x + (rnd(k + 7 + Math.floor((tl + k * 0.41) / cyc), st.seed) - 0.5) * 160 * sc * w, ey = y - 120 * sc - ph * 320 * sc;
      ctx.globalAlpha = 1 - ph;
      ctx.fillStyle = '#ffd36a';
      ctx.fillRect(ex, ey, 5 * sc, 5 * sc);
    }
    ctx.globalAlpha = 1;
  },
  speedlines(ctx, f, tl, dur, x, y, sc, st, env) {
    const n = f.n ?? 40, color = f.color ?? '#ffffff', tick = Math.floor(tl * 12), dir = f.dir ?? 'radial';
    ctx.save();
    ctx.setTransform(env.base[0], env.base[1], env.base[2], env.base[3], env.base[4], env.base[5]);
    for (let k = 0; k < n; k++) {
      const r = rnd(k * 13 + tick, st.seed);
      if (dir === 'radial') {
        const a = (k / n) * Math.PI * 2 + (r - 0.5) * 0.12, R1 = Math.hypot(env.W, env.H) * 0.75, R0 = (0.42 + 0.25 * r) * Math.min(env.W, env.H);
        const pts = [x + Math.cos(a) * R1, y + Math.sin(a) * R1, x + Math.cos(a) * R0, y + Math.sin(a) * R0];
        inkLine(ctx, [{ pts, closed: false }], { w: (6 + 10 * rnd(k, st.seed)) * env.unit, color, taper: 4, boilAmp: 0, seed: st.seed + k, tick });
      } else {
        const yy = rnd(k * 7 + tick, st.seed + 3) * env.H, len = (0.2 + 0.4 * r) * env.W, x0 = rnd(k * 5 + tick, st.seed + 9) * env.W;
        const s = dir === 'left' ? -1 : 1;
        inkLine(ctx, [{ pts: [x0, yy, x0 + s * len, yy], closed: false }], { w: (3 + 6 * r) * env.unit, color, taper: 4, boilAmp: 0, seed: st.seed + k, tick });
      }
    }
    ctx.restore();
  },
  impact(ctx, f, tl, dur, x, y, sc, st) {
    const u = tl / dur, R0 = sc * 120 * (0.6 + 0.6 * u);
    if (u < 0.6) blob(ctx, [star(x, y, R0, R0 * 0.5, 8, 0.3, 0.5, st.seed)], '#ffffff', st, 1);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2 + 0.2, r0 = R0 * 1.1, r1 = R0 * (1.5 + 0.4 * rnd(k, st.seed));
      inkLine(ctx, [{ pts: [x + Math.cos(a) * r0, y + Math.sin(a) * r0, x + Math.cos(a) * r1, y + Math.sin(a) * r1], closed: false }],
        { w: 9 * sc * (1 - u), color: INK, boilAmp: st.boilAmp, seed: st.seed + k, tick: st.tick });
    }
  },
};
