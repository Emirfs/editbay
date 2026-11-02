// "stick": the episode-08 stage stickman (render/stil_lab/08-avatar/stick/test.js generalised): dark stage or a
// small set, a white stick body with a big expressive head, an optional HELLO badge and yellow hand-lettered notes.
// One scene clock runs across parts (like myth.js): scene time S = clock + part time; every key time below is in S.
// Shot spec: { "type": "stick", ...fields below }. Episode "stick": {"font": "<family>"} selects the note font via
// setStickStyle; default Caveat preserves episode 08. Lab: bun src/belgesel/stick_lab.js <spec.json> [--stills S1,S2]
// [--video out.mp4 --dur N] [--audio wav]; lab spec "font" overrides independently.
//
// World: 1920 x 1080 at zoom 1, floor (feet baseline) y = 905, stage horizon y = 430. Rooms: wall meets floor at y = 720.
// Fields (all optional):
//   clock    scene time at the part start (default 0)
//   frame    'scope': black letterbox bars to 2.39:1 (to match letterboxed film clips)
//   set      'stage' (default: black stage + spot pool) | 'street' (neon night city, wet asphalt with reflections of
//            the actors; add fx.rain for rain) | 'basement' (concrete, one hanging bulb at light.spot, warm falloff)
//            | 'apartment' (window with city lights at x 1080..1640, cold spill) | 'snow' (Blade Runner 2049 ending:
//            cold grey-green fog, stone steps; step k = 1, 2, ... has its top at y = 905 - 50k, the ground is y = 905;
//            actors get a dark outline against the snow) | 'bathroom' (tiles, mirror 760..1160 x 230..600, sink at
//            x 960 drawn in front of the actors) | 'office' (blinds, desk 560..1360 with its top at y 690 drawn in
//            front of the actors, monitor) | 'void' (flat dark) | 'bridge' (dark magenta haze, pylons, a walkway
//            deck at y 885..930 from x 560 to the right, its railing drawn in front of the actors)
//            | 'sea' (water + island; view 'far'|'pier'|'strait', tone 'dusk'|'night'|'dawn', islandX, fx.fog)
//            | 'train' (1950s car, seats at x 620/1300, top y 760, scrolling landscape: speed)
//            | 'ward' (sanatorium room; night: true for lamp light, table: true for low table in front at x 780..1140,
//            top y 800) | 'campus' (brick facade, autumn tree and path); details in stick_sets.js header.
//   view     snow: 'side' (default: steps rise diagonally right, step k at x = 830 + 105(k−1); a low side wall
//            with bent rail end near x 400, e.g. actor sit on step 2 at x 1010, feet [745,905],
//            cam {x:700,y:650,z:1.36}) | 'front' (10 wide steps across x≈470..1450 between side walls,
//            doorways behind; frame wide, e.g. z 0.55, for a small figure). Sea: 'far' (default island on horizon)
//            | 'pier' (deck y 880 at x≥700) | 'strait' (mainland left, island right; bridge item deck y 540).
//   cam      {from:{x,y,z}, to:{x,y,z}, ease} world point at the frame centre + zoom, eased over the part
//            (ease: 'smooth' default | 'inOut' | 'out' | 'in' | 'linear'); default {x:960, y:540, z:1}. A missing
//            `to` holds `from`.
//   light    {spot, on}: spot = world x | actor id (follows it) | keys [[S, x]...]; on = 0..1 | keys [[S, v]...]
//            (default 1). Stage: cone + floor pool; basement: the bulb's x; other sets: a faint extra cone.
//   actors   [{id, costume, s, badge, hologram, hair, beard, wound, color, keys}] drawn in order (later = in front)
//            costume  null | 'tylerJacket' (red leather jacket, wide lapels, open over a patterned shirt) | 'kCoat'
//                     (long dark coat, shearling collar) | 'hoodie' | 'blackShirt' (short sleeves) | 'dress' (simple
//                     A-line, e.g. for the hologram woman) | 'gown' (graduation gown, bell sleeves + square cap) |
//                     'jacket' (plain dark jacket, shirt and tie: e.g. the old man). Costumes are cut to the rig: the
//                     body follows the torso, the hem follows the thighs (sitting: drapes from the knees), sleeves
//                     run from a shoulder joint at the costume's edge along the arm, hands stay bare.
//            hair     null | 'bob' | 'long' | 'bobBlue' (straight blue bob with a blunt fringe; stays blue on a
//                     hologram) | 'grey' (receding grey: tufts over the ears) | 'tyler' (short messy spikes, Fight
//                     Club). Unset, costume 'tylerJacket' brings 'tyler' (hair: null keeps the head bare).
//            wound    null | 'nose': a cut across the bridge of the nose with dried blood (K at the snowy steps)
//            beard    null (default) | 'full': jaw + moustache, grey when hair is grey; expressive mouth stays visible.
//            s        base scale (default 1; multiplies the key `s`)
//            badge    'blank' (default: blank red HELLO badge) | false | text (hand-lettered on the white strip)
//            hologram false | {color: '#ff5fb4', alpha: 0.6}: translucent additive glow with scanlines. The giant
//                     ad: s ≈ 2.8, kneel 1, lean ≈ 1, x ≈ 250, y ≈ 1530 (head + hair clear a scope frame, only the
//                     bottom edge cuts her), armR a world target + finger 'R'.
//            keys     [[S, {pose}]...] each field eased (smoothstep) between the keys that set it, held outside:
//              x, y        feet baseline in world px (y default 905)
//              s           scale (default 1)
//              dir         facing +1 right / -1 left (legs, lean, presets 'point'/'reach'); default from motion
//              walk        0..1 stride amount; default from speed. Stride phase comes from the distance travelled.
//              turn        -1..1 face features shifted left / right
//              look        [x, y] pupils -1..1
//              worry, smile (-1..1), brow1 (one raised brow), open (mouth 0..1), blink (0..1, adds to auto-blinks)
//              talk        true = mouth follows the narration envelope (peaks vo), 'dlg' = the dialogue track,
//                          false = closed (held until the next key that sets it)
//              lean        torso lean toward dir (1 ≈ 29°), tilt (head, radians)
//              armL, armR  preset 'down' | 'hips' | 'point' | 'wave' | 'up' | 'phone' | 'pocket' | 'cross' | 'reach'
//                          | 'holdBadge' (lifts the badge to look at it) | 'hold' (hand in front of the chest, for a
//                          held item), or a world [x, y] hand target (IK)
//              finger      'R' | 'L' | 'both' | false: index finger pointing along the forearm (held)
//              sit, lie (on the back, head toward -dir), kneel: 0..1 blends
//              seat        world y of the surface the hip rests on while sitting (a step: seat = 905 - 50k)
//              feet        world [x, y] for the feet while sitting / kneeling (legs by IK, knees up toward dir)
//              recline     0..1 leaning back from the hip against what is behind (-dir), head tipped back, eyes up.
//                          On the snow 'side' steps recline 1 lies back until the head rests on the tread under it.
//              badge       stepped: a new text is hand-written onto the badge (false hides it, 'blank' clears it)
//              costume     stepped: the new costume drops onto the body in 0.4 s (null lifts the old one away)
//   crowd    {rows: 9, appear: [S0, S1] (rows front -> back), dim: 1, hole: x (air around x in front rows),
//            costume (same costume names as actors), hair (same hair names as actors), badge: false | text
//            (default false), hold (an item kind every copy holds, e.g. 'horse'), spots (each copy in a faint spotlight,
//            spaced wider), turnTo: [[S, x|null]...] (heads turn toward x; null = front), chant: [[S0, S1]...]
//            (fists pump, mouths open), walk: [[S, dx]...] (front-row horizontal drift in px, depth-scaled; stride
//            follows the drift)} identical copies standing behind actors.
//   items    [{kind, x, y, s, on: actorId, hand: 'R'|'L', front, ...}]. x,y is an item's anchor in world px (default
//            x 960, y 905 for floor props; centred wall props use their own y default below). String `on` means
//            held at that actor's hand (drawn over the actor); `front: true` draws unheld items in front.
//            ringLight, camera (REC), horse, steps {n}, trophy, megaphone, book {title, author, color, w, h}, door
//            {light: 0..1 | keys, w, h}, floorBadge {text, rot}, sofa / lamp {on} / table (optional tag),
//            mirror {w,h}, window {w,h, view: 'sky', weather: 'snow'|'rain'|'leaves'|'sun' or [[S,kind]...]}
//            (default city view; sky weather crossfades 0.6 s, particles clipped inside pane), neon {text,color},
//            screen {lines,w,h}, bulb, diploma {angle}.
//            Episode-09 items (all are shown in render/stil_lab/09/props):
//            venn {x,y (centre; default y 420), r: 140, labels: [four strings] (default classic ikigai labels),
//              center: text (yellow), draw: [S0,S1] (circle strokes sequential, then labels; absent = already drawn),
//              centerAt: S (writes centre text), swap: [{at,text}] (scribbles out old centre, writes new), fall:
//              [{at,i}] (i=0..3 for top/left/right/bottom circle: swing, drop and fade), tear: S (corner rips),
//              peel: S (whole sheet unpins, folds small into `on` actor's hand or falls to floor if no `on`),
//              fade: [[S,0..1]...] (overall opacity), small: {at,r:70,text,icons:[...]} (ending: one yellow
//              circle with line icons inside and text below; icons newspaper|phone|letter|plant|book|heart|person|cup)}
//            chart {x,y (centre; default y 420), w:640,h:400,title,bars:[{label,value,text?}],max?,
//              grow:[S0,S1] (staggered bars), highlight:[{at,i}] (turn bar i yellow)}
//            paper {x,y (centre; default y 540),w:380,h:500,question (Courier Prime),answer (note font),
//              answerAt:S (write on),cross:S (strike it through),qSize,aSize,rot}; string `on` holds it.
//            phoneScreen {x,y (centre; default y 540),s,lines:[contacts],scroll:[[S,rows]...],light:true|actorId
//              (nearest or named actor face glow),title}; this is a big contact-list phone, not the handheld phone.
//            newspaper {slideAt:S (slides in under a door from the left),title}; string `on` holds folded paper.
//            letter {sheet:true (open letter) | false (envelope),lines:[...],rot}; string `on` holds it.
//            diary {lines:[...],writeAt:S,size} (open notebook, lines written sequentially);
//            plant {grow:[[S,0..1]...]|0..1} (pot, sprout grows to leafy plant);
//            organ {face:+1|-1} (reed organ: keyboard near y=700); bed {head:+1|-1,blanket:true,futon:true}
//              (mattress top y≈820; a lying actor can rest there; blanket drawn over the lower body);
//            chair {face:+1|-1} (wooden chair seat top y≈755); lectern (speaker's lectern);
//            braille {x,y (centre; default y 540),text:'hope',dotsAt:S} (real letter dots appear in order);
//            suitcase {open:S,steam:S,steamFor:5} (lid opens, steam wisps);
//            tv {on:true|false|[[S,0..1]...]} (flickering black-and-white TV, face glow);
//            plate {full:true|false} (bowl of rice); cat {dir:+1|-1} (sitting, slow tail);
//            tape {length:240,angle:0} (flexible numbered measuring strip, centred at anchor; may be held).
//            boat {keys:[[S,{x}]...]} (wooden boat, deck y=item y−30) and bridge {build:[[S,0..1]...]}
//            (road bridge across sea 'strait'): details in stick_sets.js header.
//   notes    [{text, at, until, x, y, size:44, screen}] yellow note-font lettering written on from S=at (fades out
//            at `until`); world position, or frame px with screen:true. Font = episode stick.font (lab spec font):
//            'Caveat' | 'Patrick Hand' | 'Kalam' (Bold) | 'Permanent Marker' | 'Gochi Hand' |
//            'Fredoka' (Bold) | 'Inter' (SemiBold). Badges, price tags and neon stay Caveat.
//   fx       {snow:true|{amount:1,settle:[S0,S1]}, rain:true|{amount:1}, flicker:0..1,
//            bars:{on:0..1|[[S,v]...],x0:300,x1:1620}} (vertical shadow bars over the scene, world coordinates).
// Light grain + vignette are always drawn. Mouth sync: setVoicePeaks(build/<id>/peaks.json); the envelope is read at
// T0 + t (T0 = absolute video time of the part start, passed by compose.js).
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { join } from 'node:path';
import { blink as autoBlink, clamp, ease, lerp, rng, seg, TAU } from '../lib/util.js';
import { H, W } from './look.js';
import { ITEMS_09, SETS_09, VIEWS_09 } from './stick_sets.js';

// note font (episode "stick": {"font"} via setStickStyle): notes, venn labels / centre / small text, paper answers,
// chart labels, diary and letter lines. Badges, price tags and neon stay Caveat. [file, weight prefix] per family.
const FONT_DIR = join(import.meta.dir, '../../assets/fonts');
const NOTE_FONTS = {
  Caveat: ['Caveat-SemiBold.ttf', ''], 'Patrick Hand': ['PatrickHand-Regular.ttf', ''], Kalam: ['Kalam-Bold.ttf', ''],
  'Permanent Marker': ['PermanentMarker-Regular.ttf', ''], 'Gochi Hand': ['GochiHand-Regular.ttf', ''], Fredoka: ['Fredoka-Bold.ttf', ''],
  Inter: [null, '600 '], // registered by look.js
};
for (const [family, [file]] of Object.entries(NOTE_FONTS)) if (file) GlobalFonts.registerFromPath(join(FONT_DIR, file), family);
let noteFamily = 'Caveat';
/** Episode-level stick style: {font} = note font family (default Caveat). */
export function setStickStyle({ font = 'Caveat' } = {}) {
  if (font === noteFamily) return;
  if (!Object.hasOwn(NOTE_FONTS, font)) throw new Error(`stick: unknown font "${font}" (${Object.keys(NOTE_FONTS).join(', ')})`);
  noteFamily = font;
}
const handFont = (px) => `${NOTE_FONTS[noteFamily][1]}${px}px ${noteFamily.includes(' ') ? `"${noteFamily}"` : noteFamily}`;

const BG = '#0c0c0f', INK = '#f1eee6', FEAT = '#141416', RED = '#e0342a', YEL = '#f5c84b';
const FLOOR = 905, HORIZON = 430, WALL = 720;
const HEAD_R = 64;
const ARMS = ['down', 'hips', 'point', 'wave', 'up', 'phone', 'pocket', 'cross', 'reach', 'holdBadge', 'hold'];
const COSTUMES = ['tylerJacket', 'kCoat', 'hoodie', 'blackShirt', 'dress', 'gown', 'jacket'];
const HAIRS = ['bob', 'long', 'bobBlue', 'grey', 'tyler'];
const WOUNDS = ['nose'];
const BEARDS = ['full'];
const SETS = ['stage', 'street', 'basement', 'apartment', 'snow', 'bathroom', 'office', 'void', 'bridge', ...Object.keys(SETS_09)];
const ITEMS = ['phone', 'ringLight', 'camera', 'mirror', 'bulb', 'horse', 'steps', 'window', 'neon', 'screen', 'megaphone', 'trophy',
  'book', 'door', 'floorBadge', 'sofa', 'lamp', 'table', 'diploma', 'venn', 'chart', 'paper', 'phoneScreen', 'newspaper', 'letter',
  'diary', 'plant', 'organ', 'bed', 'chair', 'lectern', 'braille', 'suitcase', 'tv', 'plate', 'cat', 'tape', ...Object.keys(ITEMS_09)];
const EASES = { smooth: ease.smooth, inOut: ease.inOut, out: ease.out, in: ease.in, linear: (u) => u };

/** Stable 0..1 hash of (i, seed). */
const hash = (i, seed = 0) => {
  let x = Math.imul((i | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((seed | 0) + 0x632be5ab, 0xc2b2ae35);
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d);
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39);
  return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
};
const strSeed = (s) => [...String(s)].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) | 0, 7);
const smooth = (t) => ease.smooth(clamp(t));

/** Eased keys [[t, v]...] (numbers or number arrays). */
function keyVal(K, t) {
  if (!Array.isArray(K)) return K;
  if (t <= K[0][0]) return K[0][1];
  for (let i = 1; i < K.length; i++) {
    if (t <= K[i][0]) {
      const u = smooth((t - K[i - 1][0]) / Math.max(1e-6, K[i][0] - K[i - 1][0]));
      const a = K[i - 1][1], b = K[i][1];
      return Array.isArray(a) ? a.map((v, j) => lerp(v, b[j], u)) : lerp(a, b, u);
    }
  }
  return K[K.length - 1][1];
}

// ---------------------------------------------------------------------------------------------- voice envelope
let ENV = null; // { rate, vo: Float32Array, dlg: Float32Array }
/** peaks.json {rate, tracks:{vo, dlg}} (0..255); null clears. Smoothed once: fast open, softer close (test.js). */
export function setVoicePeaks(peaks) {
  if (!peaks?.tracks) { ENV = null; return; }
  const rate = peaks.rate ?? 100;
  const kOpen = 1 - (1 - 0.75) ** (30 / rate), kClose = 1 - (1 - 0.45) ** (30 / rate);
  const smoothTrack = (arr) => {
    const out = new Float32Array(arr?.length ?? 0);
    let prev = 0;
    for (let i = 0; i < out.length; i++) {
      const v = clamp((arr[i] / 255 - 0.06) / 0.42);
      prev += (v - prev) * (v > prev ? kOpen : kClose);
      out[i] = prev;
    }
    return out;
  };
  ENV = { rate, vo: smoothTrack(peaks.tracks.vo), dlg: smoothTrack(peaks.tracks.dlg) };
}
function envAt(track, T) {
  const a = ENV?.[track];
  if (!a?.length) return 0;
  const f = T * ENV.rate, i = Math.floor(f);
  if (i < 0 || i >= a.length - 1) return 0;
  return lerp(a[i], a[i + 1], f - i);
}

// ---------------------------------------------------------------------------------------------- validation + plans
const plans = new WeakMap();
function plan(p) {
  let pl = plans.get(p);
  if (pl) return pl;
  const set = p.set ?? 'stage';
  if (!SETS.includes(set)) throw new Error(`stick: unknown set "${set}" (${SETS.join(', ')})`);
  if (p.cam?.ease && !EASES[p.cam.ease]) throw new Error(`stick: unknown cam.ease "${p.cam.ease}" (${Object.keys(EASES).join(', ')})`);
  const actors = (p.actors ?? []).map((a, k) => actorPlan(a, k));
  for (const it of p.items ?? []) {
    if (!ITEMS.includes(it.kind)) throw new Error(`stick: unknown item kind "${it.kind}" (${ITEMS.join(', ')})`);
    if (typeof it.on === 'string' && !actors.some((a) => a.id === it.on)) throw new Error(`stick: item ${it.kind} is held by unknown actor "${it.on}"`);
    if (it.kind === 'venn') {
      if (it.labels && it.labels.length !== 4) throw new Error('stick: venn.labels needs 4 strings');
      for (const f of it.fall ?? []) if (![0, 1, 2, 3].includes(f.i)) throw new Error(`stick: venn.fall i is 0..3 (got ${f.i})`);
      for (const k of it.small?.icons ?? []) if (!VENN_ICONS.includes(k)) throw new Error(`stick: unknown venn.small icon "${k}" (${VENN_ICONS.join(', ')})`);
    }
  }
  const zMax = Math.max(p.cam?.from?.z ?? 1, p.cam?.to?.z ?? p.cam?.from?.z ?? 1);
  if (p.frame != null && p.frame !== 'scope') throw new Error(`stick: frame is 'scope' or absent (got ${p.frame})`);
  const views = VIEWS_09[set] ?? ['side', 'front'];
  if (p.view != null && !views.includes(p.view)) throw new Error(`stick: view of set ${set} is ${views.join(' | ')} (got ${p.view})`);
  if (p.crowd?.costume != null && !COSTUMES.includes(p.crowd.costume)) throw new Error(`stick: unknown crowd costume "${p.crowd.costume}" (${COSTUMES.join(', ')})`);
  if (p.crowd?.hold != null && !ITEMS.includes(p.crowd.hold)) throw new Error(`stick: crowd.hold "${p.crowd.hold}" is not an item kind (${ITEMS.join(', ')})`);
  if (p.crowd?.hair != null && !HAIRS.includes(p.crowd.hair)) throw new Error(`stick: unknown crowd hair "${p.crowd.hair}" (${HAIRS.join(', ')})`);
  if (p.crowd?.badge != null && p.crowd.badge !== false && typeof p.crowd.badge !== 'string') throw new Error('stick: crowd.badge is false or a text');
  pl = { set, actors, zMax, seed: strSeed(JSON.stringify(p.actors?.map((a) => a.id) ?? [])) };
  plans.set(p, pl);
  return pl;
}

const FIELDS = ['x', 'y', 's', 'dir', 'walk', 'turn', 'look', 'worry', 'smile', 'brow1', 'open', 'blink', 'talk', 'lean',
  'tilt', 'armL', 'armR', 'sit', 'lie', 'kneel', 'recline', 'seat', 'feet', 'finger', 'badge', 'costume'];
function actorPlan(a, k) {
  const where = `stick actor ${a.id ?? k}`;
  const checkCostume = (c) => {
    if (c != null && !COSTUMES.includes(c)) throw new Error(`${where}: unknown costume "${c}" (${COSTUMES.join(', ')})`);
  };
  checkCostume(a.costume);
  if (a.hair != null && !HAIRS.includes(a.hair)) throw new Error(`${where}: unknown hair "${a.hair}" (${HAIRS.join(', ')})`);
  if (a.wound != null && !WOUNDS.includes(a.wound)) throw new Error(`${where}: unknown wound "${a.wound}" (${WOUNDS.join(', ')})`);
  if (a.beard != null && !BEARDS.includes(a.beard)) throw new Error(`${where}: unknown beard "${a.beard}" (${BEARDS.join(', ')})`);
  if (!Array.isArray(a.keys) || !a.keys.length) throw new Error(`${where}: keys [[S, {pose}]...] required`);
  const tracks = {};
  let last = -Infinity;
  for (const [t, v] of a.keys) {
    if (!(t >= last)) throw new Error(`${where}: key times must increase (${t})`);
    last = t;
    for (const [f, x] of Object.entries(v)) {
      if (!FIELDS.includes(f)) throw new Error(`${where}: unknown pose field "${f}" (${FIELDS.join(', ')})`);
      if ((f === 'armL' || f === 'armR') && !(ARMS.includes(x) || (Array.isArray(x) && x.length === 2))) {
        throw new Error(`${where}: ${f} "${x}" is not a preset (${ARMS.join(', ')}) or [x, y]`);
      }
      if (f === 'costume') checkCostume(x);
      if (f === 'finger' && ![false, null, 'L', 'R', 'both'].includes(x)) throw new Error(`${where}: finger is 'L' | 'R' | 'both' | false (got ${x})`);
      (tracks[f] ??= []).push([t, x]);
    }
  }
  // distance travelled (stride phase) sampled at 60 Hz over the keyed span of x
  const xs = tracks.x ?? [[0, 960]];
  const t0 = xs[0][0], t1 = xs[xs.length - 1][0], n = Math.max(1, Math.ceil((t1 - t0) * 60));
  const dist = new Float32Array(n + 1);
  for (let i = 1, px = keyVal(xs, t0); i <= n; i++) {
    const x = keyVal(xs, t0 + ((t1 - t0) * i) / n);
    dist[i] = dist[i - 1] + Math.abs(x - px);
    px = x;
  }
  return { ...a, id: a.id ?? `a${k}`, tracks, dist, d0: t0, d1: t1, seed: strSeed(a.id ?? k) };
}

/** A key track's value at S; arms -> {from, to, u}; talk -> held value. */
function trackArm(K, S) {
  if (!K) return { from: 'down', to: 'down', u: 0 };
  if (S <= K[0][0]) return { from: K[0][1], to: K[0][1], u: 0 };
  for (let i = 1; i < K.length; i++) {
    if (S <= K[i][0]) return { from: K[i - 1][1], to: K[i][1], u: smooth((S - K[i - 1][0]) / Math.max(1e-6, K[i][0] - K[i - 1][0])) };
  }
  const v = K[K.length - 1][1];
  return { from: v, to: v, u: 0 };
}
/** Held (stepped) track value at S with the key it came from: { v, t, prev } (t = -Infinity: the default). */
function trackStep(K, S, dflt) {
  let v = dflt, t = -Infinity, prev = dflt;
  for (const [kt, x] of K ?? []) if (kt <= S + 1e-9) { prev = v; v = x; t = kt; }
  return { v, t, prev };
}

const COSTUME_DROP = 0.4; // s: a keyed costume falls onto the body
/** Resolved pose of actor plan `a` at scene time S (T = absolute video time for talk). */
function actorPose(a, S, T, rest = null) {
  const tr = a.tracks, g = (f, d) => (tr[f] ? keyVal(tr[f], S) : d);
  const s = (a.s ?? 1) * g('s', 1);
  const x = g('x', 960), y = g('y', FLOOR);
  const dt = 1 / 30, vx = (g('x', 960) - (tr.x ? keyVal(tr.x, S - dt) : 960)) / dt;
  const speed = Math.abs(vx) / s;
  const dir = tr.dir ? keyVal(tr.dir, S) : (speed > 5 ? Math.sign(vx) : (tr.x ? Math.sign(tr.x[tr.x.length - 1][1] - tr.x[0][1]) || 1 : 1));
  const walk = tr.walk ? keyVal(tr.walk, S) : clamp(speed / 140);
  const i = clamp(Math.round(((S - a.d0) / Math.max(1e-6, a.d1 - a.d0)) * (a.dist.length - 1)), 0, a.dist.length - 1);
  const phase = a.dist[i] / (58 * s);
  const talk = trackStep(tr.talk, S, false).v;
  const env = talk ? envAt(talk === 'dlg' ? 'dlg' : 'vo', T) : 0;
  const recline = g('recline', 0), look = g('look', [0, 0]);
  const badge = trackStep(tr.badge, S, a.badge === undefined ? 'blank' : a.badge);
  const costume = trackStep(tr.costume, S, a.costume ?? null);
  return {
    x, y, s, dir, walk, phase, turn: g('turn', 0), look: [look[0], clamp(look[1] - recline * 0.8, -1, 1)],
    worry: g('worry', 0), smile: g('smile', 0), brow1: g('brow1', 0), open: Math.max(g('open', 0), env),
    lean: g('lean', 0), tilt: g('tilt', 0), sit: g('sit', 0), lie: g('lie', 0), kneel: g('kneel', 0), recline,
    seat: tr.seat ? keyVal(tr.seat, S) : null, feet: tr.feet ? keyVal(tr.feet, S) : null,
    finger: trackStep(tr.finger, S, false).v, breath: Math.sin(S * 2.1 + a.seed) * 2.5,
    blink: clamp(autoBlink(S, Math.abs(a.seed) % 97) + g('blink', 0)),
    armL: trackArm(tr.armL, S), armR: trackArm(tr.armR, S), S, rest,
    // badge text written on after a keyed change; costume dropped on (or lifted off) after a keyed change
    badge: badge.v, badgeU: badge.t === -Infinity ? 1 : clamp((S - badge.t) / (0.15 + 0.07 * String(badge.v).length)),
    costume: costume.v, costumePrev: costume.prev, costumeU: costume.t === -Infinity ? 1 : clamp((S - costume.t) / COSTUME_DROP),
  };
}

// ---------------------------------------------------------------------------------------------- the figure rig
const rot = (a, len) => [Math.sin(a) * len, Math.cos(a) * len]; // angle from straight down, + = screen right

/** Joints in local units (s = 1, origin = the ground point under the standing hip) + the local -> world mapping. */
function rig(P) {
  const { dir, walk: amt, phase: ph, sit, kneel, lie, recline } = P;
  const legs = [-1, 1].map((side) => {
    const th = ph + (side > 0 ? 0 : Math.PI);
    // swing (thigh moving forward): the knee bends early, while the thigh is still behind, and the thigh leads, so
    // the foot passes under the hip instead of kicking up behind the standing leg
    const k = 0.62 * amt * Math.max(0, Math.cos(th + 0.5)) ** 2;
    let a = dir * 0.42 * amt * Math.sin(th) + side * 0.07 * (1 - amt) + dir * 0.4 * k;
    let b = a - dir * k;
    a = lerp(a, dir * 1.45 + side * 0.05, sit); b = lerp(b, side * 0.05 + dir * 0.06, sit);
    a = lerp(a, side * 0.05, kneel); b = lerp(b, -dir * 1.5, kneel);
    return [a, b];
  });
  const hipH = Math.max(...legs.map(([a, b]) => 150 * (Math.cos(a) + Math.cos(b))));
  const hip = [0, -hipH + P.breath * (1 - lie) * (1 - recline)];
  let L = legs.map(([a, b]) => {
    const k = rot(a, 150), f = rot(b, 150);
    return [hip, [hip[0] + k[0], hip[1] + k[1]], [hip[0] + k[0] + f[0], hip[1] + k[1] + f[1]]];
  });
  // seated on a surface (a step, a bench): the hip rests at world y = seat
  const Y = P.seat != null ? lerp(P.y, P.seat - 6 * P.s - hip[1] * P.s, sit) : P.y;
  // reclining against steps behind (P.rest: treads [[x0, x1, y]...] in world px): the back angle at recline 1 is the
  // first one, leaning back, at which the head (tipped back further) lies on the tread under it; otherwise ~60°
  const hb = P.rest ? -dir * 0.5 * recline : 0;
  let back = 1.05;
  if (P.rest && recline > 0 && lie < 0.5) {
    const gap = (a) => { // tread top minus the head's lowest point (world px) at back angle a, recline 1
      const lm = P.lean * 0.5 * dir - a * dir, nx = hip[0] + Math.sin(lm) * 200, ny = hip[1] - Math.cos(lm) * 200;
      const hx = P.x + P.s * (nx + Math.sin(lm - dir * 0.5) * (HEAD_R + 6)), hy = Y + P.s * (ny - Math.cos(lm - dir * 0.5) * (HEAD_R + 6));
      const tr = P.rest.find(([x0, x1]) => hx >= x0 && hx < x1);
      return tr ? tr[2] - hy - (HEAD_R - 2) * P.s : Infinity;
    };
    let a = 0;
    while (a < 1.5 && gap(a + 0.02) > 0) a += 0.02;
    let hi = Math.min(1.5, a + 0.02);
    for (let i = 0; i < 10; i++) { const m = (a + hi) / 2; if (gap(m) > 0) a = m; else hi = m; }
    back = a;
  }
  const lam = P.lean * 0.5 * dir - recline * back * dir;
  const neck = [hip[0] + Math.sin(lam) * 200, hip[1] - Math.cos(lam) * 200];
  const sh = [lerp(neck[0], hip[0], 0.13), lerp(neck[1], hip[1], 0.13)];
  const up = [Math.sin(lam + hb), -Math.cos(lam + hb)];
  const head = [neck[0] + up[0] * (HEAD_R + 6), neck[1] + up[1] * (HEAD_R + 6)];
  const th = -dir * lie * Math.PI / 2, c = Math.cos(th), sn = Math.sin(th);
  const drop = lie * (hipH - 12) * P.s;
  const toW = ([lx, ly]) => {
    const dx = lx - hip[0], dy = ly - hip[1];
    return [P.x + P.s * (hip[0] + dx * c - dy * sn), Y + P.s * (hip[1] + dx * sn + dy * c) + drop];
  };
  const toL = ([wx, wy]) => {
    const rx = (wx - P.x) / P.s - hip[0], ry = (wy - Y - drop) / P.s - hip[1];
    return [hip[0] + rx * c + ry * sn, hip[1] - rx * sn + ry * c];
  };
  // feet placed on a world point (a lower step) while seated: legs by IK, knees up toward dir
  const wFeet = P.feet ? clamp(sit + kneel) : 0;
  if (wFeet > 0) {
    L = L.map((l, j) => {
      const side = j ? 1 : -1, tg = toL([P.feet[0] + side * 16 * P.s, P.feet[1]]);
      const [kn, ft] = ik(hip[0], hip[1], tg[0], tg[1], 150, 150, dir, -0.5);
      return [hip, [lerp(l[1][0], kn[0], wFeet), lerp(l[1][1], kn[1], wFeet)], [lerp(l[2][0], ft[0], wFeet), lerp(l[2][1], ft[1], wFeet)]];
    });
  }
  // the head rests on the ground when lying: lift it along world-up (expressed in local units)
  const lift = lie * (HEAD_R - 14);
  const headL = [head[0] - sn * lift, head[1] - c * lift];
  const headRot = lam * 0.6 + P.tilt - th * 0.6 - dir * recline * 0.35;
  const R = { P, Y, hip, neck, sh, head: headL, headRot, legs: L, lam, th, drop, toW, toL, badgeLift: 0 };
  R.arms = [-1, 1].map((side) => arm(R, side, side < 0 ? P.armL : P.armR));
  return R;
}

/** Hand target (local, relative to the shoulder) of a preset. */
function presetHand(name, side, P, lam) {
  const d = P.dir;
  const T = {
    hips: [side * 62, 172], point: [d * 200, -25], wave: [side * 92 + Math.sin(P.S * TAU * 1.6) * 26, -168],
    up: [side * 38, -198], phone: [side * 20 + d * 18, -8], pocket: [side * 40, 166], cross: [-side * 28, 64],
    reach: [d * 186, 52], holdBadge: [side * 26, 96], hold: [side * 10 + d * 44, 74],
  }[name];
  const c = Math.cos(lam), s = Math.sin(lam);
  return [T[0] * c - T[1] * s, T[0] * s + T[1] * c];
}

/** Two-bone IK: [middle joint, end]; of the two bends, the one whose middle joint lies most along (prefX, prefY). */
function ik(sx, sy, tx, ty, l1, l2, prefX, prefY) {
  const dx = tx - sx, dy = ty - sy, d = clamp(Math.hypot(dx, dy), 1, l1 + l2 - 0.01);
  const a = Math.atan2(dy, dx), cc = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  let best = null, score = -Infinity;
  for (const bs of [1, -1]) {
    const e = a + bs * cc, ex = sx + Math.cos(e) * l1, ey = sy + Math.sin(e) * l1;
    const sc = prefX * (ex - sx) + prefY * (ey - sy);
    if (sc > score) { score = sc; best = [ex, ey]; }
  }
  return [best, [sx + Math.cos(a) * d, sy + Math.sin(a) * d]];
}

function arm(R, side, A) {
  // a sleeved costume moves the shoulder joint out to its edge (presets keep their hand positions)
  const P = R.P, cw = 4 + (COSTUME_LOOK[P.costume]?.sleeve ? COSTUME_LOOK[P.costume].sh - 9 : 0);
  const off = [Math.cos(R.lam) * side * cw, Math.sin(R.lam) * side * cw], s0 = [R.sh[0] + off[0], R.sh[1] + off[1]];
  const down = () => {
    const amt = P.walk, sw = Math.sin(P.phase + (side > 0 ? Math.PI : 0)), dir = P.dir;
    const up = dir * 0.32 * amt * sw + side * 0.16 * (1 - amt) + R.lam * 0.4;
    const fore = up + dir * 0.25 * amt * Math.max(0, sw) + side * 0.06;
    const e = rot(up, 105), h = rot(fore, 100);
    return [[s0[0] + e[0], s0[1] + e[1]], [s0[0] + e[0] + h[0], s0[1] + e[1] + h[1]]];
  };
  const hand = (v) => {
    if (Array.isArray(v)) { const l = R.toL(v); return [l[0] - s0[0], l[1] - s0[1]]; }
    if (v === 'down') { const [, hh] = down(); return [hh[0] - s0[0], hh[1] - s0[1]]; }
    const h = presetHand(v, side, P, R.lam);
    return [h[0] - off[0] + Math.cos(R.lam) * side * 4, h[1] - off[1] + Math.sin(R.lam) * side * 4];
  };
  const badgeW = (A.from === 'holdBadge' ? 1 - A.u : 0) + (A.to === 'holdBadge' ? A.u : 0);
  R.badgeLift = Math.max(R.badgeLift, badgeW);
  if (A.from === 'down' && A.to === 'down') return [s0, ...down()];
  const a = hand(A.from), b = hand(A.to);
  const t = [s0[0] + lerp(a[0], b[0], A.u), s0[1] + lerp(a[1], b[1], A.u)];
  const [el, hd] = ik(s0[0], s0[1], t[0], t[1], 105, 100, side, 0.35);
  return [s0, el, hd];
}

// ---------------------------------------------------------------------------------------------- drawing the figure
const polyline = (ctx, pts) => { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.stroke(); };
const fillPoly = (ctx, pts) => { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.closePath(); ctx.fill(); };

// Costume cuts fitted to the rig (local units, s = 1): sh / waist / hipW = half-widths at the shoulders, waist and hip;
// drop = hem length below the hip measured along the legs (sitting: along the thighs, the rest hangs from the knees;
// kneeling: it stops at the knees); flare = hem half-width around each leg. sleeve = sleeve width (0: bare arms) from a
// shoulder joint at the torso's edge along the arm to just short of the hand (short: ends on the upper arm; cuff: bell
// sleeve width at the wrist).
const COSTUME_LOOK = {
  tylerJacket: { body: '#8a2016', edge: '#360a05', lapel: '#b5392a', inner: '#4b2c1a', print: '#d9b27c', sleeve: 25, sh: 47, waist: 41, hipW: 42, drop: 26, flare: 24 },
  kCoat: { body: '#3b3a34', edge: '#14130f', lapel: '#b49b78', inner: '#1c1c20', sleeve: 26, sh: 48, waist: 45, hipW: 48, drop: 178, flare: 40 },
  hoodie: { body: '#4c4f58', edge: '#24262c', inner: '#4c4f58', sleeve: 25, sh: 45, waist: 43, hipW: 43, drop: 18, flare: 22 },
  blackShirt: { body: '#19191c', edge: '#3a3a42', inner: '#19191c', sleeve: 25, sh: 43, waist: 39, hipW: 39, drop: 8, flare: 20, short: true },
  dress: { body: '#f1eee6', edge: '#f1eee6', inner: '#f1eee6', sleeve: 0, sh: 30, waist: 22, hipW: 32, drop: 112, flare: 46 },
  gown: { body: '#1a1a20', edge: '#55555f', inner: '#1a1a20', sleeve: 32, cuff: 50, sh: 50, waist: 50, hipW: 54, drop: 168, flare: 48 },
  jacket: { body: '#2c2e35', edge: '#101114', lapel: '#3a3c45', inner: '#d6d2c8', sleeve: 25, sh: 47, waist: 42, hipW: 43, drop: 22, flare: 22 },
};
const shade = (hex, k) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.round(clamp(v * k, 0, 255));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
};
const HAIR_COL = { bob: '#2a2622', long: '#2a2622', bobBlue: '#4d68ff', grey: '#8f8c86', tyler: '#7a5934' };

/** Convex hull (monotone chain) of [x, y] points. */
function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
/** Point + unit direction at arc length d along a joint chain (clamped to its end). */
function along(l, d) {
  for (let i = 0; i < l.length - 1; i++) {
    const a = l[i], b = l[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    if (d <= len || i === l.length - 2) {
      const t = Math.min(d, len) / len;
      return [[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], [(b[0] - a[0]) / len, (b[1] - a[1]) / len]];
    }
    d -= len;
  }
}
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];

/**
 * Draw a rigged figure. o: {color, outline, face, costume, badge, badgeU, hair, wound, mono (single colour for
 * holograms / reflections), shirtK (costume brightness for crowds), costumePrev, costumeU (keyed costume change)}.
 */
function drawFigure(ctx, R, o = {}) {
  const P = R.P, c = o.color ?? INK, lw = o.lw ?? 15;
  const col = (v) => (o.mono ? o.mono : o.shirtK != null ? shade(v, o.shirtK) : v);
  ctx.save();
  ctx.translate(P.x, R.Y + R.drop);
  ctx.scale(P.s, P.s);
  ctx.translate(R.hip[0], R.hip[1]);
  ctx.rotate(R.th);
  ctx.translate(-R.hip[0], -R.hip[1]);
  ctx.lineCap = ctx.lineJoin = 'round';
  const N = R.neck, Hp = R.hip;
  const ul = Math.hypot(Hp[0] - N[0], Hp[1] - N[1]), u = [(Hp[0] - N[0]) / ul, (Hp[1] - N[1]) / ul], nR = [u[1], -u[0]];
  const pt = (t, w) => [N[0] + u[0] * t + nR[0] * w, N[1] + u[1] * t + nR[1] * w];
  const shapes = (name) => {
    const k = COSTUME_LOOK[name];
    const torso = [pt(-2, -20), pt(10, -k.sh + 5), pt(28, -k.sh), pt(70, -k.sh + 1), pt(ul * 0.62, -k.waist), pt(ul, -k.hipW),
      pt(ul, k.hipW), pt(ul * 0.62, k.waist), pt(70, k.sh - 1), pt(28, k.sh), pt(10, k.sh - 5), pt(-2, 20)];
    // below the hip the cloth follows the thighs; seated, the rest of a long hem hangs from the knees
    const fold = Math.max(P.sit, P.kneel), len = lerp(k.drop, Math.min(k.drop, 150), fold);
    const sk = [pt(ul - 40, -k.hipW), pt(ul - 40, k.hipW)], hems = [];
    for (const l of R.legs) {
      const [q, v] = along(l, len), n = [-v[1], v[0]];
      sk.push([q[0] + n[0] * k.flare, q[1] + n[1] * k.flare], [q[0] - n[0] * k.flare, q[1] - n[1] * k.flare]);
      const hang = (k.drop - len) * 0.5 * P.sit;
      if (hang > 4) sk.push([q[0] - k.flare, q[1] + hang], [q[0] + k.flare, q[1] + hang]);
      hems.push([q[0], q[1] + Math.max(0, hang)]);
    }
    return { name, look: k, torso, skirt: hull(sk), hemMid: mix(hems[0], hems[1], 0.5) };
  };
  // keyed costume change: the new one falls on (accelerating) and lands; changing to none lifts the old one away
  const cu = o.costumeU ?? 1;
  let cos = null, cosDy = 0, cosA = 1;
  if (o.costume) { cos = shapes(o.costume); if (cu < 1) { cosDy = -(1 - ease.in(cu)) * 340; cosA = Math.min(1, cu * 4); } }
  else if (o.costumePrev && cu < 1) { cos = shapes(o.costumePrev); cosDy = -ease.in(cu) * 340; cosA = 1 - cu; }
  const settled = cos && cosDy === 0;
  const sleeved = settled && cos.look.sleeve > 0; // arms drawn from the costume's shoulder joints
  const edgeCol = (look) => (o.shirtK != null ? c : o.mono ? shade(o.mono, 0.6) : look.edge);
  const withCostume = (fn) => {
    if (!cos) return;
    ctx.save();
    ctx.translate(0, cosDy);
    ctx.globalAlpha *= cosA;
    fn(cos);
    ctx.restore();
  };
  const sleevePath = (a, look) => (look.short ? [a[0], mix(a[0], a[1], 0.62)] : [a[0], a[1], mix(a[1], a[2], 0.86)]);
  // outline pass: separates overlapping crowd copies / the figure from the snow
  if (o.outline) {
    ctx.strokeStyle = ctx.fillStyle = o.outline;
    ctx.lineWidth = lw + 9;
    for (const l of R.legs) polyline(ctx, l);
    polyline(ctx, [Hp, N]);
    for (const a of R.arms) polyline(ctx, a);
    if (settled) {
      ctx.lineWidth = 9; fillPoly(ctx, cos.torso); ctx.stroke(); fillPoly(ctx, cos.skirt); ctx.stroke();
      if (cos.look.sleeve) { ctx.lineWidth = cos.look.sleeve + 9; for (const a of R.arms) polyline(ctx, sleevePath(a, cos.look)); }
    }
    ctx.beginPath(); ctx.arc(R.head[0], R.head[1], HEAD_R + 4.5, 0, TAU); ctx.fill();
  }
  ctx.strokeStyle = c;
  ctx.lineWidth = lw;
  for (const l of R.legs) polyline(ctx, l);
  polyline(ctx, [Hp, N]);
  const hairCol = o.hair ? (o.hair === 'bobBlue' ? HAIR_COL.bobBlue : o.mono ? shade(o.mono, 0.55) : o.shirtK != null ? shade(HAIR_COL[o.hair], o.shirtK) : HAIR_COL[o.hair]) : null;
  if (o.hair === 'long') hairBack(ctx, R, hairCol);
  withCostume(({ name, look, torso, skirt, hemMid }) => {
    if (name === 'hoodie') { // hood behind the head
      ctx.fillStyle = col(look.body);
      ctx.beginPath(); ctx.arc(R.head[0], R.head[1] + 6, HEAD_R + 13, 0, TAU); ctx.fill();
    }
    // the outline stroked first, then the fills cover its inner half: one clean silhouette for torso + hem
    ctx.strokeStyle = edgeCol(look); ctx.lineWidth = 6;
    fillPoly(ctx, skirt); ctx.stroke(); fillPoly(ctx, torso); ctx.stroke();
    ctx.fillStyle = col(look.body);
    fillPoly(ctx, skirt); fillPoly(ctx, torso);
    const line = (w, ...pts) => { ctx.lineWidth = w; polyline(ctx, pts); };
    if (name === 'tylerJacket') {
      // open over a patterned shirt, wide pointed 70s lapels, leather sheen
      const shirt = [pt(-2, -14), pt(-2, 14), pt(100, 15), pt(ul + 4, 27), pt(ul + 4, -27), pt(100, -15)];
      ctx.fillStyle = col(look.inner); fillPoly(ctx, shirt);
      if (!o.mono && o.shirtK == null) {
        ctx.save(); fillPoly(ctx, shirt); ctx.clip();
        ctx.fillStyle = look.print;
        for (let t = 4, r = 0; t < ul + 10; t += 15, r++) for (const w of [-14, 0, 14]) { ctx.beginPath(); ctx.arc(...pt(t, w + (r % 2) * 7), 2.6, 0, TAU); ctx.fill(); }
        ctx.restore();
      }
      ctx.strokeStyle = edgeCol(look);
      line(3, pt(100, -15), pt(ul + 2, -27)); line(3, pt(100, 15), pt(ul + 2, 27));
      for (const s of [-1, 1]) {
        const lap = [pt(-6, s * 12), pt(-16, s * 30), pt(8, s * 41), pt(22, s * 33), pt(34, s * 40), pt(104, s * 18), pt(98, s * 14)];
        ctx.fillStyle = col(look.lapel); fillPoly(ctx, lap);
        ctx.strokeStyle = edgeCol(look); ctx.lineWidth = 3.5; ctx.stroke();
        ctx.strokeStyle = o.mono ? o.mono : 'rgba(232,120,98,0.45)';
        line(4, pt(70, s * 33), pt(ul - 12, s * 33)); // sheen
      }
    } else if (name === 'jacket') {
      ctx.fillStyle = col(look.inner); fillPoly(ctx, [pt(-2, -15), pt(-2, 15), pt(100, 0)]);
      ctx.fillStyle = col('#2a2b31'); fillPoly(ctx, [pt(8, -4), pt(8, 4), pt(84, 0)]); // tie
      for (const s of [-1, 1]) {
        ctx.fillStyle = col(look.lapel); fillPoly(ctx, [pt(-2, s * 14), pt(-6, s * 28), pt(14, s * 40), pt(24, s * 33), pt(100, s * 3), pt(94, s * 1)]);
      }
      ctx.strokeStyle = edgeCol(look); line(2.5, pt(98, 0), pt(ul + look.drop - 4, 0));
      ctx.fillStyle = col('#5a5c66');
      for (const t of [132, 172]) { ctx.beginPath(); ctx.arc(...pt(t, -7), 3.5, 0, TAU); ctx.fill(); }
    } else if (name === 'kCoat') {
      // dark sweater in the open front, a seam down the skirt, pockets, big shearling collar lying on the shoulders
      ctx.fillStyle = col(look.inner); fillPoly(ctx, [pt(-2, -15), pt(-2, 15), pt(ul, 13), pt(ul, -13)]);
      ctx.strokeStyle = edgeCol(look);
      line(3, pt(ul - 10, 0), hemMid);
      line(3, pt(ul - 6, -12), pt(ul - 6, 12));
      for (const s of [-1, 1]) line(3, pt(ul - 44, s * 40), pt(ul - 14, s * 30));
      for (const s of [-1, 1]) {
        const col2 = [pt(-16, s * 8), pt(-14, s * 40), pt(10, s * 60), pt(44, s * 54), pt(82, s * 30), pt(126, s * 13), pt(120, s * 5), pt(60, s * 13), pt(14, s * 15)];
        ctx.fillStyle = col(look.lapel); fillPoly(ctx, col2);
        ctx.strokeStyle = o.mono ? shade(o.mono, 0.7) : col('#7c6849'); ctx.lineWidth = 3; ctx.stroke();
        ctx.lineWidth = 2.2; // fleece curls
        for (const [t, w] of [[4, 30], [20, 46], [40, 38], [70, 26], [98, 18]]) { ctx.beginPath(); ctx.arc(...pt(t, s * w), 4.5, 0.4, 2.8); ctx.stroke(); }
      }
    } else if (name === 'hoodie') {
      ctx.strokeStyle = edgeCol(look); ctx.lineWidth = 3;
      fillPoly(ctx, [pt(130, -30), pt(130, 30), pt(ul - 4, 34), pt(ul - 4, -34)]); ctx.stroke();
      ctx.strokeStyle = o.mono ?? INK; line(2.5, pt(4, -10), pt(52, -12)); line(2.5, pt(4, 10), pt(52, 12));
    } else if (name === 'blackShirt') {
      ctx.strokeStyle = edgeCol(look); line(3, pt(-2, -19), pt(9, -8), pt(9, 8), pt(-2, 19)); // crew neck
    } else if (name === 'gown') { // open front + collar band
      ctx.strokeStyle = edgeCol(look); line(3, pt(10, 0), pt(ul, 0), hemMid);
      ctx.strokeStyle = col('#8b8f99'); line(6, pt(2, -26), pt(70, -6)); line(6, pt(2, 26), pt(70, 6));
    }
  });
  // arms: bare sticks, or sleeves from the costume's shoulder joints (edge first so an arm reads over the body)
  for (const a of R.arms) {
    ctx.strokeStyle = c; ctx.lineWidth = lw;
    polyline(ctx, sleeved && !cos.look.short ? [sleevePath(a, cos.look)[2], a[2]] : a);
  }
  withCostume(({ look }) => {
    if (!look.sleeve) return;
    for (const a of R.arms) {
      const sl = sleevePath(a, look);
      ctx.strokeStyle = o.shirtK != null ? shade(look.edge, o.shirtK) : edgeCol(look); ctx.lineWidth = look.sleeve + 6; polyline(ctx, sl);
      ctx.strokeStyle = col(look.body); ctx.lineWidth = look.sleeve; polyline(ctx, sl);
      if (look.cuff && sl.length > 2) { // bell sleeve
        const [e, w] = [sl[1], sl[2]], d = Math.hypot(w[0] - e[0], w[1] - e[1]) || 1, n = [-(w[1] - e[1]) / d, (w[0] - e[0]) / d];
        const m = mix(e, w, 0.45), h = look.cuff / 2, h0 = look.sleeve / 2;
        ctx.fillStyle = col(look.body);
        fillPoly(ctx, [[m[0] + n[0] * h0, m[1] + n[1] * h0], [w[0] + n[0] * h, w[1] + n[1] * h], [w[0] - n[0] * h, w[1] - n[1] * h], [m[0] - n[0] * h0, m[1] - n[1] * h0]]);
        ctx.strokeStyle = o.shirtK != null ? c : edgeCol(look); ctx.lineWidth = 3; polyline(ctx, [[w[0] + n[0] * h, w[1] + n[1] * h], [w[0] - n[0] * h, w[1] - n[1] * h]]);
      }
    }
  });
  R.arms.forEach((a, j) => {
    const f = P.finger, pointing = f === 'both' || (f === 'L' && j === 0) || (f === 'R' && j === 1);
    if (cos?.look.sleeve && !cos.look.short || pointing) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(a[2][0], a[2][1], 11, 0, TAU); ctx.fill(); }
    if (pointing) { // index finger along the forearm
      const fx = a[2][0] - a[1][0], fy = a[2][1] - a[1][1], fl = Math.hypot(fx, fy) || 1;
      ctx.strokeStyle = c; ctx.lineWidth = lw * 0.5;
      polyline(ctx, [a[2], [a[2][0] + (fx / fl) * 38, a[2][1] + (fy / fl) * 38]]);
    }
  });
  if (o.badge) drawBadge(ctx, R, o.badge, o.mono, o.badgeU ?? 1);
  // head
  ctx.save();
  ctx.translate(R.head[0], R.head[1]);
  ctx.rotate(R.headRot);
  ctx.fillStyle = c;
  ctx.beginPath(); ctx.arc(0, 0, HEAD_R, 0, TAU); ctx.fill();
  if (o.face !== false) face(ctx, HEAD_R, P, o.feat ?? FEAT);
  if (o.face !== false && o.wound === 'nose') noseWound(ctx, HEAD_R, P, o.mono);
  if (o.face !== false && o.beard) beard(ctx, HEAD_R, P, o.hair === 'grey' ? HAIR_COL.grey : '#3b332c', o.mono);
  if (o.hair) hairFront(ctx, HEAD_R, o.hair, hairCol);
  if (cos?.name === 'gown') { ctx.translate(0, cosDy); ctx.globalAlpha *= cosA; cap(ctx, HEAD_R, col, o.mono); }
  ctx.restore();
  ctx.restore();
}

/** Full beard (head coordinates): cheeks + chin around an opening for the mouth, a moustache above it; follows turn. */
function beard(ctx, r, p, color, mono) {
  const mx = (p.turn || 0) * 0.2 * r * 1.1 + p.look[0] * 0.04 * r, mb = 0.44 * r + clamp(p.open) * 0.34 * r;
  ctx.save();
  ctx.fillStyle = mono ? shade(mono, 0.55) : color;
  ctx.beginPath();
  ctx.moveTo(-0.97 * r, -0.02 * r);
  ctx.quadraticCurveTo(-1.02 * r, 0.75 * r, mx - 0.3 * r, 1.12 * r);
  ctx.quadraticCurveTo(mx, 1.32 * r, mx + 0.3 * r, 1.12 * r);
  ctx.quadraticCurveTo(1.02 * r, 0.75 * r, 0.97 * r, -0.02 * r);
  ctx.lineTo(0.8 * r, -0.02 * r);
  ctx.quadraticCurveTo(0.72 * r + mx * 0.5, 0.5 * r, mx + 0.24 * r, mb + 0.02 * r);
  ctx.quadraticCurveTo(mx, mb + 0.14 * r, mx - 0.24 * r, mb + 0.02 * r);
  ctx.quadraticCurveTo(-0.72 * r + mx * 0.5, 0.5 * r, -0.8 * r, -0.02 * r);
  ctx.closePath(); ctx.fill();
  ctx.beginPath(); // moustache
  ctx.moveTo(mx - 0.3 * r, 0.42 * r);
  ctx.quadraticCurveTo(mx - 0.16 * r, 0.24 * r, mx, 0.3 * r);
  ctx.quadraticCurveTo(mx + 0.16 * r, 0.24 * r, mx + 0.3 * r, 0.42 * r);
  ctx.quadraticCurveTo(mx, 0.36 * r, mx - 0.3 * r, 0.42 * r);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 0.03 * r; ctx.lineCap = 'round'; // a few strands
  for (const [x, y] of [[-0.7, 0.4], [-0.5, 0.78], [0.5, 0.78], [0.7, 0.4], [mx / r - 0.1, 1.05]]) polyline(ctx, [[x * r, y * r], [x * r + 0.03 * r, y * r + 0.14 * r]]);
  ctx.restore();
}

/** K's cut across the bridge of the nose with dried blood (head coordinates, follows turn / look like the eyes). */
function noseWound(ctx, r, p, mono) {
  const x = (p.turn || 0) * 0.2 * r + p.look[0] * 0.06 * r, y = -0.02 * r + p.look[1] * 0.04 * r;
  ctx.save();
  ctx.translate(x, y); ctx.rotate(-0.38);
  ctx.lineCap = 'round';
  ctx.fillStyle = mono ? shade(mono, 0.5) : 'rgba(128,40,30,0.38)'; // dried smear around the cut
  ctx.beginPath(); ctx.ellipse(0, 0.01 * r, 0.17 * r, 0.075 * r, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = mono ? shade(mono, 0.4) : '#6b1610';
  ctx.lineWidth = Math.max(2.4, 0.055 * r);
  ctx.beginPath(); ctx.moveTo(-0.14 * r, 0.015 * r); ctx.lineTo(-0.02 * r, -0.01 * r); ctx.lineTo(0.13 * r, 0.005 * r); ctx.stroke();
  ctx.strokeStyle = mono ? shade(mono, 0.5) : '#8a2a1f'; ctx.lineWidth = Math.max(1.6, 0.03 * r); // a dried trickle
  ctx.beginPath(); ctx.moveTo(-0.05 * r, 0.01 * r); ctx.quadraticCurveTo(-0.03 * r, 0.1 * r, -0.07 * r, 0.17 * r); ctx.stroke();
  ctx.restore();
}

/** Graduation cap (mortarboard) on a head of radius r, in head coordinates. */
function cap(ctx, r, col, mono) {
  ctx.fillStyle = col('#1a1a20');
  ctx.beginPath(); ctx.moveTo(-0.74 * r, -0.62 * r); ctx.lineTo(0.74 * r, -0.62 * r); ctx.lineTo(0.7 * r, -0.92 * r); ctx.lineTo(-0.7 * r, -0.92 * r); ctx.closePath(); ctx.fill();
  ctx.fillStyle = col('#24242b');
  ctx.beginPath(); ctx.moveTo(-1.25 * r, -0.98 * r); ctx.lineTo(0, -1.22 * r); ctx.lineTo(1.25 * r, -0.98 * r); ctx.lineTo(0, -0.76 * r); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = col('#55555f'); ctx.lineWidth = 0.04 * r; ctx.stroke();
  ctx.strokeStyle = mono ?? '#b9a762'; ctx.lineWidth = 0.05 * r; // tassel
  polyline(ctx, [[0, -0.99 * r], [0.95 * r, -0.98 * r], [1.02 * r, -0.5 * r]]);
  ctx.fillStyle = mono ?? '#b9a762'; ctx.fillRect(0.96 * r, -0.55 * r, 0.12 * r, 0.22 * r);
}

function hairBack(ctx, R, color) {
  ctx.fillStyle = color;
  const [x, y] = R.head;
  ctx.beginPath();
  ctx.moveTo(x - HEAD_R - 8, y);
  ctx.quadraticCurveTo(x - HEAD_R - 18, y + HEAD_R * 1.4, x - HEAD_R * 0.5, y + HEAD_R * 1.55);
  ctx.lineTo(x + HEAD_R * 0.5, y + HEAD_R * 1.55);
  ctx.quadraticCurveTo(x + HEAD_R + 18, y + HEAD_R * 1.4, x + HEAD_R + 8, y);
  ctx.closePath(); ctx.fill();
}
function hairFront(ctx, r, kind, color) {
  ctx.fillStyle = color;
  if (kind === 'grey') { // receding: tufts over the ears, a few strands across the top
    for (const sd of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(sd * 0.98 * r, 0.12 * r);
      ctx.quadraticCurveTo(sd * 1.14 * r, -0.3 * r, sd * 0.8 * r, -0.62 * r);
      ctx.quadraticCurveTo(sd * 0.84 * r, -0.22 * r, sd * 0.86 * r, 0.12 * r);
      ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = color; ctx.lineWidth = 0.05 * r; ctx.lineCap = 'round';
    for (const k of [-0.3, 0, 0.28]) { ctx.beginPath(); ctx.moveTo(k * r - 0.25 * r, -0.95 * r); ctx.quadraticCurveTo(k * r, -1.06 * r, k * r + 0.3 * r, -0.92 * r); ctx.stroke(); }
    return;
  }
  if (kind === 'tyler') { // short, messy, spiky (Fight Club): tufts over the crown, a ragged fringe above the brows
    ctx.beginPath();
    ctx.moveTo(0.98 * r, -0.08 * r);
    const n = 11;
    for (let i = 0; i <= n; i++) {
      const a = -0.12 - (i / n) * (Math.PI - 0.24), tip = i % 2 === 1;
      const rad = tip ? r + 15 + 9 * hash(i, 41) : r + 3, sk = tip ? (hash(i, 42) - 0.35) * 0.28 : 0;
      ctx.lineTo(Math.cos(a + sk) * rad, Math.sin(a + sk) * rad);
    }
    ctx.lineTo(-0.98 * r, -0.08 * r);
    for (const [fx, fy] of [[-0.8, -0.3], [-0.66, -0.5], [-0.46, -0.44], [-0.3, -0.62], [-0.08, -0.47], [0.12, -0.64], [0.32, -0.46], [0.52, -0.6], [0.7, -0.42], [0.86, -0.5]]) ctx.lineTo(fx * r, fy * r);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 0.035 * r; ctx.lineCap = 'round';
    for (const [x0, y0, x1, y1] of [[-0.5, -0.75, -0.62, -1.08], [-0.1, -0.8, -0.05, -1.14], [0.3, -0.78, 0.42, -1.1], [0.62, -0.62, 0.84, -0.9]]) polyline(ctx, [[x0 * r, y0 * r], [x1 * r, y1 * r]]);
    return;
  }
  const R2 = r + 7;
  if (kind === 'bobBlue') { // straight bob to the jaw, blunt fringe straight across
    const low = 0.86 * r, fr = -0.3 * r;
    ctx.beginPath();
    ctx.moveTo(-R2 - 4, low);
    ctx.lineTo(-R2, 0);
    ctx.arc(0, 0, R2, Math.PI, 0);
    ctx.lineTo(R2 + 4, low);
    ctx.lineTo(0.7 * r, low);
    ctx.lineTo(0.7 * r, fr);
    ctx.lineTo(-0.7 * r, fr);
    ctx.lineTo(-0.7 * r, low);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(190,205,255,0.45)'; ctx.lineWidth = 0.035 * r;
    for (const k of [-0.9, -0.55, 0.5, 0.88]) polyline(ctx, [[k * r, -0.55 * r], [k * r * 1.05, 0.8 * r]]);
    for (const k of [-0.45, -0.1, 0.25]) polyline(ctx, [[k * r, -0.95 * r], [k * r, fr - 0.02 * r]]);
    return;
  }
  const low = kind === 'long' ? 0.85 * r : 0.5 * r;
  ctx.beginPath();
  ctx.moveTo(-R2, low);
  ctx.lineTo(-R2, 0);
  ctx.arc(0, 0, R2, Math.PI, 0);
  ctx.lineTo(R2, low);
  ctx.quadraticCurveTo(0.84 * r, low + 4, 0.74 * r, low - 6);
  ctx.lineTo(0.72 * r, -0.44 * r);
  ctx.quadraticCurveTo(0, -0.5 * r, -0.72 * r, -0.44 * r);
  ctx.lineTo(-0.74 * r, low - 6);
  ctx.quadraticCurveTo(-0.84 * r, low + 4, -R2, low);
  ctx.closePath(); ctx.fill();
}

function face(ctx, r, p, feat) {
  const turn = (p.turn || 0) * 0.2 * r;
  const lx = p.look[0] * 0.1 * r, ly = p.look[1] * 0.09 * r;
  ctx.fillStyle = ctx.strokeStyle = feat;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    const ex = side * 0.3 * r + turn + lx, ey = -0.06 * r + ly;
    ctx.beginPath();
    ctx.ellipse(ex, ey, 0.085 * r, Math.max(0.012 * r, 0.15 * r * (1 - p.blink)), 0, 0, TAU);
    ctx.fill();
    const inner = side * 0.12 * r + turn, outer = side * 0.44 * r + turn;
    const by = -0.36 * r + ly * 0.4 - (side > 0 ? p.brow1 * 0.1 * r : 0);
    ctx.lineWidth = 0.07 * r;
    ctx.beginPath();
    ctx.moveTo(inner, by - p.worry * 0.13 * r);
    ctx.lineTo(outer, by + p.worry * 0.04 * r);
    ctx.stroke();
  }
  const mx = turn * 1.1 + lx * 0.4, my = 0.4 * r, open = clamp(p.open), mw = 0.19 * r * (1 - 0.1 * open), smile = p.smile;
  ctx.lineWidth = 0.065 * r;
  ctx.beginPath();
  ctx.moveTo(mx - mw, my - smile * 0.03 * r);
  if (open < 0.06) {
    ctx.quadraticCurveTo(mx, my + smile * 0.14 * r, mx + mw, my - smile * 0.03 * r);
    ctx.stroke();
  } else {
    ctx.quadraticCurveTo(mx, my - 0.02 * r + smile * 0.08 * r, mx + mw, my - smile * 0.03 * r);
    ctx.quadraticCurveTo(mx, my + open * 0.34 * r + smile * 0.06 * r, mx - mw, my - smile * 0.03 * r);
    ctx.fill();
  }
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/** HELLO badge face centred at (0, 0) in the current transform; text written on up to progress u. */
function badgeFace(ctx, badge, mono, u = 1) {
  const bw = 96, bh = 66;
  rr(ctx, -bw / 2, -bh / 2, bw, bh, 7); ctx.fillStyle = mono ?? RED; ctx.fill();
  rr(ctx, -bw / 2 + 6, -bh / 2 + 27, bw - 12, bh - 34, 4); ctx.fillStyle = mono ? shade(mono, 0.5) : '#fbfaf7'; ctx.fill();
  ctx.fillStyle = mono ? '#000' : '#fff';
  ctx.textAlign = 'center';
  ctx.font = 'bold 15px Arial';
  ctx.fillText('HELLO', 0, -bh / 2 + 16);
  ctx.font = '6.5px Arial';
  ctx.fillText('my name is', 0, -bh / 2 + 24);
  if (typeof badge === 'string' && badge !== 'blank' && u > 0) {
    const size = Math.min(26, 150 / Math.max(1, badge.length));
    ctx.font = `${size}px Caveat`;
    ctx.fillStyle = ctx.strokeStyle = '#1b1b1f';
    ctx.lineWidth = size * 0.03;
    const glyphs = [...badge], widths = glyphs.map((ch) => ctx.measureText(ch).width), shown = u * glyphs.length;
    let x = -widths.reduce((s, w) => s + w, 0) / 2;
    ctx.textAlign = 'left';
    const base = ctx.globalAlpha;
    glyphs.forEach((ch, i) => {
      if (i < shown) { ctx.globalAlpha = base * Math.min(1, shown - i); ctx.fillText(ch, x, bh / 2 - 9); ctx.strokeText(ch, x, bh / 2 - 9); }
      x += widths[i];
    });
    ctx.globalAlpha = base;
  }
}

function drawBadge(ctx, R, badge, mono, u) {
  const N = R.neck, lift = smooth(R.badgeLift);
  const bh = 66, bx = N[0] + lift * 6, by = N[1] + 92 - lift * 22;
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = mono ?? '#8b8f99';
  polyline(ctx, [[N[0] - 14, N[1] - 4], [bx - 26, by - bh / 2]]);
  polyline(ctx, [[N[0] + 14, N[1] - 4], [bx + 26, by - bh / 2]]);
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(-lift * 0.12 + R.lam * 0.5);
  badgeFace(ctx, badge, mono, u);
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------- cached layers
const LX = -640, LY = -360, LW = 3200, LH = 1800; // world rect of cached set layers
const layers = new Map();
function layer(key, fn, res = 1) {
  let c = layers.get(key);
  if (!c) {
    c = createCanvas(Math.round(LW * res), Math.round(LH * res));
    const g = c.getContext('2d');
    g.scale(res, res);
    g.translate(-LX, -LY);
    fn(g);
    layers.set(key, c);
  }
  return c;
}
const drawLayer = (ctx, c) => ctx.drawImage(c, LX, LY, LW, LH);
const fillWorld = (ctx, color, y0 = -3000, y1 = 4000) => { ctx.fillStyle = color; ctx.fillRect(-4000, y0, 12000, y1 - y0); };

let grainTiles = null;
function grainFinish(ctx, S) {
  if (grainTiles?.[0].width !== W / 2 || grainTiles[0].height !== H / 2) {
    const r = rng(8);
    grainTiles = Array.from({ length: 4 }, () => {
      const g = createCanvas(W / 2, H / 2), gc = g.getContext('2d'), img = gc.createImageData(W / 2, H / 2);
      for (let i = 0; i < img.data.length; i += 4) { const v = r() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
      gc.putImageData(img, 0, 0);
      return g;
    });
  }
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.95);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 0.045; ctx.globalCompositeOperation = 'overlay';
  ctx.drawImage(grainTiles[Math.floor(S * 30) & 3], 0, 0, W, H);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}

// ---------------------------------------------------------------------------------------------- sets
function spotCone(ctx, x, on, k = 1) {
  if (on <= 0) return;
  ctx.save();
  ctx.globalAlpha = 0.07 * on * k;
  const cone = ctx.createLinearGradient(0, -200, 0, FLOOR);
  cone.addColorStop(0, '#fff7e6'); cone.addColorStop(1, 'rgba(255,247,230,0)');
  ctx.fillStyle = cone;
  ctx.beginPath(); ctx.moveTo(x - 70, -300); ctx.lineTo(x + 70, -300); ctx.lineTo(x + 330, FLOOR); ctx.lineTo(x - 330, FLOOR); ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.translate(x, FLOOR);
  ctx.scale(1, 0.16);
  const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, 380);
  pool.addColorStop(0, `rgba(255,245,225,${0.22 * on * k})`); pool.addColorStop(1, 'rgba(255,245,225,0)');
  ctx.fillStyle = pool;
  ctx.beginPath(); ctx.arc(0, 0, 380, 0, TAU); ctx.fill();
  ctx.restore();
}

function stageSet(ctx) {
  fillWorld(ctx, BG);
  const fl = ctx.createLinearGradient(0, HORIZON, 0, H + 300);
  fl.addColorStop(0, '#0c0c0f'); fl.addColorStop(1, '#17171c');
  ctx.fillStyle = fl;
  ctx.fillRect(-4000, HORIZON, 12000, 4000);
}

function windowsGrid(g, x0, y0, w, h, r, lit, cols) {
  const cw = 26, ch = 34;
  for (let y = y0 + 20; y < y0 + h - 30; y += ch) {
    for (let x = x0 + 14; x < x0 + w - 20; x += cw) {
      if (r() > lit) continue;
      g.fillStyle = cols[Math.floor(r() * cols.length)];
      g.globalAlpha = 0.25 + r() * 0.5;
      g.fillRect(x, y, 12, 16);
    }
  }
  g.globalAlpha = 1;
}

const STREET_NEON = [[180, 300, '#b0477a'], [690, 210, '#2f8f9a'], [1430, 260, '#b0477a'], [1880, 330, '#3b6fb0'], [-300, 260, '#2f8f9a'], [2300, 240, '#b0477a']];
function streetLayer(g) {
  const sky = g.createLinearGradient(0, LY, 0, 720);
  sky.addColorStop(0, '#05060a'); sky.addColorStop(1, '#141626');
  g.fillStyle = sky; g.fillRect(LX, LY, LW, 1080);
  const r = rng(49);
  for (let x = LX; x < LX + LW; x += 90 + r() * 120) { // far blocks
    const w = 120 + r() * 160, top = 80 + r() * 300;
    g.fillStyle = '#0d0f17'; g.fillRect(x, top, w, 720 - top);
    windowsGrid(g, x, top, w, 720 - top, r, 0.18, ['#3a4558', '#5e5340', '#2d4a5c']);
  }
  for (let x = LX - 40; x < LX + LW; x += 260 + r() * 160) { // near blocks
    const w = 220 + r() * 160, top = 160 + r() * 220;
    g.fillStyle = '#08090e'; g.fillRect(x, top, w, 760 - top);
    windowsGrid(g, x, top, w, 760 - top, r, 0.1, ['#4a4030', '#2e3d4f']);
  }
  for (const [x, y, c] of STREET_NEON) { // unreadable signs + glow
    const gl = g.createRadialGradient(x, y, 0, x, y, 180);
    gl.addColorStop(0, c + '55'); gl.addColorStop(1, c + '00');
    g.fillStyle = gl; g.fillRect(x - 200, y - 200, 400, 400);
    g.strokeStyle = c; g.lineWidth = 5; g.globalAlpha = 0.75; g.lineCap = 'round';
    for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(x - 50, y - 60 + k * 36); g.lineTo(x - 50 + 30 + r() * 70, y - 60 + k * 36); g.stroke(); }
    g.strokeRect(x - 70, y - 85, 140, 160);
    g.globalAlpha = 1;
  }
  const fl = g.createLinearGradient(0, 760, 0, LY + LH);
  fl.addColorStop(0, '#0b0c13'); fl.addColorStop(1, '#16182a');
  g.fillStyle = fl; g.fillRect(LX, 760, LW, LY + LH - 760);
  g.fillStyle = '#12131c'; g.fillRect(LX, 740, LW, 26); // kerb
  for (const [x, , c] of STREET_NEON) { // wet reflections
    const rf = g.createLinearGradient(0, 770, 0, 1250);
    rf.addColorStop(0, c + '50'); rf.addColorStop(1, c + '00');
    g.fillStyle = rf;
    g.fillRect(x - 55, 770, 110, 480);
  }
  g.strokeStyle = 'rgba(160,170,200,0.06)'; g.lineWidth = 3;
  for (let y = 800; y < 1400; y += 34 + (y - 760) * 0.1) { g.beginPath(); g.moveTo(LX, y); g.lineTo(LX + LW, y); g.stroke(); }
}

function concreteWall(g, base, seed) {
  g.fillStyle = base; g.fillRect(LX, LY, LW, WALL - LY);
  const r = rng(seed);
  for (let i = 0; i < 70; i++) {
    const x = LX + r() * LW, y = LY + r() * (WALL - LY), rad = 60 + r() * 240;
    const st = g.createRadialGradient(x, y, 0, x, y, rad);
    st.addColorStop(0, `rgba(0,0,0,${0.06 + r() * 0.12})`); st.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = st; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 3;
  for (let y = WALL - 190; y > LY; y -= 190) {
    g.beginPath(); g.moveTo(LX, y); g.lineTo(LX + LW, y); g.stroke();
    const off = (Math.round(y / 190) % 2) * 160;
    for (let x = LX + off; x < LX + LW; x += 320) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 190); g.stroke(); }
  }
}

function basementLayer(g) {
  concreteWall(g, '#1f1c19', 77);
  g.strokeStyle = '#121110'; g.lineCap = 'round';
  for (const [y, w] of [[60, 26], [104, 16]]) { g.lineWidth = w; g.beginPath(); g.moveTo(LX, y); g.lineTo(LX + LW, y); g.stroke(); }
  const fl = g.createLinearGradient(0, WALL, 0, LY + LH);
  fl.addColorStop(0, '#171512'); fl.addColorStop(1, '#221f1b');
  g.fillStyle = fl; g.fillRect(LX, WALL, LW, LY + LH - WALL);
  g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(LX, WALL - 6, LW, 10);
  const r = rng(5);
  for (let i = 0; i < 26; i++) { // floor stains
    const x = LX + r() * LW, y = WALL + 60 + r() * 600, rx = 60 + r() * 200;
    g.save(); g.translate(x, y); g.scale(1, 0.25);
    const st = g.createRadialGradient(0, 0, 0, 0, 0, rx);
    st.addColorStop(0, 'rgba(0,0,0,0.25)'); st.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = st; g.beginPath(); g.arc(0, 0, rx, 0, TAU); g.fill(); g.restore();
  }
}

function cityView(g, x0, y0, w, h, seed) {
  const sky = g.createLinearGradient(0, y0, 0, y0 + h);
  sky.addColorStop(0, '#0a1120'); sky.addColorStop(1, '#1d2740');
  g.fillStyle = sky; g.fillRect(x0, y0, w, h);
  const r = rng(seed);
  for (let x = x0 - 20; x < x0 + w; x += 40 + r() * 70) {
    const bw = 40 + r() * 80, top = y0 + h * (0.35 + r() * 0.4);
    g.fillStyle = '#0b0f19'; g.fillRect(x, top, bw, y0 + h - top);
    for (let k = 0; k < 14; k++) {
      if (r() > 0.5) continue;
      g.fillStyle = r() > 0.6 ? 'rgba(255,214,150,0.7)' : 'rgba(170,200,255,0.5)';
      g.fillRect(x + 6 + r() * (bw - 14), top + 10 + r() * (y0 + h - top - 16), 4, 5);
    }
  }
  for (let i = 0; i < 40; i++) { // bokeh
    const x = x0 + r() * w, y = y0 + h * (0.55 + r() * 0.45), rad = 4 + r() * 12;
    const b = g.createRadialGradient(x, y, 0, x, y, rad);
    const c = r() > 0.5 ? '255,200,140' : '150,190,255';
    b.addColorStop(0, `rgba(${c},0.45)`); b.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = b; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
}

function windowFrame(g, cx, cy, w, h, seed) {
  const x0 = cx - w / 2, y0 = cy - h / 2;
  g.save();
  g.beginPath(); g.rect(x0, y0, w, h); g.clip();
  cityView(g, x0, y0, w, h, seed);
  g.restore();
  g.strokeStyle = '#2a2b31'; g.lineWidth = 16; g.strokeRect(x0, y0, w, h);
  g.lineWidth = 9;
  g.beginPath(); g.moveTo(cx, y0); g.lineTo(cx, y0 + h); g.moveTo(x0, cy - h * 0.1); g.lineTo(x0 + w, cy - h * 0.1); g.stroke();
  g.fillStyle = '#25262c'; g.fillRect(x0 - 24, y0 + h + 6, w + 48, 16);
}

function apartmentLayer(g) {
  g.fillStyle = '#16171c'; g.fillRect(LX, LY, LW, WALL - LY);
  windowFrame(g, 1360, 440, 560, 520, 31);
  g.fillStyle = '#1c1d22'; g.fillRect(1180, 740 - 40, 360, 6); // radiator line
  g.strokeStyle = '#202126'; g.lineWidth = 6;
  for (let x = 1190; x < 1530; x += 22) { g.beginPath(); g.moveTo(x, 640); g.lineTo(x, 705); g.stroke(); }
  const fl = g.createLinearGradient(0, WALL, 0, LY + LH);
  fl.addColorStop(0, '#111114'); fl.addColorStop(1, '#1a1a1f');
  g.fillStyle = fl; g.fillRect(LX, WALL, LW, LY + LH - WALL);
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2;
  for (let y = WALL + 30; y < LY + LH; y += 30 + (y - WALL) * 0.12) { g.beginPath(); g.moveTo(LX, y); g.lineTo(LX + LW, y); g.stroke(); }
  g.fillStyle = '#0d0d10'; g.fillRect(LX, WALL - 10, LW, 14);
  g.globalAlpha = 0.09; g.fillStyle = '#9fb8e8'; // cold spill on the floor
  g.beginPath(); g.moveTo(1080, WALL); g.lineTo(1640, WALL); g.lineTo(1500, 1300); g.lineTo(720, 1300); g.closePath(); g.fill();
  g.globalAlpha = 1;
}

// Snow (Blade Runner 2049 ending): step k (1..) has its top at y = 905 - 50k in both views. Side view: steps rise to the
// right, step k starts at x = 830 + 105 (k - 1) and runs off to the right. Front view: 10 steps across x ≈ 470..1450.
const STEP_RISE = 50, SIDE_X0 = 830, SIDE_DX = 105;
const stepTop = (k) => FLOOR - STEP_RISE * k;
// side view: the treads (from each step's lit block end to the next one), what a reclining head comes to rest on
const SNOW_REST = Array.from({ length: 16 }, (_, i) => [SIDE_X0 + i * SIDE_DX - 26, SIDE_X0 + (i + 1) * SIDE_DX - 26, stepTop(i + 1) - 4]);
const SNOW = { fog: '#b4bfbb', sky: '#97a5a1', ground: '#dbe2df', near: '#e6ebe9', riser: '#9ba7a3', riserDark: '#8a9692', tread: '#e5eae8', wall: '#7a8783', wallEnd: '#95a29e', rail: '#4f5956' };
function snowGround(g, horizon) {
  const sky = g.createLinearGradient(0, LY, 0, horizon);
  sky.addColorStop(0, SNOW.sky); sky.addColorStop(1, SNOW.fog);
  g.fillStyle = sky; g.fillRect(LX, LY, LW, horizon - LY);
  const gr = g.createLinearGradient(0, horizon, 0, LY + LH);
  gr.addColorStop(0, '#cdd6d2'); gr.addColorStop(0.35, SNOW.ground); gr.addColorStop(1, SNOW.near);
  g.fillStyle = gr; g.fillRect(LX, horizon, LW, LY + LH - horizon);
  const r = rng(91); // soft drifts
  for (let i = 0; i < 40; i++) {
    const x = LX + r() * LW, y = horizon + 40 + r() * (LY + LH - horizon), rx = 80 + r() * 260;
    g.save(); g.translate(x, y); g.scale(1, 0.12);
    const d = g.createRadialGradient(0, 0, 0, 0, 0, rx);
    d.addColorStop(0, `rgba(${r() > 0.5 ? '255,255,255' : '150,165,160'},0.18)`); d.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = d; g.beginPath(); g.arc(0, 0, rx, 0, TAU); g.fill(); g.restore();
  }
}
function railing(g, pts, h) { // rails along a polyline of top points, posts down to the wall top
  g.strokeStyle = SNOW.rail; g.lineCap = 'round';
  g.lineWidth = 7; polyline(g, pts.map(([x, y]) => [x, y - h]));
  g.lineWidth = 5; polyline(g, pts.map(([x, y]) => [x, y - h * 0.55]));
  g.lineWidth = 6;
  const [a, b] = [pts[0], pts[pts.length - 1]], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 170));
  for (let i = 0; i <= n; i++) { const x = lerp(a[0], b[0], i / n), y = lerp(a[1], b[1], i / n); polyline(g, [[x, y], [x, y - h]]); }
  g.strokeStyle = 'rgba(240,244,242,0.85)'; g.lineWidth = 3; // snow along the top rail
  polyline(g, pts.map(([x, y]) => [x, y - h - 4]));
}
function snowSideLayer(g) {
  const horizon = 560;
  snowGround(g, horizon);
  // foggy concrete building behind, very low contrast
  g.fillStyle = 'rgba(120,136,131,0.35)';
  g.fillRect(-300, 40, 900, horizon - 40); g.fillRect(1500, -200, 1200, horizon + 200);
  g.fillStyle = 'rgba(120,136,131,0.25)';
  for (const x of [-120, 140, 400, 1620, 1900, 2200]) g.fillRect(x, -360, 70, horizon + 360);
  g.fillStyle = 'rgba(140,155,150,0.5)'; g.fillRect(LX, horizon - 26, 1200, 26); // low wall on the horizon
  g.fillStyle = 'rgba(235,240,238,0.6)'; g.fillRect(LX, horizon - 30, 1200, 5);
  // side wall behind the steps, its top parallel to the stair slope, railing on top; its end stands in the snow left of
  // the steps (the film's side wide shot: the bent rail end a third into the frame)
  const slope = -STEP_RISE / SIDE_DX, wx = 380, wTop = 665, wBase = 800, x2 = LX + LW;
  const topAt = (x) => wTop + (x - wx) * slope;
  g.fillStyle = SNOW.wall;
  fillPoly(g, [[wx, wTop], [x2, topAt(x2)], [x2, wBase], [wx, wBase]]);
  g.fillStyle = SNOW.wallEnd; fillPoly(g, [[wx - 34, wTop + 10], [wx, wTop], [wx, wBase], [wx - 34, wBase + 6]]);
  g.fillStyle = SNOW.tread; fillPoly(g, [[wx - 34, wTop + 4], [wx, wTop - 8], [x2, topAt(x2) - 8], [x2, topAt(x2) + 4], [wx, wTop + 4]]);
  const rx0 = wx + 40;
  railing(g, [[rx0, topAt(rx0)], [x2, topAt(x2)]], 92);
  g.strokeStyle = SNOW.rail; g.lineWidth = 7; // the rail's bent end
  polyline(g, [[rx0, topAt(rx0) - 92], [rx0 - 22, topAt(rx0) - 86], [rx0 - 22, topAt(rx0) - 10]]);
  // steps: each a block from its top down to the ground, upper ones first
  for (let k = 16; k >= 1; k--) {
    const top = stepTop(k), x0 = SIDE_X0 + (k - 1) * SIDE_DX;
    const rs = g.createLinearGradient(0, top, 0, top + STEP_RISE);
    rs.addColorStop(0, SNOW.riser); rs.addColorStop(1, SNOW.riserDark);
    g.fillStyle = rs; g.fillRect(x0, top + 12, x2 - x0, FLOOR - top - 12);
    g.fillStyle = '#a4afab'; fillPoly(g, [[x0 - 26, top + 6], [x0, top + 12], [x0, FLOOR], [x0 - 26, FLOOR]]); // block end, lit
    g.fillStyle = SNOW.tread; fillPoly(g, [[x0 - 26, top + 2], [x0 + 4, top - 6], [x2, top - 6], [x2, top + 12], [x0, top + 12]]);
    g.fillStyle = 'rgba(70,82,78,0.25)'; g.fillRect(x0, top + 12, x2 - x0, 4);
  }
}
function snowFrontLayer(g) {
  const horizon = 640;
  snowGround(g, horizon);
  // building wall behind the stairs, panels + two dark doorways
  g.fillStyle = '#8c9995'; g.fillRect(LX, LY, LW, horizon - LY);
  g.strokeStyle = 'rgba(70,82,78,0.35)'; g.lineWidth = 3;
  for (let x = LX; x < LX + LW; x += 190) polyline(g, [[x, LY], [x, horizon]]);
  polyline(g, [[LX, 120], [LX + LW, 120]]);
  g.fillStyle = '#4c5755'; g.fillRect(700, 130, 200, stepTop(10) - 130); g.fillRect(1030, 130, 200, stepTop(10) - 130);
  g.fillStyle = 'rgba(180,192,188,0.35)'; g.fillRect(LX, LY, LW, horizon - LY); // fog
  g.fillStyle = SNOW.ground; g.fillRect(LX, horizon, LW, 8);
  // stairs: 10 steps, slightly narrower toward the top
  const L = (k) => lerp(470, 540, k / 10), R = (k) => lerp(1450, 1380, k / 10);
  for (let k = 10; k >= 1; k--) {
    const top = stepTop(k);
    g.fillStyle = SNOW.riser; g.fillRect(L(k), top + 12, R(k) - L(k), STEP_RISE - 12);
    g.fillStyle = SNOW.tread; g.fillRect(L(k), top - 4, R(k) - L(k), 16);
    g.fillStyle = 'rgba(70,82,78,0.25)'; g.fillRect(L(k), top + 12, R(k) - L(k), 4);
  }
  // side walls: front end face + the sloping top with a railing (front low, back high)
  for (const sd of [-1, 1]) {
    const inner = sd < 0 ? 470 : 1450, outer = inner + sd * 130, backIn = sd < 0 ? 540 : 1380;
    g.fillStyle = SNOW.wall;
    fillPoly(g, [[inner, 640], [backIn, stepTop(10) - 60], [backIn, stepTop(10)], [inner, FLOOR]]);
    g.fillStyle = SNOW.wallEnd; fillPoly(g, [[outer, 650], [inner, 640], [inner, FLOOR], [outer, FLOOR]]);
    g.fillStyle = SNOW.tread; fillPoly(g, [[outer, 644], [inner, 634], [backIn, stepTop(10) - 66], [backIn, stepTop(10) - 56], [inner, 646], [outer, 656]]);
    railing(g, [[lerp(inner, backIn, 0.08), lerp(640, stepTop(10) - 60, 0.08)], [backIn, stepTop(10) - 60]], 80);
  }
}
function bridgeLayer(g) {
  const bg = g.createLinearGradient(0, LY, 0, LY + LH);
  bg.addColorStop(0, '#13041a'); bg.addColorStop(0.5, '#34103a'); bg.addColorStop(1, '#1c0619');
  g.fillStyle = bg; g.fillRect(LX, LY, LW, LH);
  for (const [x, y, r, c] of [[200, 380, 1000, 'rgba(255,60,190,0.32)'], [1500, 560, 700, 'rgba(255,40,90,0.12)'], [2100, 300, 600, 'rgba(120,60,255,0.1)']]) {
    const h = g.createRadialGradient(x, y, 0, x, y, r);
    h.addColorStop(0, c); h.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = h; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  const r = rng(23);
  for (const [x, w, a] of [[1040, 90, 0.85], [1330, 140, 0.9], [1700, 70, 0.6], [1960, 120, 0.75], [2300, 60, 0.5]]) { // pylons in the haze
    g.fillStyle = `rgba(10,2,14,${a})`; g.fillRect(x, LY, w, 900 - LY);
    g.fillRect(x - 160, 260 + r() * 80, w + 320, 18);
  }
  for (let i = 0; i < 26; i++) { // far lights
    const x = 1200 + r() * 1300, y = 680 + r() * 140, rad = 3 + r() * 9, c = r() > 0.6 ? '255,90,110' : '255,225,235';
    const b = g.createRadialGradient(x, y, 0, x, y, rad * 3);
    b.addColorStop(0, `rgba(${c},0.8)`); b.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = b; g.fillRect(x - rad * 3, y - rad * 3, rad * 6, rad * 6);
  }
  // walkway deck: top surface + front edge, void below
  g.fillStyle = '#22091f'; g.fillRect(560, 885, LX + LW - 560, 45);
  g.fillStyle = 'rgba(200,70,170,0.45)'; g.fillRect(560, 885, LX + LW - 560, 3);
  g.fillStyle = '#0d030d'; g.fillRect(560, 930, LX + LW - 560, 34);
}
function bridgeFront(g) { // railing in front of the walkway, and its run toward the camera on the left
  g.strokeStyle = '#0a0209'; g.lineCap = 'round';
  g.lineWidth = 8; polyline(g, [[180, 1250], [600, 815], [LX + LW, 815]]);
  g.lineWidth = 5; polyline(g, [[230, 1300], [600, 872], [LX + LW, 872]]);
  g.lineWidth = 6;
  for (let x = 640; x < LX + LW; x += 120) polyline(g, [[x, 815], [x, 930]]);
  for (let k = 1; k < 5; k++) { const x = lerp(600, 180, k / 4.5), y = lerp(815, 1250, k / 4.5); polyline(g, [[x, y], [x, y + 130 + k * 30]]); }
  g.strokeStyle = 'rgba(255,90,200,0.35)'; g.lineWidth = 2; polyline(g, [[180, 1246], [600, 811], [LX + LW, 811]]);
}

function bathroomLayer(g) {
  g.fillStyle = '#1b2120'; g.fillRect(LX, LY, LW, WALL - LY);
  g.strokeStyle = '#131817'; g.lineWidth = 3;
  for (let y = WALL; y > LY; y -= 60) { g.beginPath(); g.moveTo(LX, y); g.lineTo(LX + LW, y); g.stroke(); }
  for (let x = LX; x < LX + LW; x += 60) { g.beginPath(); g.moveTo(x, LY); g.lineTo(x, WALL); g.stroke(); }
  mirrorPane(g, 960, 415, 400, 370);
  g.fillStyle = '#d9e4dc'; g.fillRect(800, 196, 320, 10);
  const lg = g.createRadialGradient(960, 200, 0, 960, 200, 420);
  lg.addColorStop(0, 'rgba(220,235,225,0.14)'); lg.addColorStop(1, 'rgba(220,235,225,0)');
  g.fillStyle = lg; g.fillRect(540, -220, 840, 840);
  const fl = g.createLinearGradient(0, WALL, 0, LY + LH);
  fl.addColorStop(0, '#151918'); fl.addColorStop(1, '#1e2322');
  g.fillStyle = fl; g.fillRect(LX, WALL, LW, LY + LH - WALL);
  for (let y = WALL, k = 0; y < LY + LH; k++) {
    const h = 26 + (y - WALL) * 0.14;
    for (let x = LX + (k % 2) * 70, j = 0; x < LX + LW; x += 140, j++) { g.fillStyle = 'rgba(255,255,255,0.025)'; g.fillRect(x, y, 70, h); }
    y += h;
  }
}
function bathroomFront(g) {
  g.fillStyle = '#c9cfcc';
  rr(g, 800, 690, 320, 46, 14); g.fill();
  g.fillStyle = '#9aa19e'; g.fillRect(800, 726, 320, 10);
  g.fillStyle = '#b3bab7'; g.beginPath(); g.moveTo(915, 736); g.lineTo(1005, 736); g.lineTo(990, FLOOR + 10); g.lineTo(930, FLOOR + 10); g.closePath(); g.fill();
  g.fillStyle = '#7d8481'; g.fillRect(948, 664, 24, 28);
}

function officeLayer(g) {
  g.fillStyle = '#14161c'; g.fillRect(LX, LY, LW, WALL - LY);
  g.fillStyle = '#1b1e26'; g.fillRect(120, 140, 520, 430); // blinds
  for (let y = 150; y < 570; y += 18) { g.fillStyle = `rgba(170,190,220,${0.1 + 0.06 * Math.sin(y)})`; g.fillRect(126, y, 508, 9); }
  g.strokeStyle = '#2a2d36'; g.lineWidth = 10; g.strokeRect(120, 140, 520, 430);
  const fl = g.createLinearGradient(0, WALL, 0, LY + LH);
  fl.addColorStop(0, '#101116'); fl.addColorStop(1, '#17181f');
  g.fillStyle = fl; g.fillRect(LX, WALL, LW, LY + LH - WALL);
  g.fillStyle = '#0b0c10'; g.fillRect(LX, WALL - 8, LW, 12);
}
function officeFront(g) {
  // monitor (back side, facing the actor) + glow
  const gl = g.createRadialGradient(1170, 560, 20, 1170, 560, 300);
  gl.addColorStop(0, 'rgba(150,180,215,0.22)'); gl.addColorStop(1, 'rgba(150,180,215,0)');
  g.fillStyle = gl; g.fillRect(860, 260, 620, 600);
  g.fillStyle = '#23252c'; rr(g, 1040, 470, 260, 170, 8); g.fill();
  g.fillStyle = '#1a1b20'; g.fillRect(1155, 640, 30, 50);
  g.fillStyle = '#26272e'; g.fillRect(560, 690, 800, 22);
  g.fillStyle = '#1b1c22'; g.fillRect(580, 712, 760, FLOOR - 712 + 30);
  g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(560, 690, 800, 3);
}

function voidSet(ctx) {
  fillWorld(ctx, '#0b0b0e');
  const g = ctx.createRadialGradient(960, 540, 0, 960, 540, 900);
  g.addColorStop(0, 'rgba(40,40,48,0.5)'); g.addColorStop(1, 'rgba(40,40,48,0)');
  ctx.fillStyle = g; ctx.fillRect(-640, -360, 3200, 1800);
}

const SET = {
  stage: { bg: BG, back: stageSet },
  street: { bg: '#08090e', back: (c) => { fillWorld(c, '#05060a'); fillWorld(c, '#16182a', LY + LH); drawLayer(c, layer('street', streetLayer)); }, reflect: true },
  basement: { bg: '#1f1c19', back: (c) => { fillWorld(c, '#1f1c19'); fillWorld(c, '#221f1b', LY + LH); drawLayer(c, layer('basement', basementLayer)); } },
  apartment: { bg: '#16171c', back: (c) => { fillWorld(c, '#16171c'); fillWorld(c, '#1a1a1f', LY + LH); drawLayer(c, layer('apartment', apartmentLayer)); } },
  snow: {
    bg: SNOW.fog, outline: '#56625f',
    back: (c, p) => {
      const view = p.view ?? 'side';
      fillWorld(c, SNOW.sky); fillWorld(c, SNOW.near, LY + LH);
      drawLayer(c, layer(`snow-${view}`, view === 'front' ? snowFrontLayer : snowSideLayer));
    },
    haze: 'rgba(190,202,198,0.10)',
  },
  bathroom: { bg: '#1b2120', back: (c) => { fillWorld(c, '#1b2120'); fillWorld(c, '#1e2322', LY + LH); drawLayer(c, layer('bathroom', bathroomLayer)); }, front: bathroomFront },
  office: { bg: '#14161c', back: (c) => { fillWorld(c, '#14161c'); fillWorld(c, '#17181f', LY + LH); drawLayer(c, layer('office', officeLayer)); }, front: officeFront },
  void: { bg: '#0b0b0e', back: voidSet },
  bridge: {
    bg: '#1c0619', back: (c) => { fillWorld(c, '#13041a'); fillWorld(c, '#1c0619', LY + LH); drawLayer(c, layer('bridge', bridgeLayer)); },
    front: bridgeFront, haze: 'rgba(110,20,95,0.14)',
  },
  ...SETS_09,
};

// ---------------------------------------------------------------------------------------------- lighting passes (after actors)
function bulb(ctx, x, y, on, cord = true) {
  if (cord) { ctx.strokeStyle = '#0d0c0b'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, -900); ctx.lineTo(x, y - 18); ctx.stroke(); }
  ctx.fillStyle = '#2a2622'; ctx.fillRect(x - 8, y - 22, 16, 12);
  const gl = ctx.createRadialGradient(x, y, 0, x, y, 150);
  gl.addColorStop(0, `rgba(255,214,150,${0.55 * on})`); gl.addColorStop(1, 'rgba(255,214,150,0)');
  ctx.fillStyle = gl; ctx.fillRect(x - 150, y - 150, 300, 300);
  ctx.fillStyle = on > 0.2 ? `rgba(255,236,200,${0.6 + 0.4 * on})` : '#5a5248';
  ctx.beginPath(); ctx.ellipse(x, y, 14, 18, 0, 0, TAU); ctx.fill();
}
function falloff(ctx, x, y, on, r0, r1, dark) {
  const g = ctx.createRadialGradient(x, y, r0, x, y, r1);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${dark})`);
  ctx.fillStyle = g; ctx.fillRect(-4000, -3000, 12000, 8000);
  if (on < 1) { ctx.fillStyle = `rgba(0,0,0,${(1 - on) * 0.55})`; ctx.fillRect(-4000, -3000, 12000, 8000); }
}

// ---------------------------------------------------------------------------------------------- crowd
const crowdCache = new Map();
const FRONT_SC = 0.72 / 1.7; // front-row scale: crowd.walk dx is in front-row px, back rows drift less
const crowdDists = new WeakMap();
/** crowd.walk at S: dx (front-row px), stride (0 | 0.5 | 1), dir and one of 8 stride phase steps. */
function crowdDrift(c, S) {
  const K = c.walk;
  if (!K?.length) return { dx: 0, walk: 0, dir: 1, ph: 0 };
  const t0 = K[0][0], t1 = K[K.length - 1][0], n = Math.max(1, Math.ceil((t1 - t0) * 60));
  let dist = crowdDists.get(c);
  if (!dist) {
    dist = new Float32Array(n + 1);
    for (let i = 1, px = keyVal(K, t0); i <= n; i++) { const x = keyVal(K, t0 + ((t1 - t0) * i) / n); dist[i] = dist[i - 1] + Math.abs(x - px); px = x; }
    crowdDists.set(c, dist);
  }
  const dx = keyVal(K, S), v = (dx - keyVal(K, S - 1 / 30)) * 30, walk = Math.round(clamp(Math.abs(v) / 140) * 2) / 2;
  const d = dist[clamp(Math.round(((S - t0) / Math.max(1e-6, t1 - t0)) * n), 0, n)];
  return { dx, walk, dir: walk ? Math.sign(v) : 1, ph: walk ? Math.floor(((d / (FRONT_SC * 58)) % TAU) / TAU * 8) & 7 : 0 };
}
function crowdRow(c, r, rows, state, bgc, res) {
  const key = `${c.costume}|${c.hair}|${c.hole}|${c.badge}|${c.hold}|${c.spots}|${rows}|${r}|${bgc}|${res}|${state.turnX}|${state.turnW}|${state.chant}|${state.walk}|${state.dir}|${state.ph}`;
  let e = crowdCache.get(key);
  if (e) return e;
  const z = 1.7 + r * 0.5, sc = 0.72 / z, y = HORIZON + (FLOOR - HORIZON) * (0.7 / z);
  const fade = clamp(1 - Math.pow(sc / 0.42, 0.8)), g = Math.round(lerp(150, 26, fade));
  const top = y - (c.spots ? 1000 : 640) * sc - 16, bottom = y + 16, x0 = -900, x1 = 2820;
  const cv = createCanvas(Math.ceil((x1 - x0) * res), Math.ceil((bottom - top) * res));
  const cx = cv.getContext('2d');
  cx.scale(res, res); cx.translate(-x0, -top);
  const step = 165 * sc * (c.spots ? 1.5 : 1), off = (r % 2) * step / 2, color = `rgb(${g},${g},${g + 4})`;
  for (let x = x0 + 120 + off, i = 0; x < x1 - 120; x += step, i++) {
    if (c.hole != null && r < 2 && Math.abs(x - c.hole) < 150) continue;
    const turn = state.turnW * clamp((state.turnX - x) / 500, -1, 1);
    const up = state.chant;
    if (c.spots) { // a faint spotlight of its own: narrow cone from above + pool
      const k = 1 - fade * 0.7;
      const cone = cx.createLinearGradient(0, top, 0, y);
      cone.addColorStop(0, `rgba(255,247,230,${0.07 * k})`); cone.addColorStop(1, 'rgba(255,247,230,0)');
      cx.fillStyle = cone;
      cx.beginPath(); cx.moveTo(x - 18 * sc, top); cx.lineTo(x + 18 * sc, top); cx.lineTo(x + 120 * sc, y); cx.lineTo(x - 120 * sc, y); cx.fill();
      cx.save(); cx.translate(x, y); cx.scale(1, 0.18);
      const pool = cx.createRadialGradient(0, 0, 0, 0, 0, 150 * sc);
      pool.addColorStop(0, `rgba(255,245,225,${0.22 * k})`); pool.addColorStop(1, 'rgba(255,245,225,0)');
      cx.fillStyle = pool; cx.beginPath(); cx.arc(0, 0, 150 * sc, 0, TAU); cx.fill(); cx.restore();
    }
    const P = {
      x, y, s: sc, dir: state.dir, walk: state.walk, phase: (state.ph / 8) * TAU, turn, look: [turn * 0.8, 0], worry: 0, smile: up > 0 ? -0.2 : 0, brow1: 0,
      open: up * 0.8, lean: 0, tilt: turn * 0.06, sit: 0, lie: 0, kneel: 0, recline: 0, seat: null, feet: null, finger: false,
      breath: 0, blink: 0, S: 0, costume: c.costume ?? null,
      armL: c.hold ? { from: 'down', to: 'up', u: up } : { from: 'down', to: 'down', u: 0 },
      armR: c.hold ? { from: 'hold', to: 'hold', u: 0 } : { from: 'down', to: 'up', u: up },
    };
    const R = rig(P);
    drawFigure(cx, R, { color, outline: bgc, face: sc > 0.12, costume: c.costume ?? null, hair: c.hair ?? null, shirtK: 0.35 + 0.65 * (g / 150), badge: c.badge ?? false });
    if (c.hold) drawItem(cx, { kind: c.hold, s: sc, held: true }, 0, R.toW(R.arms[1][2]));
  }
  e = { cv, x0, top, w: x1 - x0, h: bottom - top, sc };
  if (crowdCache.size > 80) crowdCache.delete(crowdCache.keys().next().value);
  crowdCache.set(key, e);
  return e;
}
function drawCrowd(ctx, c, S, bgc, res) {
  const rows = c.rows ?? 9, [a, b] = c.appear ?? [-1, -1];
  let turnX = 960, turnW = 0;
  if (c.turnTo?.length) {
    let prev = null;
    for (const [t, x] of c.turnTo) if (t <= S) prev = [t, x];
    if (prev) {
      const before = c.turnTo[c.turnTo.indexOf(c.turnTo.find((k) => k[0] === prev[0])) - 1];
      const w = smooth((S - prev[0]) / 0.5);
      if (prev[1] == null) { turnW = Math.round((1 - w) * 5) / 5; turnX = before?.[1] ?? 960; } else { turnW = Math.round(w * 5) / 5; turnX = Math.round(prev[1] / 80) * 80; }
    }
  }
  let chant = 0;
  for (const [s0, s1] of c.chant ?? []) {
    const env = smooth((S - s0) / 0.3) * smooth((s1 - S) / 0.3);
    chant = Math.max(chant, env * (0.5 + 0.5 * Math.max(0, Math.sin((S - s0) * TAU * 1.6))));
  }
  chant = Math.round(chant * 4) / 4;
  const breath = Math.sin(S * 2.1) * 2.5, drift = crowdDrift(c, S);
  for (let r = rows - 1; r >= 0; r--) {
    const appear = smooth((S - (a + (b - a) * (r / rows) * 0.85)) / 0.45);
    if (appear <= 0) continue;
    const e = crowdRow(c, r, rows, { turnX, turnW, chant, walk: drift.walk, dir: drift.dir, ph: drift.ph }, bgc, res);
    ctx.globalAlpha = appear * (c.dim ?? 1);
    ctx.drawImage(e.cv, e.x0 + (drift.dx * e.sc) / FRONT_SC, e.top + breath * e.sc, e.w, e.h);
  }
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------------------------------------- items
function drawItem(ctx, it, S, at) {
  const s = it.s ?? 1, [x, y] = at;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.lineCap = ctx.lineJoin = 'round';
  switch (it.kind) {
    case 'phone': {
      const gl = ctx.createRadialGradient(0, -8, 0, 0, -8, 90);
      gl.addColorStop(0, 'rgba(190,215,255,0.28)'); gl.addColorStop(1, 'rgba(190,215,255,0)');
      ctx.fillStyle = gl; ctx.fillRect(-90, -98, 180, 180);
      ctx.fillStyle = '#16171b'; rr(ctx, -15, -34, 30, 54, 5); ctx.fill();
      ctx.fillStyle = '#c9dcf5'; rr(ctx, -11, -29, 22, 43, 3); ctx.fill();
      break;
    }
    case 'ringLight': {
      ctx.strokeStyle = '#2b2c31'; ctx.lineWidth = 6;
      polyline(ctx, [[0, -560], [0, -40]]); polyline(ctx, [[-70, 0], [0, -40], [70, 0]]); polyline(ctx, [[0, -40], [0, 0]]);
      const gl = ctx.createRadialGradient(0, -640, 40, 0, -640, 220);
      gl.addColorStop(0, 'rgba(255,248,232,0.35)'); gl.addColorStop(1, 'rgba(255,248,232,0)');
      ctx.fillStyle = gl; ctx.fillRect(-220, -860, 440, 440);
      ctx.strokeStyle = '#fff8e8'; ctx.lineWidth = 16;
      ctx.beginPath(); ctx.arc(0, -640, 78, 0, TAU); ctx.stroke();
      ctx.fillStyle = '#16171b'; rr(ctx, -12, -660, 24, 42, 4); ctx.fill();
      break;
    }
    case 'camera': {
      ctx.strokeStyle = '#4a4c54'; ctx.lineWidth = 6;
      polyline(ctx, [[-80, 0], [0, -330], [80, 0]]); polyline(ctx, [[0, -330], [0, 0]]);
      ctx.fillStyle = '#34363d'; rr(ctx, -70, -420, 140, 86, 10); ctx.fill();
      ctx.fillStyle = '#2c2d33'; ctx.beginPath(); ctx.arc(it.face === -1 ? -70 : 70, -377, 30, 0, TAU); ctx.fill();
      ctx.fillStyle = '#0d0d10'; ctx.beginPath(); ctx.arc(it.face === -1 ? -70 : 70, -377, 18, 0, TAU); ctx.fill();
      if (Math.floor(S * 1.25) % 2 === 0) {
        ctx.fillStyle = RED; ctx.beginPath(); ctx.arc(-44, -398, 8, 0, TAU); ctx.fill();
        const gl = ctx.createRadialGradient(-44, -398, 0, -44, -398, 30);
        gl.addColorStop(0, 'rgba(224,52,42,0.5)'); gl.addColorStop(1, 'rgba(224,52,42,0)');
        ctx.fillStyle = gl; ctx.fillRect(-74, -428, 60, 60);
      }
      break;
    }
    case 'mirror': mirrorPane(ctx, 0, 0, it.w ?? 300, it.h ?? 420); break;
    case 'bulb': bulb(ctx, 0, 0, it.light ?? 1); break;
    case 'horse': {
      if (it.on || it.held) ctx.translate(-4, 38); // gripped by the body
      ctx.fillStyle = '#8a5a34'; ctx.strokeStyle = '#5c3a20'; ctx.lineWidth = 2;
      rr(ctx, -26, -46, 52, 18, 7); ctx.fill(); ctx.stroke();
      ctx.lineWidth = 7; ctx.strokeStyle = '#8a5a34';
      for (const lx of [-20, -10, 10, 20]) polyline(ctx, [[lx, -32], [lx * 1.1, 0]]);
      polyline(ctx, [[18, -44], [28, -66]]);
      ctx.fillStyle = '#8a5a34'; rr(ctx, 20, -78, 26, 14, 5); ctx.fill();
      ctx.strokeStyle = '#5c3a20'; ctx.lineWidth = 4; polyline(ctx, [[-26, -42], [-36, -28]]);
      break;
    }
    case 'steps': {
      const n = it.n ?? 4;
      for (let k = n; k >= 1; k--) {
        ctx.fillStyle = '#3d434c'; ctx.fillRect(-260, -k * 50, 520, 50);
        ctx.fillStyle = '#9aa2ac'; ctx.fillRect(-260, -k * 50 - 10, 520, 12);
      }
      break;
    }
    case 'window':
      if (it.view === 'sky') windowSky(ctx, it, S);
      else windowFrame(ctx, 0, 0, it.w ?? 420, it.h ?? 420, 77);
      break;
    case 'neon': {
      const color = it.color ?? '#ff5fb4', text = it.text ?? 'OPEN';
      const on = 0.85 + 0.15 * Math.sin(S * 37 + x) * (hash(Math.floor(S * 8), x | 0) > 0.9 ? 1 : 0);
      ctx.font = `${it.size ?? 90}px Caveat`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.globalAlpha = on;
      ctx.shadowColor = color; ctx.shadowBlur = 30;
      ctx.strokeStyle = color; ctx.lineWidth = 6; ctx.strokeText(text, 0, 0);
      ctx.shadowBlur = 0; ctx.fillStyle = '#fff0f8'; ctx.lineWidth = 2; ctx.strokeStyle = '#fff0f8'; ctx.strokeText(text, 0, 0);
      break;
    }
    case 'screen': {
      const w = it.w ?? 420, h = it.h ?? 260;
      const gl = ctx.createRadialGradient(0, 0, 0, 0, 0, w);
      gl.addColorStop(0, 'rgba(160,190,230,0.18)'); gl.addColorStop(1, 'rgba(160,190,230,0)');
      ctx.fillStyle = gl; ctx.fillRect(-w, -w, 2 * w, 2 * w);
      ctx.fillStyle = '#1b1c22'; rr(ctx, -w / 2 - 12, -h / 2 - 12, w + 24, h + 24, 10); ctx.fill();
      ctx.fillStyle = '#c9d8ea'; ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.fillStyle = '#1b2230'; ctx.font = `600 ${Math.round(h / 7)}px Inter`; ctx.textAlign = 'left';
      (it.lines ?? []).forEach((l, i) => ctx.fillText(l, -w / 2 + 22, -h / 2 + (i + 1.4) * (h / 5.5)));
      break;
    }
    case 'megaphone': {
      const d = it.dir ?? 1;
      ctx.scale(d, 1);
      ctx.fillStyle = '#d8d4cb';
      ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(70, -34); ctx.lineTo(70, 34); ctx.lineTo(0, 12); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#2a2a2f'; ctx.fillRect(-14, -10, 16, 20); ctx.fillRect(-4, 8, 10, 22);
      ctx.strokeStyle = '#8b8f99'; ctx.lineWidth = 3; polyline(ctx, [[70, -34], [70, 34]]);
      break;
    }
    case 'trophy': {
      ctx.fillStyle = '#c9a646';
      ctx.fillRect(-30, -14, 60, 14); ctx.fillRect(-8, -46, 16, 34);
      ctx.beginPath(); ctx.moveTo(-34, -96); ctx.lineTo(34, -96); ctx.quadraticCurveTo(30, -46, 0, -44); ctx.quadraticCurveTo(-30, -46, -34, -96); ctx.fill();
      ctx.strokeStyle = '#c9a646'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(-34, -80, 12, Math.PI * 0.5, Math.PI * 1.5); ctx.stroke();
      ctx.beginPath(); ctx.arc(34, -80, 12, -Math.PI * 0.5, Math.PI * 0.5); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.fillRect(-20, -92, 6, 30);
      break;
    }
    case 'book': { // standing book, cover facing the camera
      const w = it.w ?? 220, h = it.h ?? 320;
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(0, 0, w * 0.62, 12, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#e8e2d2'; ctx.fillRect(-w / 2 + 6, -h + 4, w, h - 4); // page block
      ctx.fillStyle = it.color ?? '#2d3e50'; rr(ctx, -w / 2, -h, w, h, 4); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(-w / 2, -h, 16, h);
      ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2; ctx.strokeRect(-w / 2 + 26, -h + 18, w - 44, h - 36);
      ctx.fillStyle = '#f3efe6'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      const words = String(it.title ?? 'Title').split(/\s+/), lines = [];
      const size = it.titleSize ?? Math.round(w / 6.5);
      ctx.font = `${size}px "Libre Baskerville"`;
      for (const wd of words) {
        const l = lines.length ? `${lines[lines.length - 1]} ${wd}` : wd;
        if (lines.length && ctx.measureText(l).width < w - 60) lines[lines.length - 1] = l; else lines.push(wd);
      }
      lines.forEach((l, i) => ctx.fillText(l, 8, -h + 40 + size * 1.25 * (i + 1)));
      ctx.fillStyle = 'rgba(243,239,230,0.8)'; ctx.font = `600 ${Math.round(size * 0.55)}px Inter`;
      ctx.fillText(String(it.author ?? '').toUpperCase(), 8, -40);
      break;
    }
    case 'door': {
      const w = it.w ?? 200, h = it.h ?? 400, open = clamp(keyVal(it.light ?? 0, S));
      if (open > 0) { // warm light through the doorway, spilling onto the floor
        const sp = ctx.createLinearGradient(0, 0, 0, 300);
        sp.addColorStop(0, `rgba(255,196,120,${0.32 * open})`); sp.addColorStop(1, 'rgba(255,196,120,0)');
        ctx.fillStyle = sp; ctx.beginPath(); ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2, 0); ctx.lineTo(w * 1.3, 300); ctx.lineTo(-w * 1.3, 300); ctx.fill();
        const gl = ctx.createRadialGradient(0, -h / 2, 20, 0, -h / 2, h);
        gl.addColorStop(0, `rgba(255,190,110,${0.22 * open})`); gl.addColorStop(1, 'rgba(255,190,110,0)');
        ctx.fillStyle = gl; ctx.fillRect(-h, -h * 1.5, 2 * h, 2 * h);
      }
      ctx.fillStyle = '#0e0e11'; ctx.fillRect(-w / 2 - 18, -h - 18, w + 36, h + 18); // frame
      const inside = ctx.createLinearGradient(0, -h, 0, 0);
      inside.addColorStop(0, '#ffd9a0'); inside.addColorStop(1, '#ffb15a');
      ctx.fillStyle = open > 0 ? inside : '#141418'; ctx.fillRect(-w / 2, -h, w, h);
      const leaf = w * (1 - 0.82 * open); // the leaf swings toward the camera on the left hinge
      ctx.fillStyle = '#1d1d23'; ctx.beginPath(); ctx.moveTo(-w / 2, -h); ctx.lineTo(-w / 2 + leaf, -h - 14 * open); ctx.lineTo(-w / 2 + leaf, 8 * open); ctx.lineTo(-w / 2, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#5a5a63'; ctx.beginPath(); ctx.arc(-w / 2 + leaf - 18, -h * 0.48, 6, 0, TAU); ctx.fill();
      break;
    }
    case 'floorBadge': {
      ctx.scale(2, 2); // a dropped badge reads from across the room
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(4, 4, 70, 18, 0, 0, TAU); ctx.fill();
      ctx.scale(1.25, 0.42); ctx.rotate(it.rot ?? -0.18);
      badgeFace(ctx, it.text ?? 'blank', undefined, 1);
      break;
    }
    case 'sofa': {
      ctx.fillStyle = '#26272d';
      rr(ctx, -270, -330, 540, 220, 26); ctx.fill(); // back
      rr(ctx, -300, -190, 600, 150, 22); ctx.fill(); // seat
      ctx.fillStyle = '#2f3037'; rr(ctx, -320, -250, 70, 220, 24); ctx.fill(); rr(ctx, 250, -250, 70, 220, 24); ctx.fill(); // arms
      ctx.strokeStyle = '#3a3b43'; ctx.lineWidth = 3; polyline(ctx, [[0, -310], [0, -200]]); polyline(ctx, [[-250, -186], [250, -186]]);
      ctx.fillStyle = '#121216'; ctx.fillRect(-280, -40, 16, 40); ctx.fillRect(264, -40, 16, 40);
      if (it.tag) priceTag(ctx, it.tag, 290, -240);
      break;
    }
    case 'lamp': {
      if (it.on !== false) {
        const gl = ctx.createRadialGradient(0, -520, 10, 0, -520, 320);
        gl.addColorStop(0, 'rgba(255,214,150,0.35)'); gl.addColorStop(1, 'rgba(255,214,150,0)');
        ctx.fillStyle = gl; ctx.fillRect(-320, -840, 640, 640);
      }
      ctx.fillStyle = '#26272d'; ctx.beginPath(); ctx.ellipse(0, -6, 60, 12, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#3a3b43'; ctx.lineWidth = 7; polyline(ctx, [[0, -10], [0, -480]]);
      ctx.fillStyle = it.on !== false ? '#e9d7b4' : '#4a4740';
      ctx.beginPath(); ctx.moveTo(-50, -600); ctx.lineTo(50, -600); ctx.lineTo(82, -480); ctx.lineTo(-82, -480); ctx.closePath(); ctx.fill();
      if (it.tag) priceTag(ctx, it.tag, 60, -470);
      break;
    }
    case 'table': {
      ctx.fillStyle = '#2e2b28'; ctx.fillRect(-200, -300, 400, 22);
      ctx.fillStyle = '#24221f'; for (const lx of [-180, 164]) ctx.fillRect(lx, -278, 16, 278);
      ctx.fillStyle = 'rgba(255,255,255,0.07)'; ctx.fillRect(-200, -300, 400, 3);
      if (it.tag) priceTag(ctx, it.tag, 190, -284);
      break;
    }
    case 'diploma': { // rolled scroll with a ribbon, centred on (x, y)
      ctx.rotate(it.angle ?? -0.45);
      ctx.fillStyle = '#ece5d3'; ctx.fillRect(-80, -14, 160, 28);
      ctx.fillStyle = '#d6cdb6'; ctx.beginPath(); ctx.ellipse(80, 0, 7, 14, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#c4b99c'; ctx.beginPath(); ctx.ellipse(-80, 0, 7, 14, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = RED; ctx.fillRect(-9, -15, 18, 30);
      ctx.strokeStyle = RED; ctx.lineWidth = 4; polyline(ctx, [[0, 14], [-10, 38]]); polyline(ctx, [[0, 14], [12, 36]]);
      break;
    }
    case 'venn': drawVenn(ctx, it, S, y); break;
    case 'chart': drawChart(ctx, it, S); break;
    case 'paper': drawPaper(ctx, it, S); break;
    case 'phoneScreen': drawPhoneScreen(ctx, it, S); break;
    case 'newspaper': drawNewspaper(ctx, it, S); break;
    case 'letter': drawLetter(ctx, it); break;
    case 'diary': drawDiary(ctx, it, S); break;
    case 'plant': drawPlant(ctx, it, S); break;
    case 'organ': drawOrgan(ctx, it); break;
    case 'bed': drawBed(ctx, it); break;
    case 'chair': drawChair(ctx, it); break;
    case 'lectern': drawLectern(ctx); break;
    case 'braille': drawBraille(ctx, it, S); break;
    case 'suitcase': drawSuitcase(ctx, it, S); break;
    case 'tv': drawTv(ctx, it, S); break;
    case 'plate': drawPlate(ctx, it); break;
    case 'cat': drawCat(ctx, it, S); break;
    case 'tape': drawTape(ctx, it); break;
    default: if (ITEMS_09[it.kind]) ITEMS_09[it.kind](ctx, it, S);
  }
  ctx.restore();
}
/** Catalogue price tag on a string from (ax, ay). */
function priceTag(ctx, text, ax, ay) {
  ctx.save();
  ctx.strokeStyle = '#8b8f99'; ctx.lineWidth = 2;
  polyline(ctx, [[ax, ay], [ax + 26, ay + 40]]);
  ctx.translate(ax + 26, ay + 40); ctx.rotate(0.18);
  ctx.fillStyle = '#efe9da';
  ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(18, -26); ctx.lineTo(130, -26); ctx.lineTo(130, 26); ctx.lineTo(18, 26); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#26272d'; ctx.beginPath(); ctx.arc(14, 0, 4, 0, TAU); ctx.fill();
  ctx.font = '34px Caveat'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(text), 76, 2);
  ctx.restore();
}
function mirrorPane(g, cx, cy, w, h) {
  const x0 = cx - w / 2, y0 = cy - h / 2;
  g.fillStyle = '#2b302f'; rr(g, x0 - 14, y0 - 14, w + 28, h + 28, 8); g.fill();
  const pg = g.createLinearGradient(x0, y0, x0 + w, y0 + h);
  pg.addColorStop(0, '#45514f'); pg.addColorStop(1, '#1f2726');
  g.fillStyle = pg; g.fillRect(x0, y0, w, h);
  g.save(); g.beginPath(); g.rect(x0, y0, w, h); g.clip();
  g.fillStyle = 'rgba(255,255,255,0.07)';
  for (const [o, ww] of [[0.2, 40], [0.36, 14]]) { g.beginPath(); g.moveTo(x0 + w * o, y0 + h); g.lineTo(x0 + w * o + ww, y0 + h); g.lineTo(x0 + w * o + ww + h * 0.6, y0); g.lineTo(x0 + w * o + h * 0.6, y0); g.fill(); }
  g.restore();
}

// ---------------------------------------------------------------------------------------------- episode 09 props
const PAPER_DARK = '#1e1e24', PEN = '#22336b'; // dark sheet for wall diagrams, ballpoint on white paper
const ITEM_Y = { venn: 420, chart: 420, paper: 540, phoneScreen: 540, letter: 540, braille: 540 }; // centred items
const itemY = (it) => it.y ?? ITEM_Y[it.kind] ?? FLOOR;
const powerOn = (v, S) => (v == null ? 1 : typeof v === 'boolean' ? +v : clamp(keyVal(v, S)));

/** Hand lettering in the note font, glyph by glyph: the first `shown` glyphs (a fraction fades in), jittered by a seed
 *  from the text; at the origin on the baseline (align 'center': centred on x = 0). Returns the advance width. */
function handText(ctx, text, size, shown, { color = YEL, align = 'left', alpha = 1 } = {}) {
  text = String(text);
  ctx.font = handFont(size);
  const glyphs = [...text], adv = glyphs.map((ch) => ctx.measureText(ch).width * 0.97), width = adv.reduce((a, b) => a + b, 0);
  if (shown <= 0) return width;
  ctx.fillStyle = ctx.strokeStyle = color;
  ctx.lineWidth = size * 0.022;
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  const seed = strSeed(text), base = ctx.globalAlpha;
  let cx = align === 'center' ? -width / 2 : 0;
  glyphs.forEach((ch, i) => {
    if (i < shown) {
      const r = (k) => hash(i * 5 + k, seed) - 0.5;
      ctx.save();
      ctx.globalAlpha = base * alpha * Math.min(1, shown - i);
      ctx.translate(cx, r(1) * size * 0.06); ctx.rotate(r(2) * 0.09);
      ctx.fillText(ch, 0, 0); ctx.strokeText(ch, 0, 0);
      ctx.restore();
    }
    cx += adv[i];
  });
  return width;
}
/** Lines of hand lettering written one after another (`shown` glyphs in total), baseline k at y0 + k * lh. */
function handLines(ctx, lines, x, y0, lh, size, shown, o) {
  let left = shown;
  lines.forEach((l, k) => {
    ctx.save(); ctx.translate(x, y0 + k * lh); handText(ctx, l, size, left, o); ctx.restore();
    left -= [...l].length;
  });
}
/** Greedy word wrap by measured width (font must be set). */
function wrap(ctx, text, maxW) {
  const lines = [];
  for (const w of String(text).split(/\s+/).filter(Boolean)) {
    const l = lines.length ? `${lines[lines.length - 1]} ${w}` : w;
    if (lines.length && ctx.measureText(l).width <= maxW) lines[lines.length - 1] = l; else lines.push(w);
  }
  return lines;
}
/** Greedy word wrap by character count (for short labels whose font may change). */
function wrapChars(text, n) {
  const lines = [];
  for (const w of String(text).split(/\s+/).filter(Boolean)) {
    const l = lines.length ? `${lines[lines.length - 1]} ${w}` : w;
    if (lines.length && l.length <= n) lines[lines.length - 1] = l; else lines.push(w);
  }
  return lines;
}

/** A hand-drawn closed loop of radius r around the origin, drawn up to fraction u: radius wobble, a slight squash and
 *  an overshoot past the start, the same for the same seed. */
function wobblyRing(ctx, r, u, seed) {
  if (u <= 0) return;
  const a0 = -2.1 + hash(1, seed) * 1.2, p1 = hash(2, seed) * TAU, p2 = hash(3, seed) * TAU, sq = 1 + (hash(4, seed) - 0.5) * 0.07;
  const n = Math.max(2, Math.ceil(120 * u));
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const k = (i / n) * u, a = a0 + k * 1.07 * TAU;
    const rad = r * (1 + 0.02 * Math.sin(2 * a + p1) + 0.011 * Math.sin(5 * a + p2) + 0.035 * k);
    const x = Math.cos(a) * rad * sq, y = Math.sin(a) * rad / sq;
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.stroke();
}
/** A hand-drawn straight stroke from a to b, drawn up to fraction u. */
function wobblyLine(ctx, a, b, u = 1, seed = 0) {
  if (u <= 0) return;
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
  const n = Math.max(2, Math.ceil(len / 14)), p = hash(5, seed) * TAU, amp = Math.min(3, len * 0.012);
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const k = (i / n) * u, w = amp * Math.sin(k * 7 + p) * Math.sin(k * Math.PI);
    const x = a[0] + dx * k + nx * w, y = a[1] + dy * k + ny * w;
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.stroke();
}
/** Dark paper sheet pinned to the wall (polygon pts), with a drop shadow and a light edge. */
function darkSheet(ctx, pts) {
  ctx.save();
  ctx.translate(9, 13); ctx.fillStyle = 'rgba(0,0,0,0.42)'; fillPoly(ctx, pts);
  ctx.restore();
  ctx.fillStyle = PAPER_DARK; fillPoly(ctx, pts);
  ctx.strokeStyle = 'rgba(241,238,230,0.2)'; ctx.lineWidth = 3; ctx.stroke();
}
function pin(ctx, x, y) {
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.arc(x + 3, y + 4, 8, 0, TAU); ctx.fill();
  ctx.fillStyle = '#b9b3a6'; ctx.beginPath(); ctx.arc(x, y, 8, 0, TAU); ctx.fill();
  ctx.fillStyle = '#f4f1ea'; ctx.beginPath(); ctx.arc(x - 2.5, y - 2.5, 2.6, 0, TAU); ctx.fill();
}

// venn: the four-circle diagram. Circles top / left / right / bottom around the centre.
const VENN_LABELS = ['what you love', "what you're good at", 'what the world needs', 'what you can be paid for'];
const VENN_DIRS = [[0, -1], [-1, 0], [1, 0], [0, 1]];
const VENN_OFF = 0.7, VENN_FOLD = 0.42, GRAV = 2600;
const VENN_ICONS = ['newspaper', 'phone', 'letter', 'plant', 'book', 'heart', 'person', 'cup'];

/** Line icon in a unit box (-0.5..0.5), stroked in the current style. */
function icon(ctx, kind) {
  const L = (...p) => polyline(ctx, p);
  switch (kind) {
    case 'newspaper':
      ctx.strokeRect(-0.42, -0.32, 0.84, 0.64); ctx.lineWidth *= 1.6; L([-0.32, -0.19], [0.32, -0.19]); ctx.lineWidth /= 1.6;
      for (const y of [-0.04, 0.08, 0.2]) { L([-0.32, y], [-0.04, y]); L([0.06, y], [0.32, y]); }
      break;
    case 'phone':
      rr(ctx, -0.22, -0.44, 0.44, 0.88, 0.08); ctx.stroke(); L([-0.08, -0.36], [0.08, -0.36]);
      ctx.beginPath(); ctx.arc(0, 0.34, 0.035, 0, TAU); ctx.stroke();
      break;
    case 'letter':
      ctx.strokeRect(-0.42, -0.28, 0.84, 0.56); L([-0.42, -0.28], [0, 0.06], [0.42, -0.28]);
      break;
    case 'plant':
      L([-0.18, 0.12], [0.18, 0.12], [0.13, 0.44], [-0.13, 0.44], [-0.18, 0.12]); L([0, 0.12], [0, -0.3]);
      for (const sd of [-1, 1]) { ctx.beginPath(); ctx.ellipse(sd * 0.15, -0.12 - (sd > 0 ? 0.14 : 0), 0.15, 0.07, sd * -0.5, 0, TAU); ctx.stroke(); }
      break;
    case 'book':
      ctx.beginPath(); ctx.moveTo(0, -0.24); ctx.quadraticCurveTo(-0.22, -0.34, -0.44, -0.26); ctx.lineTo(-0.44, 0.3);
      ctx.quadraticCurveTo(-0.22, 0.22, 0, 0.32); ctx.quadraticCurveTo(0.22, 0.22, 0.44, 0.3); ctx.lineTo(0.44, -0.26);
      ctx.quadraticCurveTo(0.22, -0.34, 0, -0.24); ctx.lineTo(0, 0.32); ctx.stroke();
      break;
    case 'heart':
      ctx.beginPath(); ctx.moveTo(0, 0.38); ctx.bezierCurveTo(-0.6, -0.05, -0.3, -0.52, 0, -0.18);
      ctx.bezierCurveTo(0.3, -0.52, 0.6, -0.05, 0, 0.38); ctx.stroke();
      break;
    case 'person':
      ctx.beginPath(); ctx.arc(0, -0.26, 0.14, 0, TAU); ctx.stroke();
      L([0, -0.12], [0, 0.16]); L([-0.2, 0.44], [0, 0.16], [0.2, 0.44]); L([-0.22, 0.02], [0, -0.06], [0.22, 0.02]);
      break;
    case 'cup':
      L([-0.26, -0.06], [-0.2, 0.36], [0.2, 0.36], [0.26, -0.06], [-0.26, -0.06]);
      ctx.beginPath(); ctx.arc(0.3, 0.12, 0.1, -1.4, 1.4); ctx.stroke();
      for (const x of [-0.1, 0.08]) { ctx.beginPath(); ctx.moveTo(x, -0.16); ctx.quadraticCurveTo(x + 0.08, -0.28, x, -0.4); ctx.stroke(); }
      break;
  }
}

/** The ending's one small yellow circle (venn.small). */
function vennSmall(ctx, sm, S, alpha) {
  const r = sm.r ?? 70, u = smooth((S - sm.at - 0.25) / 0.8);
  ctx.save();
  ctx.globalAlpha *= alpha;
  const gl = ctx.createRadialGradient(0, 0, r * 0.3, 0, 0, r * 2.6);
  gl.addColorStop(0, `rgba(245,200,75,${0.16 * u})`); gl.addColorStop(1, 'rgba(245,200,75,0)');
  ctx.fillStyle = gl; ctx.fillRect(-r * 2.6, -r * 2.6, r * 5.2, r * 5.2);
  ctx.strokeStyle = YEL; ctx.lineWidth = Math.max(4, r * 0.065); ctx.lineCap = ctx.lineJoin = 'round';
  wobblyRing(ctx, r, u, 977);
  const icons = sm.icons ?? [], n = icons.length;
  const size = n > 1 ? Math.min(r * 0.62, (1.5 * r) / n) : r * 0.8, gap = n > 1 ? Math.min(r * 0.78, (1.5 * r) / n) : 0;
  icons.forEach((k, i) => {
    const pop = ease.out(clamp((S - sm.at - 0.85 - i * 0.18) / 0.3));
    if (pop <= 0) return;
    ctx.save();
    ctx.translate((i - (n - 1) / 2) * gap, 0); ctx.scale(size * pop, size * pop);
    ctx.lineWidth = Math.max(3, r * 0.045) / size;
    icon(ctx, k);
    ctx.restore();
  });
  if (sm.text) {
    const ts = sm.size ?? Math.max(30, r * 0.45);
    ctx.save(); ctx.translate(0, r + ts * 1.25); handText(ctx, sm.text, ts, (S - sm.at - 1.2) / 0.05, { align: 'center' }); ctx.restore();
  }
  ctx.restore();
}

/** Fold amount (0..1) of a held venn sheet at S. */
const vennFold = (it, S) => (typeof it.on !== 'string' ? 0 : it.peel == null ? 1 : smooth((S - it.peel) / VENN_FOLD));

function drawVenn(ctx, it, S, worldY) {
  const r = it.r ?? 140, s = it.s ?? 1, hw = 1.95 * r, hh = 1.85 * r, k = r / 140;
  const alpha = it.fade ? clamp(keyVal(it.fade, S)) : 1;
  const sm = it.small, bigA = alpha * (sm ? 1 - smooth((S - sm.at) / 0.5) : 1);
  if (sm && S >= sm.at) vennSmall(ctx, sm, S, alpha);
  if (bigA <= 0.003) return;
  const floorL = (FLOOR - worldY) / s; // the floor in local units
  ctx.save();
  ctx.globalAlpha *= bigA;
  // peel: the sheet comes off the wall; held: folds small into the hand (the caller moves it there), else it drops
  if ((it.peel != null && S >= it.peel) || (it.peel == null && typeof it.on === 'string')) {
    const t = it.peel == null ? 1 : S - it.peel;
    if (typeof it.on === 'string') {
      const f = vennFold(it, S), sc = lerp(1, 0.2, f);
      ctx.translate(0, -hh * sc * 0.8 * f);
      ctx.rotate(-0.1 * Math.sin(clamp(t / 0.5) * Math.PI) + 0.08 * f);
      ctx.scale(sc, sc);
    } else {
      const ft = Math.max(0, t - 0.3), land = Math.max(0, floorL - hh), tl = Math.sqrt((2 * land) / GRAV);
      const dy = Math.min(land, 0.5 * GRAV * ft * ft), landed = ft >= tl;
      ctx.translate(0, dy + hh);
      if (landed) ctx.scale(1, lerp(1, 0.18, smooth((ft - tl) / 0.12)));
      ctx.rotate(-0.07 * smooth(t / 0.3) + 0.05 * Math.sin(ft * 5) * (landed ? 0 : 1));
      ctx.translate(0, -hh);
      ctx.globalAlpha *= 1 - seg(ft, tl + 0.2, tl + 0.9);
    }
  }
  const fold = vennFold(it, S);
  // the sheet, torn or whole
  const A = [hw * 0.3, -hh], B = [hw, -hh * 0.18], C = [hw, -hh];
  const jag = Array.from({ length: 9 }, (_, i) => {
    const u = (i + 1) / 10, j = (hash(i, 61) - 0.5) * 16 * k;
    return [lerp(A[0], B[0], u) + j * 0.6, lerp(A[1], B[1], u) - j];
  });
  const tearT = it.tear != null ? S - it.tear : -1;
  const main = tearT >= 0 ? [[-hw, -hh], A, ...jag, B, [hw, hh], [-hw, hh]] : [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
  const labels = it.labels ?? VENN_LABELS;
  const d = it.draw, D = d ? d[1] - d[0] : 0;
  const ringU = (i) => (d ? clamp((S - d[0] - (i * 0.7 * D) / 4) / ((0.7 * D) / 4)) : 1);
  const labelShown = (i) => (d ? ((S - d[0] - 0.7 * D - (i * 0.3 * D) / 4) / ((0.3 * D) / 4)) * [...labels[i]].length : 1e9);
  const falls = it.fall ?? [];
  const fallen = (i) => falls.find((f) => f.i === i && S >= f.at);
  const ls = 0.19 * r, lh = ls * 1.05;
  const circle = (i) => { // circle i + its label in sheet coordinates
    const [ux, uy] = VENN_DIRS[i], cx = ux * VENN_OFF * r, cy = uy * VENN_OFF * r;
    ctx.save(); ctx.translate(cx, cy);
    ctx.strokeStyle = 'rgba(241,238,230,0.92)'; ctx.lineWidth = 5 * k; ctx.lineCap = ctx.lineJoin = 'round';
    wobblyRing(ctx, r, ringU(i), 300 + i);
    const lines = wrapChars(labels[i], 11), lx = ux * 0.64 * r, ly = uy * 0.64 * r - ((lines.length - 1) * lh) / 2 + ls * 0.3;
    handLines(ctx, lines, lx, ly, lh, ls, labelShown(i), { color: INK, align: 'center', alpha: 0.95 });
    ctx.restore();
  };
  const contents = () => {
    if (fold < 0.5) {
      for (let i = 0; i < 4; i++) if (!fallen(i)) circle(i);
      vennCenter(ctx, it, S, r);
    }
    if (fold > 0) { // folded sheet: a few visible creases, not a miniaturised chart
      ctx.strokeStyle = `rgba(241,238,230,${0.35 * fold})`; ctx.lineWidth = 6;
      polyline(ctx, [[-hw, 0], [hw, 0]]); polyline(ctx, [[0, -hh], [0, hh]]);
      polyline(ctx, [[-hw, -hh], [0, 0], [hw, -hh]]);
    }
  };
  const piece = (pts, pins) => {
    darkSheet(ctx, pts);
    ctx.save(); ctx.beginPath(); ctx.moveTo(...pts[0]); for (const q of pts.slice(1)) ctx.lineTo(...q); ctx.closePath(); ctx.clip();
    contents();
    ctx.restore();
    if (!(it.peel != null && S >= it.peel)) for (const q of pins) pin(ctx, q[0], q[1]);
  };
  piece(main, [[-hw + 26 * k, -hh + 24 * k], [0, -hh + 22 * k]]);
  if (tearT >= 0) { // the torn corner flaps down, hanging from the end of the rip
    const corner = [A, C, B, ...[...jag].reverse()];
    const a = 2.5 * ease.out(clamp(tearT / 0.55)) + 0.12 * Math.sin(tearT * 6) * Math.exp(-tearT * 2);
    ctx.save(); ctx.translate(B[0], B[1]); ctx.rotate(a); ctx.translate(-B[0], -B[1]);
    piece(corner, [[hw - 26 * k, -hh + 24 * k]]);
    ctx.restore();
  }
  // fallen circles: peel off, swing from their top, drop to the floor, lie flat and fade
  for (const f of falls) {
    const t = S - f.at;
    if (t < 0) continue;
    const [ux, uy] = VENN_DIRS[f.i], cx = ux * VENN_OFF * r, cy = uy * VENN_OFF * r;
    const ts = Math.min(t, 0.65), th = ts < 0.1 ? 0 : 0.56 * Math.sin((ts - 0.1) * 9) * Math.exp(-(ts - 0.1) * 2);
    const ft = Math.max(0, t - 0.65), land = Math.max(0, floorL - (cy + r)), tl = Math.sqrt((2 * land) / GRAV);
    const dy = Math.min(land, 0.5 * GRAV * ft * ft), landed = ft >= tl;
    ctx.save();
    ctx.globalAlpha *= 1 - seg(ft, tl + 0.15, tl + 0.8);
    ctx.translate(0, dy);
    if (landed) { ctx.translate(cx, cy + r); ctx.scale(1, lerp(1, 0.25, smooth((ft - tl) / 0.12))); ctx.translate(-cx, -cy - r); }
    ctx.translate(cx, cy - r); ctx.rotate(th + ft * 0.6 * (ux || 0.5)); ctx.translate(-cx, -cy + r);
    const lift = 1 + 0.03 * smooth(t / 0.15);
    ctx.translate(cx, cy); ctx.scale(lift, lift); ctx.translate(-cx, -cy);
    circle(f.i);
    ctx.restore();
  }
  ctx.restore();
}
/** The centre text: written at centerAt; swaps scribble the old one out and write the new one. */
function vennCenter(ctx, it, S, r) {
  let text = it.center, t0 = it.centerAt ?? (it.draw ? it.draw[1] : -1e9), old = null, swapT = null;
  for (const sw of [...(it.swap ?? [])].sort((a, b) => a.at - b.at)) {
    if (S < sw.at) break;
    old = text; text = sw.text; swapT = sw.at; t0 = sw.at + 0.6;
  }
  const size = 0.25 * r;
  ctx.save();
  ctx.translate(0, size * 0.32);
  ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = 10;
  if (old && S < swapT + 0.8) {
    const a = 1 - seg(S, swapT + 0.45, swapT + 0.75);
    const w = handText(ctx, old, size, 1e9, { align: 'center', alpha: a });
    const u = clamp((S - swapT) / 0.35), n = 9;
    ctx.globalAlpha *= a; ctx.strokeStyle = YEL; ctx.lineWidth = 3.5 * (r / 140); ctx.shadowBlur = 0;
    ctx.beginPath();
    for (let i = 0; i <= Math.ceil(n * u); i++) {
      const x = -w / 2 - 6 + ((w + 12) * Math.min(i, n * u)) / n, y = -size * 0.3 + (i % 2 ? -1 : 1) * size * 0.3;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.stroke();
  } else if (text) handText(ctx, text, size, (S - t0) / 0.06, { align: 'center' });
  ctx.restore();
}

function drawChart(ctx, it, S) {
  const w = it.w ?? 640, h = it.h ?? 400, bars = it.bars ?? [], n = Math.max(1, bars.length), pad = 46;
  const top = -h / 2 - (it.title ? 54 : 0);
  darkSheet(ctx, [[-w / 2 - pad, top - pad], [w / 2 + pad, top - pad], [w / 2 + pad, h / 2 + pad], [-w / 2 - pad, h / 2 + pad]]);
  pin(ctx, -w / 2 - pad + 24, top - pad + 22); pin(ctx, w / 2 + pad - 24, top - pad + 22);
  if (it.title) { ctx.save(); ctx.translate(0, -h / 2 - 14); handText(ctx, it.title, 40, 1e9, { color: INK, align: 'center' }); ctx.restore(); }
  const baseY = h / 2 - 48, topY = -h / 2 + 40, x0 = -w / 2;
  ctx.strokeStyle = 'rgba(241,238,230,0.9)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  wobblyLine(ctx, [x0, topY - 20], [x0, baseY + 4], 1, 71); wobblyLine(ctx, [x0 - 4, baseY], [w / 2, baseY], 1, 72);
  const max = it.max ?? Math.max(1e-6, ...bars.map((b) => b.value ?? 0));
  const g = it.grow, D = g ? g[1] - g[0] : 0, dd = D / (1 + 0.35 * (n - 1));
  const slot = w / n, bw = slot * 0.56;
  bars.forEach((b, i) => {
    const u = g ? ease.out(clamp((S - g[0] - i * 0.35 * dd) / Math.max(1e-6, dd))) : 1;
    const hl = Math.max(0, ...(it.highlight ?? []).filter((q) => q.i === i).map((q) => smooth((S - q.at) / 0.3)));
    const cx = x0 + slot * (i + 0.5), bh = (baseY - topY - 10) * clamp((b.value ?? 0) / max) * u, y1 = baseY - bh;
    if (bh > 1) {
      ctx.save(); ctx.beginPath(); ctx.rect(cx - bw / 2, y1, bw, bh); ctx.clip();
      ctx.strokeStyle = 'rgba(241,238,230,0.32)'; ctx.lineWidth = 2.5;
      for (let q = -bh; q < bw + bh; q += 15) polyline(ctx, [[cx - bw / 2 + q, baseY], [cx - bw / 2 + q + bh, y1]]);
      if (hl > 0) { ctx.globalAlpha = 0.9 * hl; ctx.fillStyle = YEL; ctx.fillRect(cx - bw / 2, y1, bw, bh); }
      ctx.restore();
      ctx.strokeStyle = hl > 0.5 ? YEL : 'rgba(241,238,230,0.92)'; ctx.lineWidth = 4;
      const p = [[cx - bw / 2, baseY], [cx - bw / 2, y1], [cx + bw / 2, y1], [cx + bw / 2, baseY]];
      for (let e = 0; e < 3; e++) wobblyLine(ctx, p[e], p[e + 1], 1, 80 + i * 3 + e);
    }
    const col = hl > 0.5 ? YEL : INK;
    ctx.save(); ctx.translate(cx, baseY + 36);
    handLines(ctx, wrapChars(b.label ?? '', 14), 0, 0, 28, 28, 1e9, { color: col, align: 'center' });
    ctx.restore();
    if (b.text && u > 0.9) { ctx.save(); ctx.translate(cx, y1 - 12); handText(ctx, b.text, 34, (u - 0.9) * 10 * [...b.text].length, { color: col, align: 'center' }); ctx.restore(); }
  });
}

function drawPaper(ctx, it, S) {
  const w = it.w ?? 380, h = it.h ?? 500;
  if (typeof it.on === 'string' || it.held) { ctx.translate(w * 0.32, h * 0.35); if (it.s == null) ctx.scale(0.55, 0.55); }
  ctx.rotate(it.rot ?? -0.02);
  ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(-w / 2 + 8, -h / 2 + 10, w, h);
  ctx.fillStyle = '#ebe6da'; ctx.fillRect(-w / 2, -h / 2, w, h);
  const qs = it.qSize ?? 22;
  ctx.font = `${qs}px "Courier Prime"`; ctx.fillStyle = '#2b2b30'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  const ql = wrap(ctx, it.question ?? '', w - 60);
  ql.forEach((l, i) => ctx.fillText(l, -w / 2 + 30, -h / 2 + 50 + i * qs * 1.35));
  const a0 = -h / 2 + 50 + ql.length * qs * 1.35 + 34, as = it.aSize ?? 40, lh = as * 1.15;
  ctx.strokeStyle = 'rgba(60,80,140,0.22)'; ctx.lineWidth = 2;
  for (let y = a0; y < h / 2 - 24; y += lh) polyline(ctx, [[-w / 2 + 24, y + 6], [w / 2 - 24, y + 6]]);
  if (!it.answer) return;
  ctx.font = handFont(as);
  const al = wrap(ctx, it.answer, w - 70);
  handLines(ctx, al, -w / 2 + 34, a0, lh, as, it.answerAt == null ? 1e9 : (S - it.answerAt) / 0.06, { color: PEN });
  if (it.cross != null && S >= it.cross) {
    const u = clamp((S - it.cross) / 0.3);
    ctx.strokeStyle = PEN; ctx.lineWidth = 5;
    al.forEach((l, i) => {
      ctx.font = handFont(as);
      const lw = ctx.measureText(l).width, y = a0 + i * lh - as * 0.28;
      wobblyLine(ctx, [-w / 2 + 24, y + 4], [-w / 2 + 44 + lw, y - 4], clamp(u * al.length - i), 90 + i);
    });
  }
}

function drawPhoneScreen(ctx, it, S) {
  const gl = ctx.createRadialGradient(0, 0, 100, 0, 0, 640);
  gl.addColorStop(0, 'rgba(170,200,255,0.16)'); gl.addColorStop(1, 'rgba(170,200,255,0)');
  ctx.fillStyle = gl; ctx.fillRect(-640, -640, 1280, 1280);
  ctx.fillStyle = '#0c0c0f'; rr(ctx, -210, -420, 420, 840, 58); ctx.fill();
  ctx.strokeStyle = '#34353c'; ctx.lineWidth = 5; ctx.stroke();
  ctx.fillStyle = '#11141a'; rr(ctx, -192, -400, 384, 800, 42); ctx.fill();
  ctx.save(); ctx.clip();
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  const rowH = 92, y0 = -168 - keyVal(it.scroll ?? 0, S) * rowH;
  (it.lines ?? []).forEach((name, i) => {
    const y = y0 + i * rowH;
    if (y < -260 || y > 440) return;
    ctx.fillStyle = '#323a49'; ctx.beginPath(); ctx.arc(-138, y, 30, 0, TAU); ctx.fill();
    ctx.fillStyle = '#dfe6f2'; ctx.font = '600 28px Inter'; ctx.textAlign = 'center';
    ctx.fillText(String(name).trim().charAt(0).toUpperCase(), -138, y + 1);
    ctx.textAlign = 'left'; ctx.font = '30px Inter'; ctx.fillStyle = '#e8ecf3'; ctx.fillText(String(name), -92, y);
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(-92, y + rowH / 2, 270, 2);
  });
  ctx.fillStyle = '#11141a'; ctx.fillRect(-200, -410, 400, 186); // header over the scrolled list
  ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.font = '600 22px Inter'; ctx.fillText('9:41', -150, -370);
  ctx.fillStyle = '#f2f4f8'; ctx.font = '600 42px Inter'; ctx.fillText(it.title ?? 'Contacts', -160, -306);
  ctx.fillStyle = '#1e232d'; rr(ctx, -165, -270, 330, 40, 20); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#000'; rr(ctx, -50, -388, 100, 26, 13); ctx.fill(); // camera notch
}

function drawNewspaper(ctx, it, S) {
  if (typeof it.on === 'string' || it.held) { // upright, folded, held at the bottom edge
    ctx.translate(65, 30); ctx.rotate(-0.06);
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(-76, -98, 160, 210);
    ctx.fillStyle = '#d9d4c7'; ctx.fillRect(-80, -105, 160, 210);
    ctx.fillStyle = '#2a2a2e'; ctx.fillRect(-66, -92, 132, 22);
    if (it.title) { ctx.fillStyle = '#d9d4c7'; ctx.font = '16px "Libre Baskerville"'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(it.title, 0, -80); }
    ctx.fillStyle = '#55555c'; ctx.fillRect(-66, -60, 132, 9); ctx.fillRect(-66, -46, 96, 9);
    ctx.fillStyle = 'rgba(60,60,66,0.5)';
    for (let y = -26; y < 92; y += 9) { ctx.fillRect(-66, y, 60, 3); ctx.fillRect(6, y, 60, 3); }
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(-80, -2, 160, 4);
    return;
  }
  let dx = 0;
  if (it.slideAt != null) { // slides in from the left, emerging from x - 200 (put the door edge there)
    if (S < it.slideAt) return;
    dx = -300 * (1 - ease.out(clamp((S - it.slideAt) / 0.8)));
    ctx.beginPath(); ctx.rect(-200, -200, 2000, 400); ctx.clip();
  }
  ctx.translate(dx, 0);
  const top = [[-118, -30], [92, -30], [122, 4], [-88, 4]];
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; fillPoly(ctx, top.map(([x, y]) => [x + 6, y + 6]));
  ctx.fillStyle = '#d6d1c4'; fillPoly(ctx, top);
  ctx.strokeStyle = 'rgba(50,50,56,0.45)'; ctx.lineWidth = 2.5;
  for (let k = 0; k < 5; k++) { const y = -24 + k * 6; polyline(ctx, [[-108 + (y + 30) * 0.9, y], [-20 + (y + 30) * 0.9, y]]); polyline(ctx, [[-4 + (y + 30) * 0.9, y], [80 + (y + 30) * 0.9, y]]); }
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; polyline(ctx, [[-103, -13], [107, -13]]);
}

function drawLetter(ctx, it) {
  const sheet = it.sheet, w = sheet ? 180 : 220, h = sheet ? 240 : 136;
  if (typeof it.on === 'string' || it.held) ctx.translate(70, h * 0.1);
  ctx.rotate(it.rot ?? 0.04);
  ctx.fillStyle = 'rgba(0,0,0,0.38)'; ctx.fillRect(-w / 2 + 6, -h / 2 + 8, w, h);
  ctx.fillStyle = sheet ? '#efe9dc' : '#e6dcc6'; ctx.fillRect(-w / 2, -h / 2, w, h);
  if (sheet) {
    if (it.lines?.length) handLines(ctx, it.lines, -w / 2 + 18, -h / 2 + 40, 30, 24, 1e9, { color: PEN });
    else {
      ctx.strokeStyle = 'rgba(34,51,107,0.7)'; ctx.lineWidth = 2;
      for (let y = -h / 2 + 34, i = 0; y < h / 2 - 20; y += 22, i++) {
        ctx.beginPath();
        const x1 = w / 2 - 18 - hash(i, 51) * 50;
        for (let x = -w / 2 + 18; x <= x1; x += 4) ctx.lineTo(x, y + Math.sin(x * 0.35 + i) * 3);
        ctx.stroke();
      }
    }
    return;
  }
  ctx.strokeStyle = 'rgba(90,80,60,0.6)'; ctx.lineWidth = 2.5;
  polyline(ctx, [[-w / 2, -h / 2], [0, 12], [w / 2, -h / 2]]);
  ctx.fillStyle = '#5c7896'; ctx.fillRect(w / 2 - 44, -h / 2 + 12, 30, 36);
  ctx.strokeStyle = 'rgba(34,51,107,0.6)'; ctx.lineWidth = 2;
  for (const [y, l] of [[22, 90], [36, 70], [50, 80]]) polyline(ctx, [[-40, y], [-40 + l, y]]);
}

function drawDiary(ctx, it, S) { // open notebook lying on a surface at y, seen from the front and above
  ctx.save();
  ctx.scale(1, 0.7);
  ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(-236, -246, 480, 252);
  ctx.fillStyle = '#3a2d24'; rr(ctx, -244, -258, 488, 258, 8); ctx.fill();
  for (const sd of [-1, 1]) {
    ctx.fillStyle = '#ece6d6';
    ctx.beginPath(); ctx.moveTo(0, -238); ctx.quadraticCurveTo(sd * 110, -252, sd * 228, -244); ctx.lineTo(sd * 228, -10); ctx.quadraticCurveTo(sd * 110, -20, 0, -8); ctx.closePath(); ctx.fill();
  }
  const sp = ctx.createLinearGradient(-30, 0, 30, 0);
  sp.addColorStop(0, 'rgba(0,0,0,0)'); sp.addColorStop(0.5, 'rgba(0,0,0,0.3)'); sp.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sp; ctx.fillRect(-30, -250, 60, 245);
  ctx.strokeStyle = 'rgba(60,80,140,0.2)'; ctx.lineWidth = 2;
  for (let y = -206; y < -20; y += 34) { polyline(ctx, [[-214, y], [-16, y]]); polyline(ctx, [[16, y], [214, y]]); }
  ctx.strokeStyle = 'rgba(34,51,107,0.45)'; ctx.lineWidth = 2; // earlier days on the left page
  for (let y = -212, i = 0; y < -20; y += 34, i++) {
    ctx.beginPath();
    for (let x = -206; x <= -40 - hash(i, 52) * 60; x += 4) ctx.lineTo(x, y + Math.sin(x * 0.3 + i) * 3);
    ctx.stroke();
  }
  handLines(ctx, it.lines ?? [], 24, -212, 34, it.size ?? 28, it.writeAt == null ? 1e9 : (S - it.writeAt) / 0.07, { color: PEN });
  ctx.restore();
}

function drawPlant(ctx, it, S) {
  const v = clamp(keyVal(it.grow ?? 1, S)), sway = Math.sin(S * 1.3) * 0.05 * v;
  const hS = lerp(16, 240, v), top = [sway * hS, -88 - hS];
  ctx.strokeStyle = '#7fa05a'; ctx.lineWidth = lerp(4, 7, v);
  ctx.beginPath(); ctx.moveTo(0, -84); ctx.quadraticCurveTo(sway * hS * 0.2, -88 - hS * 0.5, top[0], top[1]); ctx.stroke();
  const at = (f) => [sway * hS * f * f, -88 - hS * f];
  const leaf = (p, ang, len) => {
    ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(ang);
    ctx.fillStyle = '#6f9a50'; ctx.beginPath(); ctx.ellipse(len / 2, 0, len / 2, len * 0.22, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(30,50,20,0.4)'; ctx.lineWidth = 1.5; polyline(ctx, [[2, 0], [len * 0.9, 0]]);
    ctx.restore();
  };
  for (let k = 0; k < 9; k++) {
    const appear = clamp((v - (k / 9) * 0.85) / 0.15);
    if (appear <= 0) continue;
    const f = 0.22 + 0.7 * (k / 9), sd = k % 2 ? 1 : -1;
    leaf(at(f), sd > 0 ? -0.5 - 0.1 * k / 9 : Math.PI + 0.5 + 0.1 * k / 9, (70 - 30 * f) * smooth(appear));
  }
  for (const sd of [-1, 1]) leaf(top, sd > 0 ? -0.7 : Math.PI + 0.7, 14 + 16 * v); // top pair
  ctx.fillStyle = '#8e5638'; fillPoly(ctx, [[-50, -86], [50, -86], [38, 0], [-38, 0]]);
  ctx.fillStyle = '#a5653f'; ctx.fillRect(-56, -96, 112, 18);
  ctx.fillStyle = '#2b2019'; ctx.beginPath(); ctx.ellipse(0, -96, 50, 6, 0, 0, TAU); ctx.fill();
}

function drawOrgan(ctx, it) { // side view; the keyboard faces `face` (keys top at y - 205)
  ctx.scale(it.face ?? 1, 1);
  const wood = '#4b3527', dark = '#2e2018', edge = '#6b4c37';
  ctx.fillStyle = dark; ctx.fillRect(-132, -20, 248, 20);
  ctx.fillStyle = wood; ctx.fillRect(-120, -430, 220, 412);
  ctx.fillStyle = dark; ctx.fillRect(-108, -400, 196, 150); ctx.fillRect(-108, -170, 196, 130);
  ctx.fillStyle = edge; ctx.fillRect(-132, -452, 246, 22);
  ctx.beginPath(); ctx.moveTo(-100, -452); ctx.quadraticCurveTo(-10, -520, 90, -452); ctx.fill();
  ctx.fillStyle = '#e9e2cf'; fillPoly(ctx, [[60, -452], [84, -452], [118, -548], [94, -548]]); // music on the rest
  ctx.strokeStyle = 'rgba(40,40,40,0.5)'; ctx.lineWidth = 2;
  for (let k = 0; k < 5; k++) polyline(ctx, [[66 + k * 6.5, -470 - k * 17], [80 + k * 6.5, -470 - k * 17]]);
  ctx.fillStyle = dark; ctx.fillRect(100, -205, 84, 26); // keyboard ledge
  ctx.fillStyle = '#ece5d2'; ctx.fillRect(100, -211, 84, 8); // keys
  ctx.fillStyle = '#1a1412'; for (let x = 108; x < 180; x += 13) ctx.fillRect(x, -211, 5, 4);
  ctx.fillStyle = edge; ctx.fillRect(96, -179, 10, 140);
  ctx.fillStyle = '#26201b'; fillPoly(ctx, [[96, -24], [160, -44], [166, -32], [100, -14]]); // pedal
}

function drawBed(ctx, it) {
  const hd = it.head ?? -1;
  if (it.futon) {
    ctx.fillStyle = '#2b2722'; ctx.fillRect(-300, -10, 600, 10);
    ctx.fillStyle = '#d8d3c8'; rr(ctx, -290, -30, 580, 26, 10); ctx.fill();
    ctx.fillStyle = '#e6e2d8'; rr(ctx, hd * 230 - 55, -50, 110, 26, 12); ctx.fill();
    return;
  }
  ctx.fillStyle = '#3e3128';
  for (const lx of [-290, 274]) ctx.fillRect(lx, -60, 16, 60);
  ctx.fillRect(hd > 0 ? 276 : -300, -240, 24, 240); // headboard
  ctx.fillStyle = '#4a3a2e'; ctx.fillRect(-300, -62, 600, 28);
  ctx.fillStyle = '#d8d3c8'; rr(ctx, -290, -88, 572, 30, 8); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.15)'; ctx.fillRect(-290, -64, 572, 6);
  ctx.fillStyle = '#ece8df'; rr(ctx, hd * 205 - 60, -114, 120, 34, 14); ctx.fill();
}
function bedBlanket(ctx, it) { // drawn in front of a lying actor
  const hd = it.head ?? -1, s = it.s ?? 1, y = it.futon ? -22 : -80;
  ctx.save();
  ctx.translate(it.x ?? 960, itemY(it)); ctx.scale(s, s); ctx.scale(-hd, 1); // +x toward the foot end
  ctx.fillStyle = '#4d566b';
  ctx.beginPath(); ctx.moveTo(-130, y - 34); ctx.quadraticCurveTo(60, y - 52, 290, y - 30); ctx.lineTo(296, y + 34);
  ctx.quadraticCurveTo(80, y + 40, -136, y + 30); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#d8d3c8'; fillPoly(ctx, [[-136, y - 36], [-112, y - 38], [-118, y + 30], [-140, y + 30]]); // folded sheet edge
  ctx.strokeStyle = 'rgba(0,0,0,0.2)'; ctx.lineWidth = 3;
  for (const x of [20, 140]) { ctx.beginPath(); ctx.moveTo(x, y - 40); ctx.quadraticCurveTo(x + 14, y, x + 6, y + 34); ctx.stroke(); }
  ctx.restore();
}

function drawChair(ctx, it) { // side view; the seat's front toward `face` (seat top y - 150)
  ctx.scale(it.face ?? 1, 1);
  ctx.strokeStyle = '#4e3727'; ctx.lineCap = 'round';
  ctx.lineWidth = 10; polyline(ctx, [[64, -140], [68, 0]]); polyline(ctx, [[-64, -140], [-70, 0]]);
  ctx.lineWidth = 6; polyline(ctx, [[-66, -58], [66, -58]]);
  ctx.lineWidth = 12; polyline(ctx, [[-70, -150], [-84, -410]]);
  ctx.fillStyle = '#5c4230'; ctx.fillRect(-92, -410, 30, 90);
  ctx.fillRect(-76, -152, 152, 16);
  ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(-76, -152, 152, 3);
}

function drawLectern(ctx) {
  ctx.fillStyle = '#251a14'; ctx.fillRect(-110, -14, 220, 14);
  ctx.fillStyle = '#3b2a20'; fillPoly(ctx, [[-70, -14], [70, -14], [86, -332], [-86, -332]]);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 3; ctx.strokeRect(-48, -290, 96, 230);
  ctx.fillStyle = '#e9e3d4'; fillPoly(ctx, [[-90, -364], [70, -370], [76, -350], [-86, -346]]); // papers
  ctx.fillStyle = '#4a3528'; fillPoly(ctx, [[-150, -352], [150, -352], [168, -326], [-168, -326]]);
  ctx.fillStyle = '#2a1e17'; ctx.fillRect(-168, -326, 336, 14);
}

const BRAILLE = { a: [1], b: [1, 2], c: [1, 4], d: [1, 4, 5], e: [1, 5], f: [1, 2, 4], g: [1, 2, 4, 5], h: [1, 2, 5], i: [2, 4], j: [2, 4, 5],
  k: [1, 3], l: [1, 2, 3], m: [1, 3, 4], n: [1, 3, 4, 5], o: [1, 3, 5], p: [1, 2, 3, 4], q: [1, 2, 3, 4, 5], r: [1, 2, 3, 5], s: [2, 3, 4],
  t: [2, 3, 4, 5], u: [1, 3, 6], v: [1, 2, 3, 6], w: [2, 4, 5, 6], x: [1, 3, 4, 6], y: [1, 3, 4, 5, 6], z: [1, 3, 5, 6] };
function drawBraille(ctx, it, S) {
  const cells = [...String(it.text ?? 'hope').toLowerCase()].map((ch) => BRAILLE[ch] ?? []);
  const w = Math.max(260, cells.length * 58 + 70), h = 170;
  if (typeof it.on === 'string' || it.held) ctx.translate(0, -h / 2 + 20);
  ctx.fillStyle = 'rgba(0,0,0,0.4)'; rr(ctx, -w / 2 + 6, -h / 2 + 8, w, h, 10); ctx.fill();
  ctx.fillStyle = '#d9d3c4'; rr(ctx, -w / 2, -h / 2, w, h, 10); ctx.fill();
  ctx.strokeStyle = '#a8a193'; ctx.lineWidth = 3; ctx.stroke();
  let j = 0;
  cells.forEach((dots, c) => {
    for (let d = 1; d <= 6; d++) {
      const x = -((cells.length - 1) * 58) / 2 + c * 58 + (d > 3 ? 10 : -10), y = ((d - 1) % 3 - 1) * 22;
      if (!dots.includes(d)) { ctx.fillStyle = 'rgba(120,112,98,0.25)'; ctx.beginPath(); ctx.arc(x, y, 2, 0, TAU); ctx.fill(); continue; }
      const u = it.dotsAt == null ? 1 : ease.out(clamp((S - it.dotsAt - j * 0.12) / 0.15));
      j++;
      if (u <= 0) continue;
      ctx.fillStyle = `rgba(80,70,55,${0.45 * u})`; ctx.beginPath(); ctx.arc(x + 2, y + 3, 7 * u, 0, TAU); ctx.fill();
      ctx.fillStyle = '#f4efe3'; ctx.beginPath(); ctx.arc(x, y, 7 * u, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.beginPath(); ctx.arc(x - 2, y - 2, 2.4 * u, 0, TAU); ctx.fill();
    }
  });
}

function drawSuitcase(ctx, it, S) {
  const o = it.open != null ? ease.inOut(clamp((S - it.open) / 0.7)) : 0;
  if (o > 0) { // lid swung up on its back hinge: the lining faces the camera
    const lh = 180 * Math.sin(o * 1.75);
    ctx.fillStyle = '#5a3e2a'; rr(ctx, -150, -190 - lh, 300, lh + 6, 10); ctx.fill();
    ctx.fillStyle = '#8c7a62'; ctx.fillRect(-136, -184 - lh + 12, 272, Math.max(0, lh - 18));
  }
  ctx.fillStyle = '#6b4a32'; rr(ctx, -150, -190, 300, 190, 14); ctx.fill();
  ctx.strokeStyle = '#3c281b'; ctx.lineWidth = 4; ctx.stroke();
  if (o > 0.2) { ctx.fillStyle = '#d8d2c6'; ctx.fillRect(-136, -196, 272, 12); ctx.fillStyle = '#9aa3ad'; ctx.fillRect(-20, -196, 90, 12); }
  ctx.fillStyle = '#4a3222'; for (const x of [-84, 72]) ctx.fillRect(x, -190, 14, 190);
  ctx.fillStyle = '#c2a568'; for (const x of [-86, 70]) ctx.fillRect(x, -120, 18, 14);
  if (o < 0.3) { ctx.strokeStyle = '#3c281b'; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(0, -196, 30, Math.PI, 0); ctx.stroke(); }
  if (it.steam != null && S >= it.steam) { // disinfectant steam rising out of it
    const t = S - it.steam, fade = smooth(t / 0.6) * (1 - seg(t, it.steamFor ?? 5, (it.steamFor ?? 5) + 1.2));
    ctx.lineCap = 'round';
    for (let k = 0; k < 7; k++) {
      const age = (t + k * 0.41) % 2.4, x0 = -110 + k * 36, rise = age * 140;
      ctx.strokeStyle = `rgba(232,236,238,${0.3 * Math.sin((Math.PI * age) / 2.4) * fade})`;
      ctx.lineWidth = 12 + age * 12;
      ctx.beginPath();
      for (let q = 0; q <= 8; q++) { const yy = -200 - rise * (q / 8), xx = x0 + Math.sin(q * 0.8 + t * 2 + k) * (8 + age * 10); if (q) ctx.lineTo(xx, yy); else ctx.moveTo(xx, yy); }
      ctx.stroke();
    }
  }
}

const tvFlicker = (S) => 0.72 + 0.2 * hash(Math.floor(S * 12), 31) + 0.08 * Math.sin(S * 47);
function drawTv(ctx, it, S) {
  const on = powerOn(it.on, S);
  ctx.strokeStyle = '#2a1e16'; ctx.lineWidth = 9; ctx.lineCap = 'round';
  for (const [a, b] of [[[-130, -84], [-150, 0]], [[130, -84], [150, 0]]]) polyline(ctx, [a, b]);
  ctx.fillStyle = '#4a3626'; rr(ctx, -175, -370, 350, 290, 18); ctx.fill();
  ctx.fillStyle = '#5a4331'; ctx.fillRect(-175, -370, 350, 6);
  ctx.fillStyle = '#1a1a1c'; rr(ctx, -152, -346, 228, 200, 30); ctx.fill();
  ctx.save(); rr(ctx, -142, -336, 208, 180, 26); ctx.clip();
  if (on > 0) {
    const lum = Math.round(lerp(28, 215 * tvFlicker(S), on));
    ctx.fillStyle = `rgb(${lum},${lum},${lum + 4})`; ctx.fillRect(-142, -336, 208, 180);
    ctx.fillStyle = `rgba(20,20,24,${0.55 * on})`; // ghostly figures on the picture
    for (let k = 0; k < 2; k++) { const x = -60 + k * 70 + Math.sin(S * 0.7 + k * 2) * 24; ctx.beginPath(); ctx.ellipse(x, -276, 13, 15, 0, 0, TAU); ctx.fill(); ctx.fillRect(x - 15, -262, 30, 70); }
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; for (let y = -336; y < -156; y += 4) ctx.fillRect(-142, y, 208, 2);
    ctx.fillStyle = `rgba(255,255,255,${0.08 * on})`; ctx.fillRect(-142, -336 + ((S * 60) % 180), 208, 22);
  } else { ctx.fillStyle = '#26292b'; ctx.fillRect(-142, -336, 208, 180); }
  ctx.fillStyle = 'rgba(255,255,255,0.07)'; ctx.beginPath(); ctx.ellipse(-80, -300, 50, 22, -0.4, 0, TAU); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#2a1e16'; ctx.fillRect(96, -340, 60, 120);
  ctx.strokeStyle = '#6b5440'; ctx.lineWidth = 2; for (let y = -332; y < -224; y += 9) polyline(ctx, [[100, y], [152, y]]);
  ctx.fillStyle = '#c2b28f'; for (const y of [-190, -150]) { ctx.beginPath(); ctx.arc(126, y, 11, 0, TAU); ctx.fill(); }
}
/** Light thrown on faces by a tv / phoneScreen (after the room lighting, additive). */
function itemLight(ctx, it, S, poses, byId) {
  const glow = (x, y, r, rgb, a) => {
    if (a <= 0.002) return;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  };
  const s = it.s ?? 1, x = it.x ?? 960, y = itemY(it);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  if (it.kind === 'tv') {
    const on = powerOn(it.on, S) * tvFlicker(S);
    if (on > 0) {
      const sx = x - 38 * s, sy = y - 246 * s;
      glow(sx, sy, 900 * s, '190,205,230', 0.09 * on);
      for (const { R } of poses) {
        const h = R.toW(R.head), d = Math.hypot(h[0] - sx, h[1] - sy);
        if (d < 1300) glow(h[0], h[1], HEAD_R * 2 * R.P.s, '200,215,240', 0.3 * on * (1 - d / 1300));
      }
    }
  } else if (it.kind === 'phoneScreen' && it.light) {
    let R = typeof it.light === 'string' ? byId.get(it.light)?.R : null;
    if (it.light === true) {
      let near = Infinity;
      for (const p of poses) {
        const d = Math.hypot(p.R.P.x - x, p.R.P.y - y);
        if (d < near) { near = d; R = p.R; }
      }
    }
    if (R) { const h = R.toW(R.head); glow(h[0], h[1], HEAD_R * 2.2 * R.P.s, '160,195,255', 0.32); }
  }
  ctx.restore();
}

function drawPlate(ctx, it) { // a bowl of rice on a surface at y
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(0, 0, 80, 10, 0, 0, TAU); ctx.fill();
  if (it.full !== false) {
    ctx.fillStyle = '#f2efe6'; ctx.beginPath(); ctx.ellipse(0, -52, 62, 30, 0, Math.PI, 0); ctx.fill();
    ctx.fillStyle = 'rgba(200,195,180,0.6)'; for (let k = 0; k < 14; k++) { ctx.beginPath(); ctx.ellipse(-44 + hash(k, 3) * 88, -56 - hash(k, 4) * 20, 3.5, 2, hash(k, 5) * 3, 0, TAU); ctx.fill(); }
  }
  ctx.fillStyle = '#e8e3d6'; ctx.beginPath(); ctx.moveTo(-74, -52); ctx.quadraticCurveTo(-70, 0, 0, 0); ctx.quadraticCurveTo(70, 0, 74, -52); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#5c7896'; ctx.fillRect(-72, -46, 144, 6);
  ctx.fillStyle = '#cfc9ba'; ctx.beginPath(); ctx.ellipse(0, -52, 74, 9, 0, 0, Math.PI); ctx.fill();
}

function drawCat(ctx, it, S) { // small sitting cat, facing `dir`, slow tail
  ctx.scale(it.dir ?? 1, 1);
  const c = '#d9d4c9', t = Math.sin(S * 1.6) * 0.35;
  ctx.strokeStyle = c; ctx.lineWidth = 9; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-34, -10); ctx.quadraticCurveTo(-80, -6 + t * 10, -76 - t * 20, -50 - t * 12); ctx.stroke();
  ctx.fillStyle = c;
  ctx.beginPath(); ctx.ellipse(-6, -42, 36, 44, 0.15, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(20, -98, 27, 0, TAU); ctx.fill();
  fillPoly(ctx, [[2, -116], [8, -142], [20, -122]]); fillPoly(ctx, [[22, -122], [38, -140], [42, -112]]);
  ctx.fillStyle = FEAT; const bl = autoBlink(S, 13) > 0.5 ? 0.3 : 1;
  for (const x of [14, 32]) { ctx.beginPath(); ctx.ellipse(x, -100, 3, 4.5 * bl, 0, 0, TAU); ctx.fill(); }
  ctx.fillRect(8, -2, 14, 4); ctx.fillRect(26, -2, 14, 4);
}

/** Flexible numbered measuring tape, centred at the anchor (hand). */
function drawTape(ctx, it) {
  const len = Math.max(80, it.length ?? 240), a = it.angle ?? 0;
  ctx.rotate(a);
  ctx.fillStyle = 'rgba(0,0,0,0.38)'; rr(ctx, -len / 2 + 4, -13 + 4, len, 26, 4); ctx.fill();
  ctx.fillStyle = '#e6d99c'; rr(ctx, -len / 2, -13, len, 26, 4); ctx.fill();
  ctx.strokeStyle = '#4b402f'; ctx.lineWidth = 1.5;
  ctx.fillStyle = '#3d3429'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '12px "Courier Prime"';
  for (let x = -len / 2 + 9, n = 0; x < len / 2 - 4; x += 10, n++) {
    const major = n % 5 === 0;
    polyline(ctx, [[x, -13], [x, major ? -2 : -7]]);
    if (major) ctx.fillText(String(n / 5 + 1), x + 3, 7);
  }
  ctx.fillStyle = '#a7a7a2'; ctx.fillRect(-len / 2, -13, 5, 26); ctx.fillRect(len / 2 - 5, -13, 5, 26);
}

/** window view 'sky': a plain sky in the pane with weather (stepped keys crossfade over 0.6 s), then the frame. */
const WEATHER = { snow: ['#7d8691', '#b9c0c6'], rain: ['#3e4652', '#68717c'], leaves: ['#9a6a3e', '#d8a66a'], sun: ['#6f9fd0', '#e8d9a8'] };
function windowSky(ctx, it, S) {
  const w = it.w ?? 420, h = it.h ?? 420, x0 = -w / 2, y0 = -h / 2;
  const K = Array.isArray(it.weather) ? it.weather : [[-1e9, it.weather ?? 'sun']];
  for (const [, kind] of K) if (!WEATHER[kind]) throw new Error(`stick: window weather is ${Object.keys(WEATHER).join(' | ')} (got ${kind})`);
  const cur = trackStep(K, S, K[0][1]), u = cur.t === -Infinity ? 1 : smooth((S - cur.t) / 0.6);
  ctx.save();
  ctx.beginPath(); ctx.rect(x0, y0, w, h); ctx.clip();
  const layer = (kind, a) => {
    if (a <= 0.003) return;
    ctx.save(); ctx.globalAlpha *= a;
    const [top, low] = WEATHER[kind], g = ctx.createLinearGradient(0, y0, 0, y0 + h);
    g.addColorStop(0, top); g.addColorStop(1, low);
    ctx.fillStyle = g; ctx.fillRect(x0, y0, w, h);
    ctx.fillStyle = 'rgba(20,24,28,0.55)'; // a far roofline
    fillPoly(ctx, [[x0, y0 + h], [x0, y0 + h * 0.8], [x0 + w * 0.3, y0 + h * 0.8], [x0 + w * 0.3, y0 + h * 0.72], [x0 + w * 0.55, y0 + h * 0.72], [x0 + w * 0.55, y0 + h * 0.84], [x0 + w, y0 + h * 0.84], [x0 + w, y0 + h]]);
    const n = kind === 'sun' ? 0 : 60;
    for (let i = 0; i < n; i++) {
      const fx = hash(i, 11), fy = hash(i, 12), sp = 0.5 + hash(i, 13);
      if (kind === 'snow') {
        ctx.fillStyle = 'rgba(245,248,250,0.85)';
        const px = x0 + ((fx * w + Math.sin(S * 0.9 + i) * 14) % w + w) % w, py = y0 + ((fy * h + S * 40 * sp) % h);
        ctx.beginPath(); ctx.arc(px, py, 2 + 2 * sp, 0, TAU); ctx.fill();
      } else if (kind === 'rain') {
        ctx.strokeStyle = 'rgba(200,210,225,0.5)'; ctx.lineWidth = 1.5;
        const px = x0 + fx * w, py = y0 + ((fy * h + S * 520 * sp) % h);
        polyline(ctx, [[px, py], [px - 4, py + 20]]);
      } else if (i < 22) { // leaves
        ctx.fillStyle = ['#c9762e', '#a8452a', '#d9a440'][i % 3];
        const px = x0 + ((fx * w + S * 30 * sp + Math.sin(S * 1.4 + i) * 24) % w + w) % w, py = y0 + ((fy * h + S * 55 * sp) % h);
        ctx.save(); ctx.translate(px, py); ctx.rotate(S * 2 * sp + i); ctx.beginPath(); ctx.ellipse(0, 0, 7, 3.5, 0, 0, TAU); ctx.fill(); ctx.restore();
      }
    }
    if (kind === 'sun') {
      const sg = ctx.createRadialGradient(x0 + w * 0.7, y0 + h * 0.28, 0, x0 + w * 0.7, y0 + h * 0.28, w * 0.5);
      sg.addColorStop(0, 'rgba(255,240,200,0.9)'); sg.addColorStop(0.15, 'rgba(255,236,190,0.5)'); sg.addColorStop(1, 'rgba(255,236,190,0)');
      ctx.fillStyle = sg; ctx.fillRect(x0, y0, w, h);
    }
    ctx.restore();
  };
  if (u < 1) layer(cur.prev, 1);
  layer(cur.v, u);
  ctx.restore();
  ctx.strokeStyle = '#2a2b31'; ctx.lineWidth = 16; ctx.strokeRect(x0, y0, w, h);
  ctx.lineWidth = 9;
  ctx.beginPath(); ctx.moveTo(0, y0); ctx.lineTo(0, y0 + h); ctx.moveTo(x0, -h * 0.1); ctx.lineTo(x0 + w, -h * 0.1); ctx.stroke();
  ctx.fillStyle = '#25262c'; ctx.fillRect(x0 - 24, y0 + h + 6, w + 48, 16);
}

/** fx.bars: vertical shadow bars of a cage over the scene (world x0..x1). */
function shadowBars(ctx, b, S) {
  const on = clamp(keyVal(b.on ?? 1, S));
  if (on <= 0) return;
  const x0 = b.x0 ?? 300, x1 = b.x1 ?? 1620, n = Math.max(1, Math.round((x1 - x0) / 120)), step = (x1 - x0) / n;
  for (let k = 0; k <= n; k++) {
    const x = x0 + k * step, g = ctx.createLinearGradient(x - 30, 0, x + 30, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.3, `rgba(0,0,0,${0.62 * on})`); g.addColorStop(0.7, `rgba(0,0,0,${0.62 * on})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(x - 30, -3000, 60, 8000);
  }
}

// ---------------------------------------------------------------------------------------------- weather + notes
function snowFall(ctx, S, cam, amount) {
  const n = Math.round(260 * amount);
  ctx.fillStyle = '#eef2f6';
  for (let i = 0; i < n; i++) {
    const d = 0.35 + 0.65 * hash(i, 1);
    const span = W + 120, spanY = H + 60;
    const x = ((hash(i, 2) * span + Math.sin(S * 0.8 + i) * 22 * d + S * 18 * d - cam.x * cam.z * 0.25 * d) % span + span) % span - 60;
    const y = ((hash(i, 3) * spanY + S * (45 + 70 * d)) % spanY) - 30;
    ctx.globalAlpha = 0.35 + 0.55 * d;
    ctx.beginPath(); ctx.arc(x, y, (1.2 + 3.4 * d) * Math.sqrt(cam.z), 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
function rainFall(ctx, S, amount) {
  const n = Math.round(240 * amount);
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const d = 0.3 + 0.7 * hash(i, 4), len = 26 + 46 * d;
    const x = hash(i, 5) * (W + 200) - 100 + ((S * 90) % 200) * d * 0.3;
    const y = ((hash(i, 6) * (H + 200) + S * (1300 + 900 * d)) % (H + 200)) - 100;
    ctx.strokeStyle = `rgba(185,195,220,${0.12 + 0.2 * d})`;
    ctx.lineWidth = 1 + 1.6 * d;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - len * 0.12, y + len); ctx.stroke();
  }
}
function ripples(ctx, S) {
  const f = Math.floor(S * 30);
  ctx.strokeStyle = 'rgba(190,200,225,0.18)'; ctx.lineWidth = 1.5;
  for (let i = 0; i < 26; i++) {
    const k = f * 26 + i, x = -200 + hash(k, 7) * 2320, y = 790 + hash(k, 8) * 420;
    const r = 4 + hash(k, 9) * 14;
    ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.25, 0, 0, TAU); ctx.stroke();
  }
}
function snowOnFigure(ctx, R, k, seed) {
  if (k <= 0) return;
  const segs = [...R.legs, [R.hip, R.neck], ...R.arms];
  ctx.fillStyle = '#f4f7fa';
  const n = Math.round(150 * k);
  for (let i = 0; i < n; i++) {
    const sg = segs[Math.floor(hash(i, seed) * segs.length)], j = Math.floor(hash(i, seed + 1) * (sg.length - 1));
    const u = hash(i, seed + 2), a = sg[j], b = sg[j + 1];
    const w = R.toW([lerp(a[0], b[0], u), lerp(a[1], b[1], u)]);
    const sz = (1.4 + hash(i, seed + 3) * 2.4) * R.P.s;
    ctx.globalAlpha = 0.75;
    ctx.beginPath(); ctx.ellipse(w[0] + (hash(i, seed + 4) - 0.5) * 14 * R.P.s, w[1] - 8 * R.P.s, sz * 1.5, sz, 0, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
  }
  const hw = R.toW(R.head), hn = Math.round(14 * k);
  for (let i = 0; i < hn; i++) {
    const ang = -Math.PI / 2 + (hash(i, seed + 5) - 0.5) * 2.2, rr2 = HEAD_R * R.P.s;
    ctx.beginPath(); ctx.ellipse(hw[0] + Math.cos(ang) * rr2, hw[1] + Math.sin(ang) * rr2, 5 * R.P.s, 3.5 * R.P.s, 0, 0, TAU); ctx.fill();
  }
}
function note(ctx, n, S) {
  const shown = (S - n.at) / 0.05, text = String(n.text), size = n.size ?? 44;
  if (shown <= 0) return;
  const out = n.until != null ? 1 - seg(S, n.until, n.until + 0.4) : 1;
  if (out <= 0) return;
  ctx.save();
  ctx.translate(n.x, n.y);
  ctx.rotate(-0.04 + (hash(1, strSeed(text)) - 0.5) * 0.04);
  handText(ctx, text, size, shown, { alpha: out });
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------- hologram compositing
let holo = null;
function hologram(ctx, R, a, camApply) {
  if (holo?.buf.width !== W || holo.buf.height !== H) holo = { buf: createCanvas(W, H), small: createCanvas(W / 8, H / 8) };
  const { buf, small } = holo, g = buf.getContext('2d');
  const color = a.hologram.color ?? '#ff5fb4';
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, W, H);
  g.save();
  camApply(g);
  drawFigure(g, R, { ...figOpts(a, R), color, badge: false, mono: color, feat: '#000' });
  g.restore();
  // scanlines: cut thin rows out
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = 'rgba(0,0,0,0.45)';
  const off = Math.floor(R.P.S * 40) % 6;
  for (let y = off; y < H; y += 6) g.fillRect(0, y, W, 2);
  g.globalCompositeOperation = 'source-over';
  const sg = small.getContext('2d');
  sg.clearRect(0, 0, W / 8, H / 8);
  sg.drawImage(buf, 0, 0, W / 8, H / 8);
  const alpha = a.hologram.alpha ?? 0.6, wob = 0.92 + 0.08 * Math.sin(R.P.S * 23) * (hash(Math.floor(R.P.S * 6), 3) > 0.8 ? 1 : 0.2);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.9 * wob;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, 0, 0, W, H);
  ctx.globalAlpha = alpha * wob;
  ctx.drawImage(buf, 0, 0);
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------- the shot
function camAt(p, t, d) {
  const f = p.cam?.from ?? {}, to = p.cam?.to ?? f;
  const u = (EASES[p.cam?.ease ?? 'smooth'])(clamp(t / Math.max(1e-6, d)));
  return { x: lerp(f.x ?? 960, to.x ?? f.x ?? 960, u), y: lerp(f.y ?? 540, to.y ?? f.y ?? 540, u), z: lerp(f.z ?? 1, to.z ?? f.z ?? 1, u) };
}

/** drawFigure options of an actor at its current pose (keyed costume / badge changes included). Hair: the actor's own
 *  (null = none); left unset, Tyler's jacket brings Tyler's hair. */
const figOpts = (a, R) => ({
  costume: R.P.costume, costumePrev: R.P.costumePrev, costumeU: R.P.costumeU, color: a.color, wound: a.wound,
  hair: a.hair !== undefined ? a.hair : R.P.costume === 'tylerJacket' ? 'tyler' : null,
  badge: R.P.badge, badgeU: R.P.badgeU, beard: a.beard,
});
const scopeBar = () => Math.round((H - W / 2.39) / 2); // letterbox bar height for 2.39:1

function stick(ctx, t, d, p, T0 = 0) {
  const pl = plan(p), S = (p.clock ?? 0) + t, T = T0 + t;
  const set = SET[pl.set];
  const cam = camAt(p, t, d);
  const camApply = (c) => { c.translate(W / 2, H / 2); c.scale(cam.z, cam.z); c.translate(-cam.x, -cam.y); };
  const rest = pl.set === 'snow' && p.view !== 'front' ? SNOW_REST : null;
  const poses = pl.actors.map((a) => ({ a, R: rig(actorPose(a, S, T, rest)) }));
  const byId = new Map(poses.map((x) => [x.a.id, x]));
  // light level (+ flicker)
  const flick = p.fx?.flicker ?? 0;
  let on = keyVal(p.light?.on ?? 1, S);
  if (flick > 0) {
    const k = Math.floor(S * 14), drop = hash(k, 21) < 0.08 * flick * 2 ? 0.25 + 0.4 * hash(k, 22) : 1;
    on *= lerp(1, drop, clamp(flick * 1.5)) * (1 - 0.06 * flick * hash(Math.floor(S * 30), 23));
  }
  const sp = p.light?.spot;
  const spotX = typeof sp === 'string' ? (byId.get(sp)?.R.P.x ?? 960) : sp == null ? (poses[0]?.R.P.x ?? 960) : keyVal(sp, S);
  const snow = p.fx?.snow ? (p.fx.snow === true ? {} : p.fx.snow) : null;
  const settle = snow?.settle ? seg(S, snow.settle[0], snow.settle[1]) : 0;

  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
  ctx.save();
  camApply(ctx);
  set.back(ctx, p, S);
  if (pl.set === 'stage') spotCone(ctx, spotX, on);
  else if (pl.set !== 'basement' && p.light?.spot != null) spotCone(ctx, spotX, on, 0.6);
  if (pl.set === 'street' && p.fx?.rain) ripples(ctx, S);
  if (snow && settle > 0 && pl.set !== 'snow') { // settling snow whitens the ground (the snow set is white already)
    ctx.fillStyle = `rgba(236,240,245,${0.55 * settle})`;
    ctx.fillRect(-4000, FLOOR - 4, 12000, 4000);
  }
  if (p.crowd) drawCrowd(ctx, p.crowd, S, set.bg, clamp(pl.zMax, 1, 2));
  // held items ride in a hand; a venn with `on` and `peel` stays on the wall until it is peeled
  const held = (it) => typeof it.on === 'string' && !(it.kind === 'venn' && it.peel != null && S < it.peel);
  const wallAt = (it) => [it.x ?? 960, itemY(it)];
  for (const it of p.items ?? []) if (!held(it) && !it.front) drawItem(ctx, it, S, wallAt(it));
  // wet street: actors mirrored in the asphalt
  if (set.reflect) {
    ctx.save();
    ctx.beginPath(); ctx.rect(-4000, 760, 12000, 4000); ctx.clip();
    for (const { a, R } of poses) {
      ctx.save();
      ctx.translate(0, 2 * R.Y + 4); ctx.scale(1, -1);
      ctx.globalAlpha = a.hologram ? 0.16 : 0.13;
      const mono = a.hologram ? (a.hologram.color ?? '#ff5fb4') : undefined;
      drawFigure(ctx, R, { ...figOpts(a, R), color: mono ?? INK, badge: false, face: false, mono });
      ctx.restore();
    }
    ctx.restore();
  }
  for (const { a, R } of poses) {
    if (a.hologram) {
      ctx.restore(); // to frame coordinates for the additive composite
      hologram(ctx, R, a, camApply);
      ctx.save(); camApply(ctx);
    } else {
      if (pl.set === 'stage' && p.crowd) { // dark halo separates the hero from the crowd (test.js)
        const hw = R.toW([R.hip[0], R.hip[1] - 30]);
        ctx.save(); ctx.translate(hw[0], hw[1]); ctx.scale(R.P.s, 1.7 * R.P.s);
        const halo = ctx.createRadialGradient(0, 0, 40, 0, 0, 230);
        halo.addColorStop(0, 'rgba(12,12,15,0.85)'); halo.addColorStop(1, 'rgba(12,12,15,0)');
        ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(0, 0, 230, 0, TAU); ctx.fill();
        ctx.restore();
      }
      drawFigure(ctx, R, { ...figOpts(a, R), outline: set.outline });
      if (settle > 0) snowOnFigure(ctx, R, settle, a.seed);
    }
    for (const it of p.items ?? []) {
      if (it.on !== a.id || !held(it)) continue;
      const hand = R.arms[it.hand === 'L' ? 0 : 1][2];
      let at = R.toW(hand).map((v, i) => v + (i ? (it.dy ?? 0) : (it.dx ?? 0)) * R.P.s);
      if (it.kind === 'venn' && it.peel != null) at = mix(wallAt(it), at, smooth((S - it.peel - 0.32) / 0.35)); // fold in place, then move
      drawItem(ctx, it, S, at);
    }
  }
  if (set.front) set.front(ctx, p, S);
  for (const it of p.items ?? []) if (!held(it) && it.front) drawItem(ctx, it, S, wallAt(it));
  for (const it of p.items ?? []) if (it.kind === 'bed' && it.blanket) bedBlanket(ctx, it);
  // room lighting after the actors
  if (pl.set === 'basement') { bulb(ctx, spotX, 140, on); falloff(ctx, spotX, 380, on, 200, 1250, 0.72); }
  else if (pl.set === 'apartment') falloff(ctx, 1360, 470, on, 240, 1500, 0.55);
  else if (pl.set === 'office') falloff(ctx, 1170, 560, on, 200, 1400, 0.5);
  else if (pl.set === 'bathroom') falloff(ctx, 960, 260, on, 200, 1300, 0.5);
  else if (set.light) set.light(ctx, p, S, on);
  else if (on < 1 && pl.set !== 'stage') { ctx.fillStyle = `rgba(0,0,0,${(1 - on) * 0.5})`; ctx.fillRect(-4000, -3000, 12000, 8000); }
  for (const it of p.items ?? []) if (it.kind === 'tv' || (it.kind === 'phoneScreen' && it.light)) itemLight(ctx, it, S, poses, byId);
  if (p.fx?.bars) shadowBars(ctx, p.fx.bars, S);
  if (set.haze) { ctx.fillStyle = set.haze; ctx.fillRect(-4000, -3000, 12000, 8000); }
  for (const n of p.notes ?? []) if (!n.screen) note(ctx, n, S);
  ctx.restore();
  if (snow) snowFall(ctx, S, cam, snow.amount ?? 1);
  if (p.fx?.rain) rainFall(ctx, S, p.fx.rain === true ? 1 : (p.fx.rain.amount ?? 1));
  for (const n of p.notes ?? []) if (n.screen) note(ctx, n, S);
  grainFinish(ctx, S);
  if (p.frame === 'scope') { const bar = scopeBar(); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, bar); ctx.fillRect(0, H - bar, W, bar); }
  ctx.restore();
}

export const STICK_SHOT_TYPES = { stick };
