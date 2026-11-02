// Toon rigs: compile the rig JSON (format: toon.js header), pose it (bones FK, two-segment limbs by IK) and draw it
// in the hand-inked style (brush.js). Pure data in, canvas calls out; no per-character code.
import { bbox, inkFill, inkLine, inkRings, shadeOf, strSeed } from './brush.js';
import { ellipsePoly, parsePath } from './path.js';

const RAD = Math.PI / 180;

// ---------- 2D affine matrices [a, b, c, d, e, f] (canvas order) ----------
export const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
export const T = (x, y) => [1, 0, 0, 1, x, y];
export const R = (deg) => { const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD); return [c, s, -s, c, 0, 0]; };
export const S = (x, y = x) => [x, 0, 0, y, 0, 0];
export const ID = [1, 0, 0, 1, 0, 0];
export const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
/** Uniform scale of a matrix (px per unit). */
export const scaleOf = (m) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

function xformPolys(m, polys, dx = 0, dy = 0) {
  return polys.map(({ pts, closed }) => {
    const out = new Array(pts.length);
    for (let k = 0; k < pts.length; k += 2) {
      const x = pts[k] + dx, y = pts[k + 1] + dy;
      out[k] = m[0] * x + m[2] * y + m[4];
      out[k + 1] = m[1] * x + m[3] * y + m[5];
    }
    return { pts: out, closed };
  });
}

// ---------- compile ----------
const num = (v, d) => (typeof v === 'number' ? v : d);

function geometry(p, where) {
  const polys = [];
  if (p.d !== undefined) {
    if (typeof p.d !== 'string') throw new Error(`${where}: "d" must be an SVG path string`);
    polys.push(...parsePath(p.d));
  }
  if (p.circle) { const [cx, cy, r] = p.circle; polys.push(ellipsePoly(cx, cy, r, r)); }
  if (p.ellipse) { const [cx, cy, rx, ry, rot = 0] = p.ellipse; polys.push(ellipsePoly(cx, cy, rx, ry, rot)); }
  if (p.poly) polys.push({ pts: p.poly.flat(), closed: true });
  return polys;
}

function compilePart(p, where, rig, inherit = {}) {
  if (!p || typeof p !== 'object') throw new Error(`${where}: a part must be an object`);
  const bone = p.bone ?? inherit.bone;
  if (!rig.boneIndex.has(bone)) throw new Error(`${where}: unknown bone "${bone}"`);
  const polys = geometry(p, where);
  const line = Boolean(p.line);
  if (!polys.length) throw new Error(`${where}: a part needs "d", "circle", "ellipse" or "poly"`);
  const fill = line ? null : (p.fill ?? null);
  const shadeOn = p.shade ?? rig.shade;
  const shade = !fill || !shadeOn ? null : typeof shadeOn === 'string' ? shadeOn : shadeOf(fill);
  const box = bbox(polys);
  const shadeOff = shade ? num(p.shadeOff, Math.min(12, Math.max(2, 0.08 * Math.min(box.w, box.h)))) : 0;
  return {
    id: p.id ?? null, bone, z: (inherit.z ?? 0) + (inherit.z !== undefined ? num(p.z, 0) * 0.01 : num(p.z, 0)),
    fill, shade, shadeOff: p.shadeD ? num(p.shadeOff, 0) : shadeOff,
    shadePolys: p.shadeD ? parsePath(p.shadeD) : null,
    ow: line ? 0 : num(p.ow, fill ? rig.ow : 0) * (p.outline === false ? 0 : 1),
    line, w: num(p.w, rig.ow * 0.8), color: p.color ?? rig.ink, taper: num(p.taper, 1),
    clip: p.clip ?? null, group: p.group ? `${rig.name}/${p.group}` : null, opt: p.opt ?? null,
    turn: num(p.turn, inherit.turn ?? 0), look: p.look ?? null, alpha: num(p.alpha, 1),
    seed: strSeed(`${rig.name}/${where}`), polys,
  };
}

/** Compile a rig JSON object (src = its media path, for messages). Throws on the first bad field. */
export function compileRig(json, src) {
  const where = `rig ${src}`;
  if (!json || typeof json !== 'object') throw new Error(`${where}: not a JSON object`);
  const rig = {
    src, name: json.name ?? src, ink: json.ink ?? '#2b1d18', ow: num(json.ow, 5), shade: json.shade ?? false,
    bones: [], boneIndex: new Map(), limbs: [], parts: [], swaps: {}, expressions: json.expressions ?? {},
    show: new Set(json.show ?? []), controls: { hips: 'hips', chest: 'chest', head: 'head', brows: 'brows', ...json.controls },
    grip: json.grip ?? [0, 0], shadow: json.shadow ?? null, ground: num(json.ground, 0),
    talk: { nod: 2.2, brow: 6, ...json.talk }, idle: { breath: 1.2, sway: 0.5, ...json.idle },
  };
  // bones: parents before children (any order in the file)
  const list = json.bones ?? [{ id: 'root' }];
  const byId = new Map();
  for (const b of list) {
    if (!b?.id) throw new Error(`${where}: every bone needs an id`);
    if (byId.has(b.id)) throw new Error(`${where}: duplicate bone "${b.id}"`);
    byId.set(b.id, b);
  }
  const visit = (b, chain = []) => {
    if (rig.boneIndex.has(b.id)) return;
    if (chain.includes(b.id)) throw new Error(`${where}: bone cycle ${[...chain, b.id].join(' -> ')}`);
    if (b.parent !== undefined && b.parent !== null) {
      const p = byId.get(b.parent);
      if (!p) throw new Error(`${where}: bone "${b.id}" has unknown parent "${b.parent}"`);
      visit(p, [...chain, b.id]);
    }
    rig.boneIndex.set(b.id, rig.bones.length);
    rig.bones.push({ id: b.id, parent: b.parent ?? null, x: num(b.x, 0), y: num(b.y, 0), rot: num(b.rot, 0), spring: b.spring ?? null });
  };
  for (const b of list) visit(b);

  for (const [i, l] of (json.limbs ?? []).entries()) {
    const lw = `${where} limbs[${i}]`;
    if (!l.id) throw new Error(`${lw}: id required`);
    if (!(rig.boneIndex.get(l.parent) >= 0)) throw new Error(`${lw}: unknown parent bone "${l.parent}" (limbs hang from real bones)`);
    if (!Array.isArray(l.len) || l.len.length !== 2) throw new Error(`${lw}: len must be [upper, lower]`);
    const group = l.group ?? 'arms';
    const limb = {
      id: l.id, group, side: l.side ?? l.id, parent: l.parent, x: num(l.x, 0), y: num(l.y, 0), len: l.len,
      width: l.width ?? [30, 26, 22], round: num(l.round, 0.8), fill: l.fill ?? '#cccccc', z: num(l.z, 0),
      zFar: l.zFar ?? null, turn: num(l.turn, 0), ow: num(l.ow, rig.ow), opt: l.opt ?? null,
      shade: (l.shade ?? rig.shade) ? (typeof (l.shade ?? rig.shade) === 'string' ? (l.shade ?? rig.shade) : shadeOf(l.fill ?? '#cccccc')) : null,
      shadeOff: num(l.shadeOff, 0.12 * Math.min(...(l.width ?? [30, 26, 22]))),
      end: l.end ?? null, mid: l.mid ?? null, foot: l.foot ?? null, endRot: l.endRot ?? (group === 'legs' ? 'world' : 'follow'),
      pref: l.pref ?? null, phase: l.phase ?? null, hand: l.hand ?? null, seed: strSeed(`${rig.name}/limb/${l.id}`),
    };
    for (const b of [limb.end, limb.mid, limb.foot]) {
      if (!b) continue;
      if (rig.boneIndex.has(b)) throw new Error(`${lw}: end/mid/foot bone "${b}" clashes with a bone id`);
      rig.boneIndex.set(b, -1); // solved per pose, after the limbs
    }
    rig.limbs.push(limb);
  }
  for (const [i, p] of (json.parts ?? []).entries()) rig.parts.push(compilePart(p, `${where} parts[${i}]${p?.id ? ` (${p.id})` : ''}`, rig));
  for (const [g, def] of Object.entries(json.swaps ?? {})) {
    if (!def?.shapes || typeof def.shapes !== 'object') throw new Error(`${where}: swaps.${g} needs "shapes": {name: [parts]}`);
    const inherit = { bone: def.bone, z: num(def.z, 0), turn: def.turn };
    const shapes = {};
    for (const [name, parts] of Object.entries(def.shapes)) {
      if (!Array.isArray(parts)) throw new Error(`${where}: swaps.${g}.shapes.${name} must be a list of parts`);
      shapes[name] = parts.map((p, i) => compilePart(p, `${where} swaps.${g}.${name}[${i}]`, rig, inherit));
    }
    const dflt = def.default ?? Object.keys(shapes)[0];
    if (!shapes[dflt]) throw new Error(`${where}: swaps.${g}.default "${dflt}" is not a shape`);
    rig.swaps[g] = { shapes, default: dflt };
  }
  for (const [name, ex] of Object.entries(rig.expressions)) {
    for (const [k, v] of Object.entries(ex)) {
      if (k === 'bones' || k === 'mouthSet' || k === 'look') continue;
      if (!rig.swaps[k]) throw new Error(`${where}: expressions.${name}.${k}: no swap group "${k}"`);
      if (!rig.swaps[k].shapes[v]) throw new Error(`${where}: expressions.${name}.${k}: no shape "${v}" in swaps.${k}`);
    }
  }
  // palm of each limb end (where a held prop's grip sits, end-bone frame): explicit "palm", else the centre of the
  // hand's "hold" shape (or its default shape), else half a wrist width along the forearm
  for (const l of rig.limbs) {
    const p = json.limbs.find((x) => x.id === l.id).palm;
    if (p !== undefined) {
      if (!Array.isArray(p) || p.length !== 2) throw new Error(`${where}: limbs ${l.id}: palm must be [x, y]`);
      l.palm = p;
      continue;
    }
    const g = l.hand && rig.swaps[l.hand];
    const shape = g && (g.shapes.hold ?? g.shapes[g.default]);
    const polys = (shape ?? []).filter((q) => q.bone === l.end && !q.line).flatMap((q) => q.polys);
    if (polys.length) { const b = bbox(polys); l.palm = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]; } else l.palm = [0, 0.55 * l.width[2]];
  }
  // rest geometry for default presets
  const rest = solveBones(rig, {});
  rig.poses = { arms: {}, legs: {}, ...defaultPoses(rig, rest) };
  for (const kind of ['arms', 'legs']) {
    for (const [name, p] of Object.entries(json.poses?.[kind] ?? {})) rig.poses[kind][name] = { ...rig.poses[kind][name], ...p };
  }
  const legs = rig.limbs.filter((l) => l.group === 'legs');
  const legLen = legs.length ? legs[0].len[0] + legs[0].len[1] : 400;
  const arms = rig.limbs.filter((l) => l.group === 'arms');
  const armLen = arms.length ? arms[0].len[0] + arms[0].len[1] : 250;
  rig.walk = { stride: 1.25 * legLen, lift: 0.12 * legLen, bob: 0.03 * legLen, swing: 0.16 * armLen, ...json.walk };
  rig.legLen = legLen;
  // rest-pose bounds (rig units): default contact shadow of props
  rig.restBox = bbox(rigItems(rig, solvePose(rig, {}), {}, ID).flatMap((it) => it.polys));
  return rig;
}

/** Default arm / leg presets from the rest geometry (targets in rig space; a rig's "poses" override per name). */
function defaultPoses(rig, rest) {
  const arms = {}, legs = {};
  for (const l of rig.limbs) {
    const [sx, sy] = apply(rest.bw[rig.boneIndex.get(l.parent)], l.x, l.y);
    const L = l.len[0] + l.len[1], o = Math.sign(sx) || (l.side === 'r' ? -1 : 1);
    const put = (tbl, name, v) => ((tbl[name] ??= {})[l.side] = v);
    if (l.group === 'arms') {
      put(arms, 'down', { at: [sx + o * 0.14 * L, sy + 0.94 * L], rot: 0, swing: 1 });
      put(arms, 'hips', { at: [sx + o * 0.16 * L, sy + 0.6 * L], rot: o * 35, pref: [o, -0.6], hand: 'fist' });
      put(arms, 'up', { at: [sx + o * 0.18 * L, sy - 0.96 * L], rot: 0, hand: 'open' });
      put(arms, 'wave', { at: [sx + o * 0.42 * L, sy - 0.72 * L], rot: 0, osc: [o * 0.1 * L, 0, 2.4], rotOsc: 22, hand: 'open' });
      put(arms, 'raise', { at: [sx + o * 0.36 * L, sy - 0.8 * L], rot: 0, hand: 'hold' });
      put(arms, 'point', { at: [sx + 0.9 * L, sy - 0.18 * L], rot: 0, hand: 'point' });
      put(arms, 'reach', { at: [sx + 0.8 * L, sy - 0.42 * L], rot: 0, hand: 'open' });
      put(arms, 'hold', { at: [sx - o * 0.12 * L, sy + 0.5 * L], rot: -o * 40, pref: [o, 0.8], hand: 'hold' });
      put(arms, 'present', { at: [sx + o * 0.62 * L, sy + 0.32 * L], rot: o * 50, hand: 'open' });
      put(arms, 'shrug', { at: [sx + o * 0.52 * L, sy + 0.4 * L], rot: o * 80, pref: [o, 1], hand: 'open' });
      put(arms, 'think', { at: [sx - o * 0.42 * L, sy - 0.12 * L], rot: -o * 150, pref: [o, 1], hand: 'fist' });
      put(arms, 'facepalm', { at: [sx - o * 0.5 * L, sy - 0.42 * L], rot: -o * 165, pref: [o, 1], hand: 'open' });
    } else {
      const g = -rig.ground; // ankle height: leg ends sit this far above the floor
      put(legs, 'stand', { at: [sx + o * 0.04 * L, g], rot: 0 });
      put(legs, 'wide', { at: [sx + o * 0.3 * L, g], rot: 0 });
      put(legs, 'together', { at: [sx * 0.35, g], rot: 0 });
      put(legs, 'kick', { at: [sx + 0.62 * L, -0.42 * L], rot: -20 });
      put(legs, 'tiptoe', { at: [sx + o * 0.02 * L, g - 0.06 * L], rot: 0 });
    }
  }
  return { arms, legs };
}

// ---------- pose ----------
/**
 * Bone matrices (rig space) for a pose state st:
 *   rot {bone: deg}, off {bone: [dx, dy]}, scl {bone: [sx, sy]}, spring {bone: deg}, turn
 */
export function solveBones(rig, st) {
  const bw = new Array(rig.bones.length);
  rig.bones.forEach((b, i) => {
    const off = st.off?.[b.id], sc = st.scl?.[b.id];
    let m = T(b.x + (off?.[0] ?? 0), b.y + (off?.[1] ?? 0));
    m = mul(m, R(b.rot + (st.rot?.[b.id] ?? 0) + (st.spring?.[b.id] ?? 0)));
    if (sc) m = mul(m, S(sc[0], sc[1]));
    bw[i] = b.parent === null ? m : mul(bw[rig.boneIndex.get(b.parent)], m);
  });
  return { bw };
}

/** Two-bone IK: elbow on the side of `pref` (rig-space direction). Returns [S, E, W]. */
function ik(sx, sy, tx, ty, a, b, pref) {
  let dx = tx - sx, dy = ty - sy;
  let d = Math.hypot(dx, dy) || 1e-6;
  const ux = dx / d, uy = dy / d;
  d = Math.min(Math.max(d, Math.abs(a - b) + 1e-3), a + b - 1e-3);
  const along = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - along * along));
  let px = -uy, py = ux; // a perpendicular
  if (px * pref[0] + py * pref[1] < 0) { px = -px; py = -py; }
  const ex = sx + ux * along + px * h, ey = sy + uy * along + py * h;
  const wx = sx + ux * d, wy = sy + uy * d;
  return [[sx, sy], [ex, ey], [wx, wy]];
}

const segAngle = (p, q) => Math.atan2(-(q[0] - p[0]), q[1] - p[1]) / RAD; // rotation taking local +y onto p -> q

/**
 * Full solve: bones + limbs. st.limbs = {limbId: {at: [x, y], rot, pref}} (rig space targets; default: straight
 * down from the root). Returns { bw (by index), byId(id) -> matrix, limbs: [{def, P: [S, E, W]}] }.
 */
export function solvePose(rig, st) {
  const { bw } = solveBones(rig, st);
  const extra = new Map();
  const limbs = rig.limbs.map((l) => {
    const P0 = bw[rig.boneIndex.get(l.parent)];
    const [sx, sy] = apply(P0, l.x + (st.turn ?? 0) * l.turn, l.y);
    const c = st.limbs?.[l.id] ?? {};
    const L = l.len[0] + l.len[1];
    const o = Math.sign(sx) || (l.side === 'r' ? -1 : 1);
    const pref = c.pref ?? l.pref ?? (l.group === 'legs' ? [1, -0.15] : [o, 0.7]);
    const at = c.at ?? [sx, sy + L];
    const P = ik(sx, sy, at[0], at[1], l.len[0], l.len[1], pref);
    if (l.mid) extra.set(l.mid, mul(T(...P[1]), R(segAngle(P[0], P[1]))));
    const fore = segAngle(P[1], P[2]);
    if (l.end) extra.set(l.end, mul(T(...P[2]), R((l.endRot === 'world' ? 0 : fore) + (c.rot ?? 0))));
    if (l.foot) extra.set(l.foot, mul(T(...P[2]), R(c.footRot ?? 0)));
    return { def: l, P, far: (st.turn ?? 0) * o > 0.3 };
  });
  return { bw, limbs, byId: (id) => { const i = rig.boneIndex.get(id); return i >= 0 ? bw[i] : extra.get(id); } };
}

/** Closed tube outline around S -> E -> W with widths w0, w1, w2 (rounded elbow, round caps), rig space. */
function tube(P, width, round) {
  const [s, e, w] = P;
  const r = Math.max(0.05, Math.min(1, round)) * 0.5;
  const a = [e[0] + (s[0] - e[0]) * r, e[1] + (s[1] - e[1]) * r], b = [e[0] + (w[0] - e[0]) * r, e[1] + (w[1] - e[1]) * r];
  const cl = [];
  const N1 = 6, N2 = 10, N3 = 6;
  for (let k = 0; k < N1; k++) cl.push([s[0] + (a[0] - s[0]) * (k / N1), s[1] + (a[1] - s[1]) * (k / N1), 0]);
  for (let k = 0; k <= N2; k++) {
    const t = k / N2, u = 1 - t;
    cl.push([u * u * a[0] + 2 * u * t * e[0] + t * t * b[0], u * u * a[1] + 2 * u * t * e[1] + t * t * b[1], 1]);
  }
  for (let k = 1; k <= N3; k++) cl.push([b[0] + (w[0] - b[0]) * (k / N3), b[1] + (w[1] - b[1]) * (k / N3), 2]);
  // widths by arc length: w0 at S, w1 at the elbow, w2 at W
  const len = [0];
  for (let k = 1; k < cl.length; k++) len.push(len[k - 1] + Math.hypot(cl[k][0] - cl[k - 1][0], cl[k][1] - cl[k - 1][1]));
  const L1 = Math.hypot(e[0] - s[0], e[1] - s[1]), L = len[len.length - 1] || 1;
  const wAt = (l) => {
    const u = l < L1 ? l / (L1 || 1) : 1 + (l - L1) / ((L - L1) || 1);
    return u <= 1 ? width[0] + (width[1] - width[0]) * u : width[1] + (width[2] - width[1]) * (u - 1);
  };
  const left = [], right = [];
  for (let k = 0; k < cl.length; k++) {
    const p = cl[Math.max(0, k - 1)], q = cl[Math.min(cl.length - 1, k + 1)];
    let dx = q[0] - p[0], dy = q[1] - p[1];
    const l = Math.hypot(dx, dy) || 1;
    dx /= l; dy /= l;
    const h = wAt(len[k]) / 2;
    left.push([cl[k][0] + dy * h, cl[k][1] - dx * h]);
    right.push([cl[k][0] - dy * h, cl[k][1] + dx * h]);
  }
  const n = cl.length - 1;
  const endCap = capAround(cl[n], cl[n - 1], left[n], right[n]);
  const startCap = capAround(cl[0], cl[1], right[0], left[0]);
  const pts = [...left, ...endCap, ...right.reverse(), ...startCap];
  return { pts: pts.flat(), closed: true };
}

/** Semicircle from `from` to `to` around centre c, bulging away from `inner` (the neighbouring centreline point). */
function capAround(c, inner, from, to) {
  const r = Math.hypot(from[0] - c[0], from[1] - c[1]);
  let tx = c[0] - inner[0], ty = c[1] - inner[1];
  const tl = Math.hypot(tx, ty) || 1;
  tx /= tl; ty /= tl;
  const nx = (from[0] - c[0]) / (r || 1), ny = (from[1] - c[1]) / (r || 1);
  const out = [];
  const N = 8;
  for (let k = 1; k < N; k++) {
    const t = (k / N) * Math.PI;
    out.push([c[0] + r * (Math.cos(t) * nx + Math.sin(t) * tx), c[1] + r * (Math.cos(t) * ny + Math.sin(t) * ty)]);
  }
  return out;
}

// ---------- draw ----------
/**
 * Draw list of a posed rig (sorted by z, then file order). M = rig space -> frame px.
 * st: { swaps {group: shape}, show Set, turn, look [x, y] }. Items carry frame-px polylines.
 */
export function rigItems(rig, pose, st, M) {
  const items = [];
  const sc = scaleOf(M);
  const lw = sc ** 0.8;
  const show = st.show ?? rig.show;
  let order = 0;
  const add = (part, B) => {
    if (part.opt && !show.has(part.opt)) return;
    const m = mul(M, B);
    let dx = (st.turn ?? 0) * part.turn, dy = 0;
    if (part.look && st.look) { dx += st.look[0] * part.look[0]; dy += st.look[1] * (part.look[1] ?? part.look[0]); }
    items.push({ part, z: part.z, order: order++, polys: xformPolys(m, part.polys, dx, dy),
      shadePolys: part.shadePolys ? xformPolys(m, part.shadePolys, dx, dy) : null, lw, sc });
  };
  for (const p of rig.parts) add(p, pose.byId(p.bone));
  for (const [g, def] of Object.entries(rig.swaps)) {
    const name = st.swaps?.[g] ?? def.default;
    const shape = def.shapes[name] ?? def.shapes[def.default];
    for (const p of shape) add(p, pose.byId(p.bone));
  }
  for (const L of pose.limbs) {
    const l = L.def;
    if (l.opt && !show.has(l.opt)) continue;
    const poly = tube(L.P, l.width, l.round);
    const part = { id: l.id, z: L.far && l.zFar !== null ? l.zFar : l.z, fill: l.fill, shade: l.shade, shadeOff: l.shadeOff, ow: l.ow, seed: l.seed, polys: [poly], alpha: 1 };
    items.push({ part, z: part.z, order: order++, polys: xformPolys(M, part.polys), shadePolys: null, lw, sc });
  }
  items.sort((a, b) => a.z - b.z || a.order - b.order);
  return items;
}

/** Draw a sorted item list (rigItems) with the shared ink look. */
export function drawItems(ctx, items, env) {
  const paths = new Map();
  const styleOf = (it) => {
    const p = it.part;
    const ang = (p.seed % 6283) / 1000;
    return {
      fill: p.fill, shade: p.shade, ow: p.ow * it.lw, shadeOff: p.shadeOff * it.sc, shadePolys: it.shadePolys,
      boilAmp: env.boilAmp, seed: p.seed + (env.seed ?? 0), tick: env.tick, light: env.light,
      misreg: [Math.cos(ang) * env.misreg, Math.sin(ang) * env.misreg],
    };
  };
  const clipTo = (it) => {
    const id = it.part.clip;
    if (!id) return false;
    let path = paths.get(id);
    if (!path) {
      const target = items.find((x) => x.part.id === id);
      if (!target) return null;
      path = inkFill(ctx, target.polys, { ...styleOf(target), fill: null });
    }
    ctx.save();
    ctx.clip(path);
    return true;
  };
  const done = new Set();
  for (let k = 0; k < items.length; k++) {
    const it = items[k];
    if (done.has(it)) continue;
    const p = it.part;
    const alpha = (p.alpha ?? 1) * (it.alpha ?? 1) * (env.alpha ?? 1); // it.alpha: a held prop's own alpha
    if (alpha <= 0) continue;
    ctx.globalAlpha = alpha;
    if (p.group) { // union: every member's ring first, then every fill (no inner outlines)
      const members = items.filter((x) => x.part.group === p.group);
      for (const m of members) if (m.part.ow) inkRings(ctx, m.polys, styleOf(m));
      for (const m of members) {
        const path = inkFill(ctx, m.polys, styleOf(m));
        if (m.part.id) paths.set(m.part.id, path);
        done.add(m);
      }
      continue;
    }
    const clipped = clipTo(it);
    if (clipped === null) continue; // clip target not drawn (e.g. swapped out)
    if (p.line) {
      inkLine(ctx, it.polys, { w: p.w * it.lw, color: p.color, boilAmp: env.boilAmp, seed: p.seed + (env.seed ?? 0), tick: env.tick, taper: p.taper });
    } else {
      if (p.ow) inkRings(ctx, it.polys, styleOf(it));
      const path = inkFill(ctx, it.polys, styleOf(it));
      if (p.id) paths.set(p.id, path);
    }
    if (clipped) ctx.restore();
  }
  ctx.globalAlpha = 1;
}
