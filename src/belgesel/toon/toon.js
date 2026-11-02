// "toon": hand-drawn-looking 2D cutout cartoon scenes. Characters and props are data (rig JSON files in the episode's
// media_dir), posed by keyframes, lip-synced from the timeline's mouth cues and drawn with boiling brush-ink outlines,
// flat fills, one cel-shadow tone and paper grain. Same drawing in the Bun render and the browser editor.
// Lab / model sheet: bun run toon-lab <rig.json> (src/belgesel/toon/lab.js).
//
// ============================== SCENE (shot spec) ==============================
// { "type": "toon", ...fields below }. Times are seconds from the part start (word refs allowed: compose resolves
// them). World = the frame at zoom 1: x, y are frame fractions (0..1). Everything optional except what you draw.
//   bg       "bg/forest.webp" (media_dir image, cover-fit to the frame) or parallax layers
//            [{src, depth (1 = moves with the actors, 0 = fixed sky; default 1), front (true = drawn over the actors),
//              x, y (centre, frame fractions, default 0.5), s (extra scale, default 1)}]
//   bgColor  flat backdrop under / instead of bg (default '#efe4cf' paper)
//   cam      {from: {x, y, z}, to: {x, y, z}, ease} frame-fraction centre + zoom (z >= 1 zooms in), eased over the
//            part (ease names below; default 'smooth'); or {keys: [[t, {x, y, z, ease}], ...]}. Default centre, z 1.
//            The view never leaves the background: each frame the centre is clamped so the visible rect (shake
//            included) stays inside every non-front depth-1 bg layer (cover-fit + 6 % overscan). At z 1 the centre
//            can only move along the axis where the image overhangs the frame; z > 1 gives room on both axes.
//            Actors, props and fx follow the clamped camera. Parallax layers (depth != 1, not front) are scaled up
//            once per part, about their x, y, just enough to cover the view over the whole camera move.
//   shake    px (at 1080 wide) of constant handheld wobble, or [{at, amp (px, 20), dur (s, 0.4)}] bumps. boom /
//            impact fx add their own shake.
//   onTwos   true: actors, props and fx move in 1/12 s steps (classic "on twos"); the camera stays smooth.
//   boil     line-boil amount (1 = ~1.2 px at 1080 wide, re-drawn 12 times a second; 0 = still lines)
//   light    [lx, ly] direction toward the light (default [-0.6, -0.8], upper left): cel shadows fall away from it
//   grain    paper grain 0..1 (default 0.5)
//   tint     {color, a (0..1), mode ('multiply' | 'soft-light' | 'screen' ..., default 'soft-light')} over the
//            whole picture before the status pill (e.g. sunset warmth on characters drawn for daylight)
//   status   "DAY 1 · POP. 2 · LEVEL: 1" pill at the top, just under the 288 px unsafe band (frame space)
//   actors   [{id, who, rig, shadow, ...pose fields, keys}] (below); drawn back to front by z, else by y
//   props    [{id, rig | kind, ...prop fields, keys}] (below)
//   fx       [{kind, at, dur, x, y, s, on, back, ...}]: smoke | stink | sparkle | boom | fire | speedlines | impact
//            (options in fx.js header). on = actor / prop id: follows it (x, y become offsets in rig units from
//            the actor's head bone / the prop's root); back = drawn behind actors.
//
// Actor: {id (default who), who (speaker id in episode "lines": its mouth follows that speaker's cues and its head
//   nods on stressed words), rig (media path, default "rigs/<who>.json"), shadow (false = no contact shadow),
//   ...pose fields (values before any key), keys: [[t, {pose fields, ease}], ...]}
// Pose fields (numbers / number arrays are eased between the keys that set them, others step at the key):
//   x, y      feet position (frame fractions; y default 0.8)        s      scale (1 = rig units are px at 1080x1920)
//   face      1 | -1 mirror (default: direction of travel, else 1)   rot    whole-body rotation (deg) about the feet
//   turn      -1..1 three-quarter turn toward +x (shifts parts with "turn"); default 0.6 x walk amount
//   lean      torso lean (deg; hips 40 %, chest 60 %)   tilt  head tilt (deg)   crouch  0..1 (hips drop, knees bend)
//   look      [x, y] pupils -1..1          squash  -1..1 (+ squash, - stretch, about the feet)
//   expr      expression name of the rig (neutral, happy, angry, shocked, smug, tired ...); a change blinks
//   arms      {l: preset | [x, y, handRot] | {at: [x, y], rot, pref, hand}, r: ...}: hand targets in rig space
//             (origin between the feet, y up negative, unmirrored). Presets (rig "poses" override / add): down,
//             hips, up, wave, raise, point, reach, hold, present, shrug, think, facepalm. Between keys targets ease.
//   legs      {l: preset | [x, y, footRot], r: ...} foot targets (presets: stand, wide, together, kick, tiptoe);
//             quadrupeds use their own side names (e.g. {fl: .., br: ..}).
//   walk      0..1 stride amount (default: from horizontal speed); stride phase comes from the distance travelled,
//             so a key moving x walks the actor there with planted feet.
//   talk      false = no lip sync (mouth from keys / expression)    blink  0..1 extra eyelid closure
//   bones     {boneId: deg} extra rotation (eased per bone)           alpha  0..1      z  draw order
//   show/hide [optional part tags] (e.g. ["phone"])                   <swap group> (mouth, eyes, brows, handR ...):
//             shape name override (stepped). While the actor's speaker has a line playing, the mouth follows its
//             cues (X = rest inside the line); outside lines a "mouth" key or the expression's rest mouth shows.
// Key "ease": inOut (default) | smooth | linear | in | out | back (overshoot) | antic (pull back first) | snap
//   (antic + overshoot) | elastic | hold (jump at the key time). It shapes every field arriving at that key.
//   A field keeps its base value (top-level field, else its default) until the first key that sets it and takes
//   that key's value at the key time; to ease into it, also set the old value at an earlier key.
// Prop: {id, rig (default "rigs/<kind>.json"), kind, on (actor id: held), hand ('r' | 'l', default 'r'), front (held
//   over the fingers), x, y (free: frame fractions of the prop rig's origin = its floor point; held: extra offset
//   from the palm in hand-bone units, normally 0), s, rot (about the origin / grip), z, alpha, shadow (false = no
//   contact shadow), show/hide, <swap group>, keys}. Held props sit in the hand bone's frame (+y = along the
//   forearm) with the prop rig's "grip" point on the limb's "palm"; the hand switches to its "hold" swap shape (if
//   the rig has one). Free props stand on their origin with a contact shadow there. `on` may change in keys (null =
//   put down: x, y become frame fractions again).
//
// ============================== RIG JSON ==============================
// Rig units = pixels of a 1080x1920 frame at s 1 (a ~900-unit character fills about half the frame height).
// Origin = ground point between the feet, +x = the character's left (screen right in front view), +y DOWN (head
// at negative y). Angles in degrees, positive = clockwise on screen.
// {
//   "name": "character", "ink": "#2b1d18" (outline colour), "ow": 5.5 (default outline px), "shade": true (default
//     cel shadow on filled parts: true = auto tone, colour string, false),
//   "bones": [{"id", "parent", "x", "y" (pivot in the parent's frame), "rot" (rest), "spring"}],
//     spring (secondary motion, deterministic): {"k": 140 (stiffness), "damp": 7, "gain": 1, "max": 35 (deg),
//     "len": 60 (lever, rig units), "axis": [0, -1] (bone's length direction in its frame: [0,-1] = points up,
//     e.g. hair / ears / tail tip up; [0, 1] = hangs, e.g. drawstrings / beard)}. The bone lags behind its parent's
//     motion and wobbles back.
//   "controls": {"hips", "chest", "head", "brows"} bone ids the engine drives (lean, crouch, walk bob, breathing,
//     talk nods, brow lifts); defaults are those names; missing bones are skipped.
//   "limbs": [{"id", "group": "arms" | "legs", "side": "l" | "r" | any name (pose keys address group.side),
//     "parent" (real bone), "x", "y" (root joint in the parent frame), "len": [upper, lower],
//     "width": [root, joint, end] (tube widths), "round": 0..1 (elbow/knee rounding; 1 = rubber hose),
//     "fill", "shade", "shadeOff", "ow", "z", "zFar" (z when the limb is on the far side of a turn > 0.3),
//     "turn" (root x shift per turn unit), "pref": [x, y] (which side the elbow / knee bends to; default arms
//     [outward, 0.7], legs [1, -0.15] = knees forward; a quadruped's hind legs e.g. [-1, 0]),
//     "phase": 0..1 (walk cycle offset; default l 0, r 0.5, other sides 0.5: set all four for quadrupeds,
//     e.g. fl 0, br 0.1, fr 0.5, bl 0.6), "mid" (bone id created at the elbow/knee, along the upper segment),
//     "end" (bone id at the wrist/ankle: arms follow the forearm, +y pointing away from the elbow), "endRot":
//     "follow" | "world" (legs default world: the end bone stays level), "foot" (extra level bone at the end),
//     "hand" (swap group of that hand, e.g. "handR": presets / held props switch its shape), "palm": [x, y] (end-bone
//     frame point where held props' grip sits; default the centre of the hand group's "hold" shape, else
//     [0, 0.55 x end width]), "opt"}]
//     Limbs draw as inked tapered tubes; hands, shoes, cuffs are ordinary parts on the end / foot bones.
//   "parts": [part], part = {"id", "bone", "z" (draw order, global across the rig), geometry: "d" (SVG path in
//     the bone frame: M L H V C S Q T Z, absolute + relative; no arcs) | "circle": [cx, cy, r] | "ellipse":
//     [cx, cy, rx, ry, rot] | "poly": [[x, y], ...]; "fill" (null = outline only), "ow" (outline px, 0 = none),
//     "shade" (true | colour | false), "shadeOff" (auto crescent depth, rig units), "shadeD" (explicit shadow
//     shape path, clipped to the part; replaces the crescent unless shadeOff is set too), "line": true (open
//     brush stroke instead of a filled shape: "w" width, "color", "taper"), "clip" (part id: drawn only inside
//     that part, e.g. pupils inside the eye white, teeth inside the mouth), "group" (parts sharing a group draw
//     as one union: all outlines under all fills, e.g. curly hair from overlapping blobs), "turn" (x shift per
//     turn unit: face features ~ +20, far ear ~ -10), "look": [kx, ky] (shift per look unit: pupils),
//     "opt" (tag: drawn only when shown: rig "show" default list + actor show/hide), "alpha"}
//   "swaps": {group: {"bone", "z", "turn", "default", "shapes": {name: [parts]}}}: one shape per group drawn at a
//     time; shape parts inherit bone / turn and their z is group z + part z / 100. Conventions the engine knows:
//     "mouth": Rhubarb shapes A (M B P closed lips), B (most consonants, teeth together, slightly open), C (EH AE
//       open), D (AA wide open), E (AO ER rounded), F (UW OW W puckered), G (F V upper teeth on lower lip),
//       H (L tongue up), X (idle / rest); extra rest shapes (smile, frown, smirk, o ...) for expressions, and
//       "<set>:<shape>" variants (e.g. "grin:C") picked while an expression with mouthSet "grin" talks.
//     "eyes": open, half, closed, wide (+ any): automatic blinks use half / closed; shapes named closed* / happy*
//       are not blinked.
//     "brows": any names (neutral, up, angry, sad, smug ...), put the parts on the "brows" control bone for lifts.
//     hand groups (named by limbs[].hand): open, fist, point, hold.
//   "expressions": {name: {group: shape, ..., "mouth": rest shape when not talking, "mouthSet", "look": [x, y],
//     "bones": {boneId: deg}}}; actors start in "neutral" when the rig has it.
//   "poses": {"arms": {name: {side: {"at": [x, y], "rot", "pref", "hand", "swing" (walk arm swing 0..1),
//     "osc": [ax, ay, hz], "rotOsc"}}}, "legs": {...}}: add or override presets (rig space targets).
//   "walk": {"stride" (rig units per cycle), "lift", "bob", "swing"}; "talk": {"nod" (deg), "brow" (units)};
//   "idle": {"breath" (units), "sway" (deg)}; "show": [opt tags shown by default]; "grip": [x, y] (props: the point
//   that sits on a palm when held); "shadow": [rx, ry] contact shadow (rig units; default actors
//   [120, 20], props 0.9 x their rest half-width, ry = 0.16 rx); "ground": 48 (ankle
//   height above the floor: default leg targets are y = -ground, shoes extend down to y 0).
// }
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { join } from 'node:path';
import { rng } from '../../lib/util.js';
import { H, W } from '../look.js';
import { actorItems, actorMatrix, actorState, compileActor, unit } from './actor.js';
import { EASES, isStressed, sample, stepped } from './anim.js';
import { noise1 } from './brush.js';
import { drawFx, FX_KINDS, fxShake } from './fx.js';
import { compileRig, drawItems, mul, R, rigItems, S, solvePose, T } from './rig.js';

GlobalFonts.registerFromPath(join(import.meta.dir, '../../../assets/fonts', 'Fredoka-Bold.ttf'), 'Fredoka');

// ---------- assets (rigs + images), loaded by the caller (toon/load_node.js, editor videos.js) ----------
const assets = new Map();
/** Store a loaded asset: rig JSON (parsed object; compiled here) or a decoded image. */
export function registerToonAsset(src, value) {
  assets.set(src, src.endsWith('.json') ? compileRig(value, src) : value);
}
export const hasToonAsset = (src) => assets.has(src);
/** Forget assets (editor: a rig file changed on disk). */
export function dropToonAsset(src) { assets.delete(src); }
const asset = (src) => {
  const a = assets.get(src);
  if (!a) throw new Error(`toon: asset not loaded: ${src} (media_dir)`);
  return a;
};
/** A registered, compiled rig (lab / tools). */
export const toonRig = (src) => asset(src);

const rigSrc = (a) => a.rig ?? (a.who ? `rigs/${a.who}.json` : null);
const propSrc = (p) => p.rig ?? (p.kind ? `rigs/${p.kind}.json` : null);
const layersOf = (p) => (p.bg === undefined || p.bg === null ? [] : typeof p.bg === 'string' ? [{ src: p.bg }] : p.bg);

/** Media files a toon spec needs: [{src, kind: 'rig' | 'image'}]. */
export function toonAssets(p) {
  const out = [];
  for (const l of layersOf(p)) {
    if (!l?.src) throw new Error('toon: every bg layer needs "src"');
    out.push({ src: l.src, kind: 'image' });
  }
  for (const [i, a] of (p.actors ?? []).entries()) {
    const src = rigSrc(a);
    if (!src) throw new Error(`toon actors[${i}]: "rig" (or "who") is required`);
    out.push({ src, kind: 'rig' });
  }
  for (const [i, pr] of (p.props ?? []).entries()) {
    const src = propSrc(pr);
    if (!src) throw new Error(`toon props[${i}]: "rig" (or "kind") is required`);
    out.push({ src, kind: 'rig' });
  }
  return out.filter((x, i) => out.findIndex((y) => y.src === x.src) === i);
}

// ---------- timeline: mouths + words per speaker ----------
let timeline = null, speakers = new Map();
/** Timeline (build/<id>/timeline.json) whose lines[].mouth / words[].who drive talking actors. */
export function setToonTimeline(tl) {
  if (tl === timeline) return;
  timeline = tl;
  speakers = new Map();
  const get = (who) => (speakers.get(who) ?? speakers.set(who, { lines: [], words: [] }).get(who));
  for (const s of tl?.shots ?? []) {
    for (const l of s.lines ?? []) if (l.who) get(l.who).lines.push(l);
    let prevWho = null, prevEnd = -1;
    for (const w of s.words ?? []) {
      if (!w.who) continue;
      const first = w.who !== prevWho || w.start - prevEnd > 0.35;
      get(w.who).words.push({ ...w, stress: isStressed(w, first) });
      prevWho = w.who; prevEnd = w.end;
    }
  }
  for (const sp of speakers.values()) { sp.lines.sort((a, b) => a.start - b.start); sp.words.sort((a, b) => a.start - b.start); }
}

/** Mouth shape at absolute T: the line's Rhubarb cue; rough flaps from words without cues; null outside lines. */
function mouthAt(sp, T) {
  for (const l of sp.lines) {
    if (T < l.start || T >= l.end) continue;
    if (Array.isArray(l.mouth) && l.mouth.length) {
      let cue = 'X';
      for (const [ct, shape] of l.mouth) { if (ct <= T + 1e-6) cue = shape; else break; }
      return cue;
    }
    const w = sp.words.find((x) => T >= x.start && T < x.end);
    return w ? 'BCDC'[Math.floor((T - w.start) / 0.09) % 4] : 'X';
  }
  return null;
}
const talkOf = (who) => {
  const sp = who && speakers.get(who);
  if (!sp) return null;
  return { mouth: (T) => mouthAt(sp, T), words: sp.words };
};

// ---------- paper grain ----------
let grainTile = null;
function paper() {
  if (grainTile) return grainTile;
  const N = 256, c = createCanvas(N, N), g = c.getContext('2d');
  const img = g.createImageData(N, N), r = rng(1234);
  for (let k = 0; k < N * N; k++) {
    const x = k % N, y = Math.floor(k / N);
    const fib = noise1(x / 9 + y / 31, 7) * 0.5 + noise1(y / 7 - x / 40, 11) * 0.5;
    const v = 255 - Math.round(r() ** 3 * 46 + Math.max(0, fib) * 14);
    img.data.set([v, v - 3, v - 8, 255], k * 4);
  }
  g.putImageData(img, 0, 0);
  grainTile = c;
  return c;
}

// ---------- the shot ----------
const easeFn = (name, where) => {
  const f = EASES[name ?? 'smooth'];
  if (!f) throw new Error(`${where}: unknown ease "${name}" (${Object.keys(EASES).join(', ')})`);
  return f;
};

function camAt(cam, t, d) {
  const dflt = { x: 0.5, y: 0.5, z: 1 };
  if (!cam) return dflt;
  if (cam.keys) {
    const tr = { x: [], y: [], z: [] };
    for (const [kt, v] of cam.keys) for (const f of ['x', 'y', 'z']) if (v[f] !== undefined) tr[f].push([kt, v[f], easeFn(v.ease, 'toon cam.keys')]);
    return Object.fromEntries(['x', 'y', 'z'].map((f) => [f, tr[f].length ? sample(tr[f], t, dflt[f]) : dflt[f]]));
  }
  const a = { ...dflt, ...cam.from }, b = { ...a, ...cam.to };
  const u = easeFn(cam.ease, 'toon cam')(Math.min(1, Math.max(0, t / (d || 1))));
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u };
}

/** World -> frame matrix of the camera for a layer at `depth` (1 = actors). */
const camMatrix = (c, depth, sx, sy) => {
  const z = 1 + (c.z - 1) * depth, x = 0.5 + (c.x - 0.5) * depth, y = 0.5 + (c.y - 0.5) * depth;
  return mul(mul(T(W / 2 + sx, H / 2 + sy), S(z)), T(-x * W, -y * H));
};

function shakeAmp(p, t, u) {
  let a = 0;
  if (typeof p.shake === 'number') a = p.shake * u;
  else for (const s of p.shake ?? []) {
    const v = (t - (s.at ?? 0)) / (s.dur ?? 0.4);
    if (v >= 0 && v < 1) a = Math.max(a, (s.amp ?? 20) * u * (1 - v) ** 2);
  }
  return Math.max(a, fxShake(p.fx, t, u));
}

const setM = (ctx, m) => ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);

const OVERSCAN = 1.06; // bg layers: cover-fit x 6 % (room for shake at the clamp limits)

/** World rect of a bg layer image: cover-fit x overscan x s, centred at its x, y. */
function layerRect(l) {
  const img = asset(l.src);
  const sc = Math.max(W / img.width, H / img.height) * OVERSCAN * (l.s ?? 1);
  return { img, sc, cx: (l.x ?? 0.5) * W, cy: (l.y ?? 0.5) * H, hw: (img.width * sc) / 2, hh: (img.height * sc) / 2 };
}

/** Camera with its centre clamped so every non-front depth-1 layer covers the view (frame shake sx, sy included). */
function clampCam(c, layers, sx, sy) {
  let xlo = -Infinity, xhi = Infinity, ylo = -Infinity, yhi = Infinity;
  for (const l of layers) {
    if (l.front || (l.depth ?? 1) !== 1) continue;
    const r = layerRect(l);
    // frame px p = z (w - x W) + W/2 + sx: the view's world edges must lie inside [cx - hw, cx + hw]
    xlo = Math.max(xlo, (r.cx - r.hw + (W / 2 + sx) / c.z) / W);
    xhi = Math.min(xhi, (r.cx + r.hw - (W / 2 - sx) / c.z) / W);
    ylo = Math.max(ylo, (r.cy - r.hh + (H / 2 + sy) / c.z) / H);
    yhi = Math.min(yhi, (r.cy + r.hh - (H / 2 - sy) / c.z) / H);
  }
  const fit = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  return xlo === -Infinity ? c : { x: fit(c.x, xlo, xhi), y: fit(c.y, ylo, yhi), z: c.z };
}

/**
 * Extra scale of each parallax layer (depth != 1, not front) so it covers the view over the whole clamped camera
 * move of the part (+ a shake margin); constant per part so a layer never visibly grows. Cached per spec.
 */
const parallaxCache = new WeakMap();
function parallaxScales(p, layers, d) {
  const key = `${W}x${H}|${d}|${layers.map((l) => { const i = asset(l.src); return `${i.width}x${i.height}`; }).join()}`;
  const hit = parallaxCache.get(p);
  if (hit?.key === key) return hit.fs;
  const fs = new Map();
  const moving = layers.filter((l) => !l.front && (l.depth ?? 1) !== 1);
  if (moving.length) {
    const ts = Array.from({ length: 65 }, (_, k) => (d * k) / 64);
    for (const [kt] of p.cam?.keys ?? []) if (kt >= 0 && kt <= d) ts.push(kt);
    const cams = ts.map((t) => clampCam(camAt(p.cam, t, d), layers, 0, 0));
    const margin = 30 * unit();
    for (const l of moving) {
      const r = layerRect(l), dep = l.depth ?? 1;
      let f = 1;
      for (const c of cams) {
        const z = 1 + (c.z - 1) * dep, x = (0.5 + (c.x - 0.5) * dep) * W, y = (0.5 + (c.y - 0.5) * dep) * H;
        const hx = W / (2 * z) + margin / z, hy = H / (2 * z) + margin / z;
        f = Math.max(f, (r.cx - (x - hx)) / r.hw, (x + hx - r.cx) / r.hw, (r.cy - (y - hy)) / r.hh, (y + hy - r.cy) / r.hh);
      }
      fs.set(l, f);
    }
  }
  parallaxCache.set(p, { key, fs });
  return fs;
}

function drawLayer(ctx, base, l, cam, sx, sy, f = 1) {
  const { img, sc, cx, cy } = layerRect(l);
  const s = sc * f, w = img.width * s, h = img.height * s;
  setM(ctx, mul(base, camMatrix(cam, l.depth ?? 1, sx, sy)));
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
}

function statusPill(ctx, base, text) {
  const u = unit();
  setM(ctx, base);
  ctx.font = `${Math.round(34 * u)}px Fredoka`;
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + 64 * u, h = 62 * u, x = (W - w) / 2, y = 300 * (H / 1920);
  ctx.fillStyle = 'rgba(30,22,18,0.62)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = '#fff6e6';
  ctx.textAlign = 'center';
  ctx.fillText(text, W / 2, y + h / 2 + 2 * u);
  ctx.textAlign = 'left';
}

/** Compiled actors / props of a spec (validated once). */
const scenes = new WeakMap();
function sceneOf(p) {
  let sc = scenes.get(p);
  if (sc && sc.actors.every((a) => assets.get(a.src) === a.c.rig) && sc.props.every((a) => assets.get(a.src) === a.c.rig)) return sc;
  for (const f of p.fx ?? []) if (!FX_KINDS.includes(f.kind)) throw new Error(`toon fx: unknown kind "${f.kind}" (${FX_KINDS.join(', ')})`);
  const actors = (p.actors ?? []).map((a, i) => {
    const src = rigSrc(a), where = `toon actors[${i}]${a.id || a.who ? ` (${a.id ?? a.who})` : ''}`;
    return { spec: a, id: a.id ?? a.who ?? `actor${i}`, src, where, c: compileActor(a, asset(src), where) };
  });
  const props = (p.props ?? []).map((a, i) => {
    const src = propSrc(a), where = `toon props[${i}]${a.id || a.kind ? ` (${a.id ?? a.kind})` : ''}`;
    return { spec: a, id: a.id ?? a.kind ?? `prop${i}`, src, where, c: compileActor(a, asset(src), where) };
  });
  const ids = new Set();
  for (const x of [...actors, ...props]) {
    if (ids.has(x.id)) throw new Error(`toon: duplicate actor / prop id "${x.id}"`);
    ids.add(x.id);
  }
  for (const pr of props) {
    for (const k of pr.c.tracks.on ?? []) if (k[1] !== null && !actors.some((a) => a.id === k[1])) throw new Error(`${pr.where}: on "${k[1]}" is not an actor`);
  }
  sc = { actors, props };
  scenes.set(p, sc);
  return sc;
}

/** Prop state at t: pose of its own rig + placement fields. */
function propState(pr, t, T) {
  const o = actorState(pr.c, t, T, null);
  o.st.spring = {};
  const tr = pr.c.tracks;
  const v = (f, dflt) => sample(tr[f], t) ?? dflt;
  const on = stepped(tr.on, t) ?? null;
  return {
    o, on, hand: stepped(tr.hand, t) ?? 'r', front: stepped(tr.front, t) ?? false,
    x: v('x', on ? 0 : 0.5), y: v('y', on ? 0 : 0.8), s: v('s', 1), rot: v('rot', 0), face: stepped(tr.face, t) ?? 1,
    pose: solvePose(pr.c.rig, o.st),
  };
}

export function toon(ctx, t, d, p, T0 = 0) {
  const b = ctx.getTransform();
  const base = [b.a, b.b, b.c, b.d, b.e, b.f];
  const u = unit();
  const Tabs = T0 + t;
  const tq = p.onTwos ? Math.max(0, Math.floor(Tabs * 12 + 1e-6) / 12 - T0) : t;
  const Tq = T0 + tq;
  const sc = sceneOf(p);
  const amp = shakeAmp(p, tq, u);
  const sx = amp * noise1(Tabs * 15, 3), sy = amp * noise1(Tabs * 15, 8);
  const layers = layersOf(p);
  const cam = clampCam(camAt(p.cam, t, d), layers, sx, sy);
  const pscale = parallaxScales(p, layers, d);
  const camW = camMatrix(cam, 1, sx, sy); // world -> frame (actors, props, fx: the same clamped camera)
  const env = {
    boilAmp: 1.2 * u * (p.boil ?? 1), tick: Math.floor(Tabs * 12 + 1e-6), light: p.light ?? [-0.6, -0.8],
    misreg: 1.3 * u, unit: u, W, H, base,
  };
  const ll = Math.hypot(...env.light) || 1;
  env.light = [env.light[0] / ll, env.light[1] / ll];

  ctx.save();
  setM(ctx, base);
  ctx.fillStyle = p.bgColor ?? '#efe4cf';
  ctx.fillRect(0, 0, W, H);
  for (const l of layers) if (!l.front) drawLayer(ctx, base, l, cam, sx, sy, pscale.get(l) ?? 1);
  setM(ctx, base);

  // props first (held ones attach to actors), then actors back to front
  const pstates = sc.props.map((pr) => ({ pr, s: propState(pr, tq, Tq) }));
  const anchors = new Map();
  const drawables = [];
  for (const a of sc.actors) {
    const held = pstates.filter(({ s }) => s.on === a.id).map(({ pr, s }) => ({
      rig: pr.c.rig, st: s.o.st, pose: s.pose, grip: pr.c.rig.grip, x: s.x, y: s.y, rot: s.rot, s: s.s, hand: s.hand, front: s.front,
      alpha: s.o.alpha, where: pr.where,
    }));
    const r = actorItems(a.c, tq, Tq, talkOf(a.spec.who), camW, held);
    const head = r.pose.byId(a.c.rig.controls.head) ?? r.pose.byId(a.c.rig.bones[0].id);
    const wm = mul(actorMatrix(r.o), head);
    anchors.set(a.id, [wm[4], wm[5]]);
    for (const { pr, s } of pstates.filter(({ s }) => s.on === a.id)) {
      const limb = a.c.rig.limbs.find((l) => l.group === 'arms' && l.side === s.hand);
      const pm = mul(mul(mul(actorMatrix(r.o), r.pose.byId(limb.end)), mul(T(limb.palm[0] + s.x, limb.palm[1] + s.y), mul(R(s.rot), S(s.s)))), T(-pr.c.rig.grip[0], -pr.c.rig.grip[1]));
      anchors.set(pr.id, [pm[4], pm[5]]);
    }
    drawables.push({ z: r.o.z ?? r.o.y / H, kind: 'actor', a, r });
  }
  for (const { pr, s } of pstates) {
    if (s.on) continue;
    const M = mul(mul(T(s.x * W, s.y * H), R(s.rot)), S(s.s * u * s.face, s.s * u));
    anchors.set(pr.id, [M[4], M[5]]);
    // contact shadow at the rig origin (the prop's floor point), unrotated
    const b = pr.c.rig.restBox, rx = 0.9 * Math.max(-b.x0, b.x1);
    const shadow = pr.spec.shadow === false ? null : { at: [M[4], M[5]], k: s.s * u, r: pr.c.rig.shadow ?? [rx, 0.16 * rx] };
    drawables.push({ z: s.o.z ?? s.y, kind: 'prop', shadow, items: rigItems(pr.c.rig, s.pose, s.o.st, mul(camW, M)), alpha: s.o.alpha });
  }
  drawables.sort((x, y) => x.z - y.z);

  drawFx(ctx, p.fx, tq, camW, anchors, env, 'back');
  setM(ctx, base);
  const contactShadow = ([x, y], k, [rx, ry], alpha) => {
    setM(ctx, mul(mul(base, camW), mul(T(x, y), S(k))));
    ctx.globalAlpha = 0.22 * alpha;
    ctx.fillStyle = '#2b1d18';
    ctx.beginPath();
    ctx.ellipse(0, 4, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    setM(ctx, base);
  };
  for (const dr of drawables) {
    if (dr.kind === 'actor') {
      const { a, r } = dr;
      if (a.spec.shadow !== false) contactShadow([r.o.x, r.o.y], r.o.k, a.c.rig.shadow ?? [120, 20], r.o.alpha);
      drawItems(ctx, r.items, { ...env, seed: a.c.seed, alpha: r.o.alpha });
    } else {
      if (dr.shadow) contactShadow(dr.shadow.at, dr.shadow.k, dr.shadow.r, dr.alpha);
      drawItems(ctx, dr.items, { ...env, alpha: dr.alpha });
    }
  }
  drawFx(ctx, p.fx, tq, camW, anchors, env, 'front');
  for (const l of layers) if (l.front) drawLayer(ctx, base, l, cam, sx, sy);

  setM(ctx, base);
  if (p.tint) {
    ctx.globalCompositeOperation = p.tint.mode ?? 'soft-light';
    ctx.globalAlpha = p.tint.a ?? 0.3;
    ctx.fillStyle = p.tint.color ?? '#ff9a4a';
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
  const g = p.grain ?? 0.5;
  if (g > 0) {
    const pat = ctx.createPattern(paper(), 'repeat');
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = Math.min(1, g * 0.9);
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
  if (p.status) statusPill(ctx, base, p.status);
  ctx.restore();
}

export const TOON_SHOT_TYPES = { toon };
