// "myth": the episode-04 opening drawn in the Mürekkep hand (ink.js): Sisyphus pushes his rock up a hill in the dark,
// the rock rolls back, he walks down and pushes again; the camera closes in on his hands; an overhead view of two hands
// pressing on a round rock then turns into real footage (render/assets/myth/hands.json: hand contours traced from the
// clip frame + the round table under the laptop, which the rock becomes).
// One scene clock runs across shots and cuts: every part carries the same spec, and scene time = clock + part time.
// Two entry points (compose.js):
//   shot type "myth"           -> dark ground + the scene (shot spec { type: "myth", myth: {...} })
//   part prop "myth" on a clip -> the scene drawn over the clip; the ground fades out (`reveal`) so the footage shows
// Spec ("myth": {...}), all times in scene seconds:
//   clock      scene time at the part start (default 0)
//   draw       [t0, t1]   hill, rock and figure are written on
//   push       [[t, s]…]  rock position along the hill (px of path length) over time, eased between keys; the figure
//                         walks behind the rock while pushing
//   roll       [t0, t1, s] the rock rolls back to s (gravity ease), the figure stands up and watches
//   walk       [t0, t1]   the figure walks down to the rock (facing left), then leans in again
//   zoom       [t0, t1, z] the camera closes in on the hands on the rock (z = final scale)
//   top        t          cut to the overhead view of the hands on the rock
//   topDraw    [t0, t1]   overhead marks written on
//   morph      [t0, t1]   the rock's outline settles onto the table circle, its facets fade
//   hands      false      overhead view without the traced hands (only the rock on the table)
//   reveal     [t0, t1]   (clip overlay only) the dark ground fades away: the footage shows under the ink
//   fade       [t0, t1]   all ink fades out (the table rim last, 0.6 s later)
//   table      {cx, cy, r} overhead rock / table circle (default: hands.json, the opening frame)
// hands.json is a static import (not node:fs) so the browser editor's bundle carries it too.
import HANDS from '../../assets/myth/hands.json' with { type: 'json' };
import { clamp, ease, lerp, seg } from '../lib/util.js';
import { INK, inkLayer, n1, rockPts, smoothPath, stroke } from './ink.js';
import { H, W } from './look.js';

const GROUND = '#0d0c0b';

// hill: a slope from bottom left to the summit at the right
const HILL = [[-60, 968], [420, 800], [980, 600], [1500, 418], [1760, 342], [1990, 310]];
const R = 150; // rock radius (wide shot)
const S = 1.55; // figure scale (body lengths below are at S = 1)

/** Polyline lookup along the hill: point and unit tangent at path length s. */
const hillPath = (() => {
  const P = [];
  for (let i = 0; i < HILL.length - 1; i++) {
    const [a, b] = [HILL[i], HILL[i + 1]];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8);
    for (let k = 0; k < n; k++) P.push([lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)]);
  }
  P.push(HILL[HILL.length - 1]);
  const L = [0];
  for (let i = 1; i < P.length; i++) L.push(L[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  return { P, L, total: L[L.length - 1] };
})();
function hillAt(s) {
  const { P, L } = hillPath;
  s = clamp(s, 0, hillPath.total - 1);
  let i = 1;
  while (L[i] < s) i++;
  const u = (s - L[i - 1]) / (L[i] - L[i - 1]);
  const a = P[i - 1], b = P[i];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return { x: lerp(a[0], b[0], u), y: lerp(a[1], b[1], u), tx: (b[0] - a[0]) / len, ty: (b[1] - a[1]) / len };
}

/** Value of eased keyframes [[t, v]…] at t. */
function keys(K, t) {
  if (t <= K[0][0]) return K[0][1];
  for (let i = 1; i < K.length; i++) {
    if (t <= K[i][0]) return lerp(K[i - 1][1], K[i][1], ease.inOut(seg(t, K[i - 1][0], K[i][0])));
  }
  return K[K.length - 1][1];
}

/** Two-bone IK: the middle joint for root a, end b, lengths l1 l2, bending to side `bend` (+1 / -1). */
function ik(a, b, l1, l2, bend) {
  let dx = b[0] - a[0], dy = b[1] - a[1];
  let d = Math.hypot(dx, dy);
  const max = (l1 + l2) * 0.999;
  if (d > max) { dx *= max / d; dy *= max / d; d = max; b = [a[0] + dx, a[1] + dy]; }
  const x = (d * d + l1 * l1 - l2 * l2) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const ux = dx / d, uy = dy / d;
  return [[a[0] + ux * x - uy * h * bend, a[1] + uy * x + ux * h * bend], b];
}

// ---------------------------------------------------------------------------------------------- the wide scene

/** Rock state at scene time T: path position s, spin angle, ink progress. */
function rockState(m, T) {
  let s = keys(m.push, T);
  if (m.roll && T >= m.roll[0]) {
    const [r0, r1, sEnd] = m.roll;
    const sTop = keys(m.push, r0);
    const u = seg(T, r0, r1);
    s = lerp(sTop, sEnd, u * u * (3 - 2 * u) * 0.35 + u * u * 0.65); // slips, then gathers speed
    if (m.push.some(([t]) => t > r1) && T > r1) s = keys(m.push, T);
  }
  return { s, spin: s / R };
}

/**
 * Figure pose at scene time T: hip and feet on the hill, torso lean, facing (+1 right / -1 left), arm mode
 * (1 = pushing the rock, 0 = hanging), gait phase.
 */
function figureState(m, T, rock) {
  const pushing = { lean: 0.95, face: 1, arms: 1 };
  const behind = R + 118 * S; // hip distance behind the rock centre along the hill
  let sHip = rock.s - behind, lean = pushing.lean, face = 1, arms = 1;
  // after the roll: stand up where he was, watch it go, walk down, lean in again
  if (m.roll && T >= m.roll[0]) {
    const sTopHip = keys(m.push, m.roll[0]) - behind;
    const stand = ease.out(seg(T, m.roll[0], m.roll[0] + 0.6));
    lean = lerp(pushing.lean, 0.08, stand);
    arms = 1 - stand;
    sHip = sTopHip;
    if (m.walk && T >= m.walk[0]) {
      const [w0, w1] = m.walk;
      const sGoal = rockState(m, w1).s - behind;
      const u = seg(T, w0, w1);
      sHip = lerp(sTopHip, sGoal, u);
      face = u < 0.97 ? -1 : 1;
      lean = 0.12;
      if (T >= w1) { // leans into the rock again
        const back = ease.inOut(seg(T, w1, w1 + 0.7));
        face = 1; lean = lerp(0.12, pushing.lean, back); arms = back;
        sHip = lerp(sGoal, rock.s - behind, 1);
      }
    }
  }
  return { sHip, lean, face, arms };
}

/** Joint positions of the figure (frame px) from its state; gait phase follows the distance walked. */
function skeleton(st, rockC) {
  const hip0 = hillAt(st.sHip);
  const k = clamp(st.lean / 0.95); // 0 standing .. 1 pushing
  const hipH = lerp(118, 96, k) * S; // crouches into the push
  const hip = [hip0.x, hip0.y - hipH];
  const f = st.face;
  const dir = [Math.sin(st.lean) * f, -Math.cos(st.lean)]; // torso direction
  const sh = [hip[0] + dir[0] * 96 * S, hip[1] + dir[1] * 96 * S];
  const head = [sh[0] + dir[0] * 34 * S - dir[1] * 4 * S * f, sh[1] + dir[1] * 34 * S + 6 * S * k];
  // gait: phase from distance, feet behind the hip while pushing
  const phase = st.sHip / (38 * S);
  const stride = lerp(30, 58, k) * S;
  const back = lerp(0, -46, k) * S * f;
  const foot = (j) => {
    const p = Math.sin(phase + j * Math.PI);
    const g = hillAt(st.sHip + back * hip0.tx + p * stride * f);
    const lift = Math.max(0, Math.cos(phase + j * Math.PI)) * 12 * S;
    return [g.x, g.y - lift];
  };
  const legs = [0, 1].map((j) => { const ft = foot(j); const [knee, end] = ik(hip, ft, 74 * S, 72 * S, -f); return [hip, knee, end]; });
  // arms: on the rock (contact on the circle, facing the shoulder) or hanging with a little swing
  const toS = [sh[0] - rockC[0], sh[1] - rockC[1]], dS = Math.hypot(...toS);
  const contact = (j) => [rockC[0] + (toS[0] / dS) * R * 0.97 + (j ? 8 : -6), rockC[1] + (toS[1] / dS) * R * 0.97 + (j ? 20 : -14)];
  const arms = [0, 1].map((j) => {
    const hang = [sh[0] + f * 10 * S + Math.sin(phase + j * Math.PI) * 14 * S * f, sh[1] + 98 * S];
    const target = [lerp(hang[0], contact(j)[0], st.arms), lerp(hang[1], contact(j)[1], st.arms)];
    const [elbow, hand] = ik(sh, target, 54 * S, 52 * S, f);
    return [sh, elbow, hand];
  });
  return { hip, sh, head, legs, arms, f, dir };
}

/** The figure as a dry-brush silhouette: broad tapered strokes that overlap into one body, far limbs dimmer. */
function drawFigure(g, sk, o) {
  const limb = (pts, w, k, a = 1, tip = 0.6) => stroke(g, pts, { w: w * S, seed: 30 + k, wob: 1.4, trem: 0.4, tin: 8, tout: 10, tip, progress: o.p, alpha: a, boil: o.boil });
  const footOf = (leg, k, a) => { const e = leg[2]; limb([[e[0] - 4 * sk.f, e[1]], [e[0] + 15 * S * sk.f, e[1] + 2]], 9, k, a, 0.8); };
  // far side first, dimmer
  limb(sk.legs[1], 22, 1, 0.5); footOf(sk.legs[1], 11, 0.5);
  limb(sk.arms[1], 17, 2, 0.5);
  // torso: back and chest as two overlapping strokes, broad at the shoulders
  const mid = [(sk.hip[0] + sk.sh[0]) / 2 - sk.dir[1] * 4 * S * sk.f, (sk.hip[1] + sk.sh[1]) / 2 + sk.dir[0] * 4 * S * sk.f];
  limb([sk.hip, mid, sk.sh], 40, 3, 1, 0.9);
  limb([[lerp(sk.hip[0], sk.sh[0], 0.35), lerp(sk.hip[1], sk.sh[1], 0.35)], sk.sh], 50, 6, 1, 0.95);
  limb(sk.legs[0], 26, 4); footOf(sk.legs[0], 12, 1);
  limb(sk.arms[0], 19, 5);
  if (o.p > 0.6) { // head and hands: filled brush dabs
    const a = clamp((o.p - 0.6) / 0.3);
    g.save(); g.globalAlpha *= a; g.fillStyle = INK.white;
    g.beginPath(); g.ellipse(sk.head[0], sk.head[1], 19 * S, 23 * S, 0.35 * sk.f, 0, Math.PI * 2); g.fill();
    g.globalAlpha *= 0.9;
    for (const arm of sk.arms) { g.beginPath(); g.ellipse(arm[2][0], arm[2][1], 9 * S, 7 * S, 0, 0, Math.PI * 2); g.fill(); }
    g.restore();
  }
}

/** Rock: dark ink-wash body (hides the hill behind it), contour, accent rim toward the summit light, facet lines. */
function drawRock(g, cx, cy, r, spin, o) {
  const base = rockPts(0, 0, r, r * 0.9, 11);
  const c = Math.cos(spin), s = Math.sin(spin);
  const pts = base.map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
  g.save();
  smoothPath(g, pts);
  g.globalAlpha *= clamp(o.p * 1.5);
  g.fillStyle = '#1c1714';
  g.fill();
  g.restore();
  stroke(g, pts, { closed: true, w: 8, seed: 12, wob: 3, progress: o.p, boil: o.boil });
  // rim on the side facing the light (upper right), independent of the spin
  const rim = [];
  for (let a = -2.0; a <= 0.15; a += 0.18) rim.push([cx + Math.cos(a) * r * 0.84, cy + Math.sin(a) * r * 0.76]);
  stroke(g, rim, { w: 10, color: INK.accent, seed: 13, wob: 2, tin: 30, tout: 40, tip: 0.05, progress: clamp((o.p - 0.5) * 2), boil: o.boil });
  // facets spin with the rock
  const F = [[[-0.3, -0.75], [-0.1, -0.35], [0.12, -0.2]], [[0.12, -0.2], [0.5, -0.12], [0.8, -0.3]], [[-0.1, -0.15], [-0.3, 0.2], [-0.45, 0.55]]];
  F.forEach((q, k) => stroke(g, q.map(([x, y]) => [cx + (x * c - y * s) * r, cy + (x * s + y * c) * r]),
    { w: 3.5, seed: 20 + k, wob: 1, tin: 4, tout: 20, tip: 0.1, alpha: 0.75, progress: clamp((o.p - 0.6) * 2.5), boil: o.boil }));
}

function drawHill(g, o) {
  stroke(g, HILL, { w: 7, seed: 3, wob: 2.5, tin: 10, tout: 30, tip: 0.6, progress: o.p, boil: o.boil });
  // short ground strokes under the slope, written on with it
  for (let k = 0; k < 26; k++) {
    const s = 60 + k * 82 + 20 * n1(k, 4);
    const q = hillAt(s);
    const d = 26 + 18 * (0.5 + 0.5 * n1(k * 1.3, 5));
    const y = q.y + 34 + 40 * (0.5 + 0.5 * n1(k * 2.1, 6));
    stroke(g, [[q.x - d, y + d * 0.37], [q.x + d, y - d * 0.37]], { w: 3, seed: 50 + k, wob: 0.8, tin: 4, tout: 12, tip: 0.1, alpha: 0.4, progress: clamp(o.p * 1.4 - k / 40), boil: o.boil });
  }
}

/** Camera: scale z about the focus point (frame px), the focus moving to the frame centre as z grows. */
function camera(g, z, fx, fy) {
  const u = (z - 1) / Math.max(1e-6, z - 1 + 0.6);
  g.translate(W / 2, H / 2);
  g.scale(z, z);
  g.translate(-lerp(W / 2, fx, u), -lerp(H / 2, fy, u));
}

// ---------------------------------------------------------------------------------------------- the overhead view

/** Rock seen from above: a lumpy circle that settles onto the table circle T as `k` goes 1 -> 0. */
function topRockPts(T, k) {
  const pts = [];
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const r = T.r * (1 + k * (0.05 * n1(i * 0.45, 71) + 0.025 * n1(i * 1.7, 72)));
    pts.push([T.cx + Math.cos(a) * r, T.cy + Math.sin(a) * r]);
  }
  return pts;
}

function drawTop(g, m, T, boil) {
  const p = m.topDraw ? seg(T, m.topDraw[0], m.topDraw[1]) : 1;
  const k = m.morph ? 1 - ease.inOut(seg(T, m.morph[0], m.morph[1])) : 1;
  const fadeA = m.fade ? 1 - seg(T, m.fade[0], m.fade[1]) : 1;
  const rimA = m.fade ? 1 - seg(T, m.fade[0] + 0.6, m.fade[1] + 0.6) : 1;
  const TABLE = m.table ?? HANDS.table;
  const pts = topRockPts(TABLE, k);
  if (rimA > 0) {
    g.save(); g.globalAlpha = rimA;
    stroke(g, pts, { closed: true, w: lerp(7, 5, 1 - k), seed: 81, wob: lerp(3, 1, 1 - k), progress: p, boil });
    // light on the lower-left edge
    const rim = [];
    for (let a = 1.75; a <= 3.0; a += 0.08) rim.push([TABLE.cx + Math.cos(a) * TABLE.r * 0.975, TABLE.cy + Math.sin(a) * TABLE.r * 0.975]);
    stroke(g, rim, { w: 11, color: INK.accent, seed: 82, wob: 2, tin: 50, tout: 60, tip: 0.05, progress: clamp(p * 1.6 - 0.4), boil });
    g.restore();
  }
  // facets and grain of the stone: they leave as it becomes the table
  if (k > 0.01 && fadeA > 0) {
    const F = [[[620, 470], [760, 380], [820, 520]], [[1180, 470], [1290, 380], [1420, 450]], [[860, 560], [980, 520], [1120, 570]], [[520, 300], [470, 180]], [[1460, 300], [1520, 160]]];
    F.forEach((q, i) => stroke(g, q, { w: 3.5, seed: 90 + i, wob: 1.5, tin: 4, tout: 20, tip: 0.1, alpha: 0.7 * k * fadeA, progress: clamp(p * 1.5 - 0.3 - i * 0.08), boil }));
  }
  // the hands: contours traced from the footage
  if (fadeA > 0 && m.hands !== false) {
    g.save(); g.globalAlpha = fadeA;
    HANDS.hands.forEach((h, i) => stroke(g, h, { w: 7, seed: 60 + i, wob: 1.6, trem: 0.4, tin: 10, tout: 20, tip: 0.5, progress: clamp(p * 1.3 - i * 0.15), boil }));
    g.restore();
  }
}

// ---------------------------------------------------------------------------------------------- entry points

function scene(ctx, m, T, groundA) {
  if (groundA > 0) {
    ctx.save(); ctx.globalAlpha = groundA; ctx.fillStyle = GROUND; ctx.fillRect(0, 0, W, H);
    // the dawn the rock's rim answers to: a low warm glow behind the summit
    const glow = ctx.createRadialGradient(1840, 300, 20, 1840, 300, 900);
    glow.addColorStop(0, 'rgba(255,120,70,0.16)'); glow.addColorStop(0.5, 'rgba(255,110,60,0.05)'); glow.addColorStop(1, 'rgba(255,110,60,0)');
    if (m.top == null || T < m.top) { ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H); }
    ctx.restore();
  }
  const boil = 1 + Math.floor(T * 8);
  inkLayer(ctx, [0, 0, W, H], T, (g) => {
    if (m.top != null && T >= m.top) { drawTop(g, m, T, boil); return; }
    const p = m.draw ? seg(T, m.draw[0], m.draw[1]) : 1;
    const rock = rockState(m, T);
    const rc = hillAt(rock.s), rockC = [rc.x + rc.ty * R, rc.y - rc.tx * R]; // on the slope, along its normal
    const fig = skeleton(figureState(m, T, rock), rockC);
    g.save();
    if (m.zoom) {
      const z = lerp(1, m.zoom[2], ease.inOut(seg(T, m.zoom[0], m.zoom[1])));
      const hand = fig.arms[0][2];
      camera(g, z, hand[0], hand[1]);
    }
    drawHill(g, { p: clamp(p * 1.6), boil });
    const rockFn = () => drawRock(g, rockC[0], rockC[1], R, rock.spin, { p: clamp(p * 1.6 - 0.35), boil });
    const figFn = () => drawFigure(g, fig, { p: clamp(p * 1.6 - 0.5), boil });
    // while it rolls back down it passes him on the near side
    const rolling = m.roll && T >= m.roll[0] && T < (m.walk?.[0] ?? m.roll[1]);
    if (rolling) { figFn(); rockFn(); } else { rockFn(); figFn(); }
    g.restore();
  });
}

/** Overlay over a clip part: scene time = clock + t; the ground fades with `reveal`. */
export function drawMyth(ctx, m, t) {
  const T = (m.clock ?? 0) + t;
  const groundA = m.reveal ? 1 - ease.inOut(seg(T, m.reveal[0], m.reveal[1])) : 1;
  scene(ctx, m, T, groundA);
}

export const MYTH_SHOT_TYPES = {
  myth(ctx, t, d, p) { scene(ctx, p.myth, (p.myth.clock ?? 0) + t, 1); },
};
