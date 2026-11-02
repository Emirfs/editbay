// Toon actors and props: keyframed pose -> rig state (presets, walk cycle, idle breathing, blinks, lip sync from the
// timeline's mouth cues, talk emphasis, spring follow-through), then the solved pose and its draw items.
import { H, W } from '../look.js';
import { blinkAt, changes, compileKeys, EASES, emphasisAt, sample, stepped, travel } from './anim.js';
import { strSeed } from './brush.js';
import { apply, mul, R, rigItems, S, scaleOf, solveBones, solvePose, T as translate } from './rig.js'; // T = time here

/** Rig units -> frame px at s = 1: rigs are authored in pixels of a 1080x1920 frame. */
export const unit = () => Math.min(W / 1080, H / 1920);

const POSE_FIELDS = ['x', 'y', 's', 'rot', 'face', 'turn', 'lean', 'tilt', 'look', 'squash', 'crouch', 'expr', 'walk', 'talk',
  'show', 'hide', 'bones', 'blink', 'z', 'alpha', 'arms', 'legs', 'on', 'hand', 'front'];

/**
 * Compiled form of an actor / prop spec (cached per spec object): tracks with arm / leg presets resolved to targets.
 * Top-level pose fields of the spec act as values before / without keys.
 */
const compiled = new WeakMap();
export function compileActor(spec, rig, where) {
  let c = compiled.get(spec);
  if (c && c.rig === rig) return c;
  const base = {};
  for (const f of [...POSE_FIELDS, ...Object.keys(rig.swaps)]) if (spec[f] !== undefined) base[f] = spec[f];
  const keys = [[-1e9, base], ...(spec.keys ?? [])];
  const tracks = compileKeys(keys, where, ['arms', 'legs', 'bones']);
  for (const tr of Object.values(tracks)) if (tr[0]?.[0] <= -1e8 && tr[1]) tr[1][2] = EASES.hold;
  for (const [f, tr] of Object.entries(tracks)) {
    const m = /^(arms|legs)\.(.+)$/.exec(f);
    if (!m) continue;
    const [, kind, side] = m;
    if (!rig.limbs.some((l) => l.group === kind && l.side === side)) throw new Error(`${where}: rig ${rig.src} has no ${kind} limb with side "${side}"`);
    for (const k of tr) {
      const v = k[1];
      if (typeof v === 'string') {
        const p = rig.poses[kind][v]?.[side];
        if (!p) throw new Error(`${where}: unknown ${kind} preset "${v}" (${Object.keys(rig.poses[kind]).join(', ')})`);
        k[1] = { ...p, name: v };
      } else if (Array.isArray(v) && v.length >= 2) k[1] = { at: [v[0], v[1]], rot: v[2] ?? 0 };
      else if (v && typeof v === 'object' && Array.isArray(v.at)) k[1] = { rot: 0, ...v };
      else throw new Error(`${where}: ${f} must be a preset name, [x, y(, rot)] or {at: [x, y], rot, pref, hand}`);
    }
  }
  for (const f of ['expr']) {
    for (const k of tracks[f] ?? []) if (!rig.expressions[k[1]]) throw new Error(`${where}: unknown expression "${k[1]}" (${Object.keys(rig.expressions).join(', ') || 'rig has none'})`);
  }
  for (const g of Object.keys(rig.swaps)) {
    for (const k of tracks[g] ?? []) if (!rig.swaps[g].shapes[k[1]]) throw new Error(`${where}: swaps.${g} has no shape "${k[1]}"`);
  }
  c = { rig, tracks, seed: strSeed(spec.id ?? spec.who ?? where), exprChanges: changes(tracks.expr) };
  compiled.set(spec, c);
  return c;
}

/** Interpolated limb control {at, rot, pref, hand, osc, swing} of an arms / legs track at t (null before its first key). */
function limbAt(track, t) {
  if (!track || t < track[0][0] - 1e-9) return null;
  if (t <= track[0][0]) return track[0][1];
  for (let k = 1; k < track.length; k++) {
    const [tb, b, fn] = track[k];
    if (t < tb) {
      const [ta, a] = track[k - 1];
      const u = fn(Math.min(1, Math.max(0, (t - ta) / (tb - ta || 1))));
      const lerp = (x, y) => x + (y - x) * u;
      const ao = a.osc ?? [0, 0, 0], bo = b.osc ?? [0, 0, 0];
      return {
        at: [lerp(a.at[0], b.at[0]), lerp(a.at[1], b.at[1])], rot: lerp(a.rot ?? 0, b.rot ?? 0),
        pref: u < 0.5 ? a.pref : b.pref, hand: u < 0.5 ? a.hand : b.hand, footRot: lerp(a.footRot ?? 0, b.footRot ?? 0),
        osc: [lerp(ao[0], bo[0]), lerp(ao[1], bo[1]), bo[2] || ao[2]], rotOsc: lerp(a.rotOsc ?? 0, b.rotOsc ?? 0),
        swing: lerp(a.swing ?? 0, b.swing ?? 0),
      };
    }
  }
  return track[track.length - 1][1];
}

/**
 * Pose state of a compiled actor at part time t (absolute T = T0 + t). opts.light skips swaps, blinks and talking
 * (the spring sampler only needs bone motion). talk = { mouth(T) -> shape, words } from the timeline.
 */
export function actorState(c, t, T, talk, opts = {}) {
  const { rig, tracks } = c;
  const v = (f, d) => sample(tracks[f], t) ?? d;
  const k = unit() * v('s', 1);
  const xTrack = tracks.x;
  const move = travel(xTrack, t, (x) => (x * W) / k);
  const faceSet = tracks.face ? stepped(tracks.face, t) : null;
  const face = faceSet ?? (move.dir || 1);
  const walkAmt = tracks.walk ? v('walk', 0) : Math.min(1, move.speed / (rig.walk.stride * 0.8));
  const st = { rot: {}, off: {}, scl: {}, limbs: {}, swaps: {}, turn: v('turn', walkAmt * 0.6), look: v('look', [0, 0]) };
  const ctl = rig.controls;
  const has = (b) => rig.boneIndex.get(b) >= 0;
  const addRot = (b, d) => { if (has(b)) st.rot[b] = (st.rot[b] ?? 0) + d; };
  const addOff = (b, dx, dy) => { if (has(b)) { const o = (st.off[b] ??= [0, 0]); o[0] += dx; o[1] += dy; } };

  // lean / tilt / crouch / idle
  const lean = v('lean', 0);
  addRot(ctl.hips, lean * 0.4);
  addRot(ctl.chest, lean * 0.6);
  addRot(ctl.head, v('tilt', 0));
  addOff(ctl.hips, 0, v('crouch', 0) * 0.28 * rig.legLen);
  const breath = Math.sin((T * 2 * Math.PI) / 3.4 + c.seed % 7);
  addOff(ctl.chest, 0, -rig.idle.breath * breath);
  addRot(ctl.hips, rig.idle.sway * Math.sin((T * 2 * Math.PI) / 5.3 + (c.seed % 11)));
  addRot(ctl.head, rig.idle.sway * 0.8 * Math.sin((T * 2 * Math.PI) / 4.1 + (c.seed % 5)));
  const exprName = stepped(tracks.expr, t) ?? (rig.expressions.neutral ? 'neutral' : null);
  const expr = exprName ? rig.expressions[exprName] : {};
  for (const [b, d] of Object.entries(expr.bones ?? {})) addRot(b, d);
  for (const [f, tr] of Object.entries(tracks)) if (f.startsWith('bones.')) addRot(f.slice(6), sample(tr, t) ?? 0);

  // walk cycle: phase from the distance travelled, feet planted in stance, hips bob, arms swing
  const W_ = rig.walk;
  const fwd = (move.dir || face) * face;
  const cyc = move.dist / W_.stride;
  let bob = 0;
  for (const l of rig.limbs) {
    const ctlL = limbAt(tracks[`${l.group}.${l.side}`], t) ??
      (rig.poses[l.group][l.group === 'arms' ? 'down' : 'stand']?.[l.side] ?? null);
    if (!ctlL) continue;
    let [x, y] = ctlL.at;
    let rot = ctlL.rot ?? 0;
    if (ctlL.osc && ctlL.osc[2]) {
      const w = Math.sin(T * 2 * Math.PI * ctlL.osc[2]);
      x += ctlL.osc[0] * w; y += ctlL.osc[1] * w; rot += (ctlL.rotOsc ?? 0) * w;
    }
    const phase = l.phase ?? (l.group === 'legs' ? (l.side === 'l' ? 0 : 0.5) : (l.side === 'l' ? 0.5 : 0));
    const ph = (((cyc + phase) % 1) + 1) % 1;
    if (walkAmt > 0.001) {
      if (l.group === 'legs') {
        let dx, dy = 0;
        if (ph < 0.5) dx = (0.25 - ph) * W_.stride; // stance: planted, slides back relative to the body
        else { // swing: lifted and carried forward
          const u = (ph - 0.5) / 0.5, e = u * u * (3 - 2 * u);
          dx = (-0.25 + 0.5 * e) * W_.stride;
          dy = -Math.sin(u * Math.PI) * W_.lift;
        }
        x += dx * fwd * walkAmt; y += dy * walkAmt;
        if (ph < 0.5) bob = Math.max(bob, Math.sin((ph / 0.5) * Math.PI));
      } else if (ctlL.swing) {
        x += Math.cos(ph * 2 * Math.PI) * W_.swing * fwd * walkAmt * ctlL.swing;
        rot += Math.cos(ph * 2 * Math.PI) * 10 * fwd * walkAmt * ctlL.swing;
      }
    }
    st.limbs[l.id] = { at: [x, y], rot, pref: ctlL.pref, footRot: ctlL.footRot };
    if (!opts.light && ctlL.hand && l.hand && rig.swaps[l.hand]?.shapes[ctlL.hand]) st.swaps[l.hand] = ctlL.hand;
  }
  if (walkAmt > 0.001) addOff(ctl.hips, 0, -(bob - 0.5) * W_.bob * walkAmt);

  const out = { st, k, face, x: v('x', 0.5) * W, y: v('y', 0.8) * H, rot: v('rot', 0), squash: v('squash', 0),
    z: v('z', null), alpha: v('alpha', 1), walkAmt };
  if (opts.light) return out;

  // talking emphasis (head nod, brow lift on stressed words)
  if (talk?.words) {
    const e = emphasisAt(T, talk.words);
    addRot(ctl.head, -e.nod * rig.talk.nod * face);
    addOff(ctl.head, 0, e.nod * 2);
    addOff(ctl.brows, 0, -e.brow * rig.talk.brow);
  }
  // swaps: expression, then explicit per-group keys
  for (const g of Object.keys(rig.swaps)) {
    const val = stepped(tracks[g], t) ?? expr[g];
    if (val !== undefined) st.swaps[g] = val;
  }
  // lip sync while the speaker's line plays (talk: false mutes it); otherwise the explicit mouth key / expression rest
  const mouthG = rig.swaps.mouth;
  if (mouthG && stepped(tracks.talk, t) !== false) {
    const cue = talk?.mouth(T);
    if (cue) {
      const set = expr.mouthSet;
      st.swaps.mouth = set && mouthG.shapes[`${set}:${cue}`] ? `${set}:${cue}` : mouthG.shapes[cue] ? cue : mouthG.default;
    }
  }
  const eyesG = rig.swaps.eyes;
  if (eyesG) {
    const cur = st.swaps.eyes ?? eyesG.default;
    const close = Math.max(blinkAt(T, c.seed, c.exprChanges.map((x) => x - t + T)), v('blink', 0));
    if (!/^(closed|happy)/.test(cur)) {
      if (close > 0.7 && eyesG.shapes.closed) st.swaps.eyes = 'closed';
      else if (close > 0.25 && eyesG.shapes.half && cur !== 'half') st.swaps.eyes = 'half';
    }
  }
  if (expr.look && !tracks.look) st.look = expr.look;
  const show = new Set(rig.show);
  for (const s of stepped(tracks.show, t) ?? []) show.add(s);
  for (const s of stepped(tracks.hide, t) ?? []) show.delete(s);
  st.show = show;
  return out;
}

/** Actor matrix (rig root -> world px, before the camera). */
export function actorMatrix(o) {
  const sq = o.squash;
  const sy = 1 - 0.3 * sq, sx = 1 + 0.3 * sq;
  return mul(mul(translate(o.x, o.y), R(o.rot)), S(o.face * o.k * sx, o.k * sy));
}

/**
 * Spring follow-through (bones with "spring"): simulated over the last 1.2 s of world motion of each spring bone's
 * pivot and parent rotation; deterministic for any t (no state between frames). Returns {bone: deg}.
 */
export function springAngles(c, t, T, talk) {
  const { rig } = c;
  const springs = rig.bones.filter((b) => b.spring);
  if (!springs.length) return {};
  const DT = 1 / 30, N = 36;
  const samples = [];
  for (let i = 0; i <= N; i++) {
    const tau = t - (N - i) * DT;
    const o = actorState(c, tau, T - (N - i) * DT, talk, { light: true });
    const M = actorMatrix(o);
    const { bw } = solveBones(rig, o.st);
    samples.push(springs.map((b) => {
      const P = b.parent ? mul(M, bw[rig.boneIndex.get(b.parent)]) : M;
      const [px, py] = apply(P, b.x, b.y);
      return { px, py, phi: Math.atan2(P[1], P[0]), k: scaleOf(M), flip: Math.sign(P[0] * P[3] - P[1] * P[2]) };
    }));
  }
  const out = {};
  springs.forEach((b, j) => {
    const sp = { k: 140, damp: 7, gain: 1, max: 35, len: 60, axis: [0, -1], ...b.spring };
    let th = 0, om = 0;
    for (let i = 1; i < N; i++) {
      const a = samples[i - 1][j], m = samples[i][j], n = samples[i + 1][j];
      const ax = (n.px - 2 * m.px + a.px) / (DT * DT), ay = (n.py - 2 * m.py + a.py) / (DT * DT);
      let dphi = n.phi - 2 * m.phi + a.phi;
      dphi = Math.atan2(Math.sin(dphi), Math.cos(dphi));
      const alpha = dphi / (DT * DT);
      const ang = m.phi + ((b.rot * Math.PI) / 180) * m.flip + th * m.flip;
      const dx = Math.cos(ang) * sp.axis[0] - Math.sin(ang) * sp.axis[1], dy = Math.sin(ang) * sp.axis[0] + Math.cos(ang) * sp.axis[1];
      const cross = (dx * ay - dy * ax) / (Math.max(m.k, 1e-6) * sp.len);
      const drive = -sp.gain * (cross * m.flip + alpha * 0.6);
      for (let s = 0; s < 4; s++) { // 4 substeps per sample
        const acc = -sp.k * th - sp.damp * om + drive;
        om += acc * (DT / 4);
        th += om * (DT / 4);
      }
      const lim = (sp.max * Math.PI) / 180;
      if (th > lim) { th = lim; om = 0; } else if (th < -lim) { th = -lim; om = 0; }
    }
    out[b.id] = (th * 180) / Math.PI;
  });
  return out;
}

/**
 * Everything to draw one actor at part time t: { items (frame px, sorted), M, pose, o }.
 * cam = world -> frame matrix; held = [{rig, st, pose, grip, x, y, rot, s, hand, front, where}]: props in its hands,
 * grip at the limb's palm (+ x, y). The hand swaps to its "hold" shape unless the actor's keys set that hand group.
 */
export function actorItems(c, t, T, talk, cam, held = []) {
  const o = actorState(c, t, T, talk);
  o.st.spring = springAngles(c, t, T, talk);
  const pose = solvePose(c.rig, o.st);
  const M = mul(cam, actorMatrix(o));
  const limbOf = (h) => {
    const limb = c.rig.limbs.find((l) => l.group === 'arms' && l.side === h.hand);
    if (!limb?.end) throw new Error(`${h.where}: actor rig ${c.rig.src} has no arm "${h.hand}" with an end (hand) bone`);
    return limb;
  };
  for (const h of held) {
    const limb = limbOf(h);
    if (limb.hand && c.rig.swaps[limb.hand]?.shapes.hold && !c.tracks[limb.hand]) o.st.swaps[limb.hand] = 'hold';
  }
  const items = rigItems(c.rig, pose, o.st, M);
  for (const h of held) {
    const limb = limbOf(h);
    const zs = items.filter((it) => it.part.bone === limb.end).map((it) => it.z);
    const zHand = zs.length ? (h.front ? Math.max(...zs) + 0.3 : Math.min(...zs) - 0.3) : limb.z + 0.5;
    const Mp = mul(mul(mul(M, pose.byId(limb.end)), mul(translate(limb.palm[0] + h.x, limb.palm[1] + h.y), mul(R(h.rot), S(h.s)))), translate(-h.grip[0], -h.grip[1]));
    rigItems(h.rig, h.pose, h.st, Mp).forEach((it, i) => { it.z = zHand + i * 1e-4; it.order = 1e6 + i; it.alpha = h.alpha ?? 1; items.push(it); });
  }
  items.sort((a, b) => a.z - b.z || a.order - b.order);
  return { items, M, pose, o };
}
