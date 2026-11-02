// What is on screen at any time T of an episode, independent of where the frame goes: the Bun render (main.js) and
// the browser editor (src/editor) both draw through createComposition. Media decoding stays with the caller:
//   clip sub-visuals: the frame for T must be in clipFrames (clip_frames.js) before renderAt(ctx, T)
//   photos / drawings: registerMedia (shots.js) once before the first frame.
// Per-shot extras (episode.json):
//   shot.cuts: [{"at": s from the shot start, "shot": {any shot spec}, "fx": "punchIn"|"punchOut"|"whip"|"flash"|null}]
//     sub-visuals inside one narrated shot; the base `shot` shows until the first `at` (if > 0). Each sub-visual's
//     camera (from/to, zoom) runs over its own span; a clip's `in` is the source time at the span start.
//     fx is the transition into that sub-visual: punchIn = scale snap 1 -> 1.15 in 6 frames (held), punchOut = 1.15 -> 1,
//     both with zoom blur; whip = horizontal smear out of the previous and into this one; flash = white 2-frame flash.
//     Optional "punch": {"scale": 1.15, "frames": 6, "x": 0.5, "y": 0.5} on a punch cut: size, length and the point
//     (frame fractions, e.g. a face) the punch scales about.
//   shot.kinetic (on the base shot or a cut's shot): words timed to the narration (essay_shots.js kineticPlan).
//   dialogue shots ("dialogue": {src, in, out, text, speaker, cues?, subs?}): the line is burned in as a subtitle while
//     it plays; with cues ([{start, end, text}] in source seconds) and the timeline's dialogue timing
//     ({src_in, line_start, line_end}) it is shown cue by cue like TV subtitles. "subs": "burned" = the source picture
//     already carries its own subtitles (official trailers), so none is drawn over it.
//   part-level "card" / "ink" inside any shot spec (card.js, ink.js): drawn after that part, inside its transforms.
//   part-level "myth" on a non-myth part (myth.js): the drawn opening scene over that part (e.g. ink over footage).
//   shot.ink (sibling of "shot"): ink marks over every part of the shot, after kinetic/text overlays, outside cut
//     transforms; times from the shot start (marks continuing across cuts, e.g. a tally counting up).
// Word-timed values: anywhere in a shot spec (base shot, cuts[k].at, cuts[k].shot, shot.ink) a value
//   {"word": "forever", "delay": 0.1, "nth": 1} becomes, once, a number: seconds from the start of the part it belongs
//   to (cuts[k].at and shot.ink: from the shot start) at which the n-th occurrence of that narration word (same shot,
//   case-insensitive, punctuation ignored) starts, + delay. It may be negative (spoken before the part starts).
// Episode-level: "grade" = default grade of clip/photo parts without one (else "modern" under the modern look);
//   "finish": {"grain", "vignette", "flicker"} overrides the look's frame finish; "stick": {"font"} = the note font of
//   stick shots (stick.js setStickStyle; default Caveat); "captions" = burned word-highlight captions over every shot
//   with narration words (captions.js; shot-level "captions": false opts a shot out).
// Frame size: timeline/episode "width" x "height", 1920x1080 (default) or 1080x1920 (9:16). createComposition and
//   renderAt set look.js W/H (setFrame); comp.width/height is the size renderAt draws. The older shot types are laid
//   out for 16:9 and only fill a 9:16 frame where they read W/H.
// Shot types get (ctx, t, d, props, T0): T0 = absolute video time of the part start. stick.js lip sync reads the
//   voice envelope at T0+t; toon/toon.js reads timeline lines[].mouth (setToonTimeline, rig/scene format in its header).
import { createCanvas } from '@napi-rs/canvas';
import { ease, lerp, seg } from '../lib/util.js';
import { ANIMATIK_SHOT_TYPES } from './animatik_shots.js';
import {
  CLIP_ZOOMS, dialogueCues, dialogueSubtitle, ESSAY_SHOT_TYPES, kineticOverlay, kineticPlan, kineticShake,
  MODERN_SHOT_TYPES, textOverlay,
} from './essay_shots.js';
import { cardPlan, drawCard } from './card.js';
import { DESK_SHOT_TYPES } from './desk.js';
import { drawInk, inkPlan } from './ink.js';
import { drawMyth, MYTH_SHOT_TYPES } from './myth.js';
import { captionPlan, drawCaptions } from './captions.js';
import { black, grain, H, LOOKS, setFrame, sourceTag, strapAlpha, tagLabel, vignette, W, whoisStrap } from './look.js';
import { SCENE_SHOT_TYPES } from './scene_shots.js';
import { SHOT_TYPES as DOC_SHOT_TYPES } from './shots.js';
import { SISYPHUS_SHOT_TYPES } from './sisyphus_shots.js';
import { setStickStyle, STICK_SHOT_TYPES } from './stick.js';
import { setToonTimeline, TOON_SHOT_TYPES } from './toon/toon.js';

export const MEDIA_TYPES = new Set(['clip', 'photo', 'drawing']);
export const CUT_FX = ['punchIn', 'punchOut', 'whip', 'flash'];

// cut transitions
const PUNCH = 1.15, PUNCH_F = 6, PUNCH_BLUR = 6; // scale, frames, zoom-blur copies
const WHIP_IN_F = 7, WHIP_OUT_F = 4, WHIP_BLUR = 40, WHIP_SHIFT = 0.05; // frames, max smear factor, shift (x W)
const FLASH = [0.92, 0.55, 0.18]; // white over the first frames of a flash cut
export const GRADES = ['bw', 'color', 'modern', 'sinema'];

export const wordKey = (s) => s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^a-z0-9']/g, '');
const isWordRef = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && typeof v.word === 'string' &&
  Object.keys(v).every((k) => k === 'word' || k === 'delay' || k === 'nth');

/**
 * `v` with every word-timed value replaced by seconds from `zero` (absolute video time); `v` itself when it has none.
 * `skip` = a top-level key left as is (the base shot's cuts, resolved per cut).
 */
function resolveWords(v, ts, zero, where, skip = null) {
  if (isWordRef(v)) {
    const key = wordKey(v.word), nth = v.nth ?? 1;
    const hits = (ts.words ?? []).filter((w) => wordKey(w.w) === key);
    if (!key || !(Number.isInteger(nth) && nth >= 1) || hits.length < nth) {
      throw new Error(`shot ${ts.id} (${where}): word "${v.word}"${nth > 1 ? ` (nth ${nth})` : ''} is not in the narration ` +
        `(${hits.length} occurrence${hits.length === 1 ? '' : 's'})`);
    }
    return hits[nth - 1].start - zero + (v.delay ?? 0);
  }
  if (Array.isArray(v)) {
    const out = v.map((x) => resolveWords(x, ts, zero, where));
    return out.some((x, i) => x !== v[i]) ? out : v;
  }
  if (v === null || typeof v !== 'object') return v;
  let out = null;
  for (const [k, x] of Object.entries(v)) {
    if (k === skip) continue;
    const r = resolveWords(x, ts, zero, where);
    if (r !== x) (out ??= { ...v })[k] = r;
  }
  return out ?? v;
}

/** Two neighbouring shots on the same picture (Ken Burns continuing on one image) are cut without a dip to black. */
const sameSrc = (a, b) => a?.props.src && a.props.src === b?.props.src;

/**
 * Validate and lay out an episode (episode.json `ep`, build/<id>/timeline.json `tl`); throws on the first bad spec.
 * Returns { fps, look, SHOT_TYPES, shots, segs, segIndexAt(T), renderAt(ctx, T) }:
 *   look: the frame finish in use { grain, flicker, vignette } (the look's values with the episode's "finish")
 *   shots: timeline shots joined with their episode entry ({ ...ts, d, type, props, parts, kinetic, ink, dialogue, ... })
 *   segs: every sub-visual in timeline order { s, i, p, start, end } (p = part: { at, end, type, props, fx, kinetic,
 *     card, ink })
 *   width, height: the frame size (look.js W/H while this composition draws)
 * renderAt draws in W x H coordinates; the caller may scale ctx (preview) before calling it.
 */
export function createComposition(ep, tl, { warn = console.warn } = {}) {
  const fps = tl.fps ?? ep.fps ?? 30;
  // "look": "modern" (video essay): light grain/vignette, clips and photos in clean colour unless a shot sets grade
  const look = LOOKS[ep.look ?? 'default'];
  if (!look) throw new Error(`Unknown look "${ep.look}" (known: ${Object.keys(LOOKS).join(', ')})`);
  // the modern look restyles title / quote / comments / bars; every other episode keeps the default versions
  const SHOT_TYPES = { ...DOC_SHOT_TYPES, ...ESSAY_SHOT_TYPES, ...SCENE_SHOT_TYPES, ...SISYPHUS_SHOT_TYPES, ...ANIMATIK_SHOT_TYPES, ...DESK_SHOT_TYPES, ...MYTH_SHOT_TYPES, ...STICK_SHOT_TYPES, ...TOON_SHOT_TYPES, ...(ep.look === 'modern' ? MODERN_SHOT_TYPES : {}) };
  const width = tl.width ?? ep.width ?? 1920, height = tl.height ?? ep.height ?? 1080;
  setFrame(width, height);
  const stickStyle = ep.stick ?? {};
  setStickStyle(stickStyle); // validate at composition creation (and keep default Caveat for episode 08)
  setToonTimeline(tl); // toon actors read their speaker's mouth cues / word stresses from it
  // frame finish: the look's values, overridden per episode ("finish")
  const finish = { ...look, ...ep.finish };
  for (const k of ['grain', 'vignette', 'flicker']) {
    if (typeof finish[k] !== 'number' || !(finish[k] >= 0 && finish[k] <= 1)) throw new Error(`finish.${k} must be a number 0..1 (got ${finish[k]})`);
  }
  if (ep.grade !== undefined && !GRADES.includes(ep.grade)) throw new Error(`Unknown grade "${ep.grade}" (known: ${GRADES.join(', ')})`);
  const defaultGrade = ep.grade ?? (ep.look === 'modern' ? 'modern' : undefined);

  const withGrade = (spec) => (defaultGrade && (spec.type === 'clip' || spec.type === 'photo') && spec.grade === undefined
    ? { ...spec, grade: defaultGrade } : spec);

  /** Card / ink / myth overlays of a part's spec (null when it has none). */
  const overlays = (spec, where) => ({
    card: spec.card ? cardPlan(spec.card, where) : null,
    ink: spec.ink ? inkPlan(spec.ink, where) : null,
    myth: spec.type !== 'myth' && spec.myth ? spec.myth : null,
  });

  function checkSpec(spec, where) {
    if (!SHOT_TYPES[spec?.type]) throw new Error(`Unknown shot type "${spec?.type}" in ${where} (known: ${Object.keys(SHOT_TYPES).join(', ')})`);
    if (spec.zoom !== undefined) {
      if (spec.type !== 'clip') throw new Error(`${where}: "zoom" is a clip camera (shot type is ${spec.type})`);
      if (!CLIP_ZOOMS[spec.zoom]) throw new Error(`${where}: unknown zoom "${spec.zoom}" (${Object.keys(CLIP_ZOOMS).join(', ')})`);
    }
    if (spec.expo !== undefined && !(typeof spec.expo === 'number' && Math.abs(spec.expo) <= 3)) {
      throw new Error(`${where}: "expo" is EV stops, a number within -3..3 (got ${spec.expo})`);
    }
  }

  function checkPunch(c, where) {
    const { scale = PUNCH, frames = PUNCH_F, x = 0.5, y = 0.5 } = c.punch;
    if (c.fx !== 'punchIn' && c.fx !== 'punchOut') throw new Error(`${where}: "punch" needs fx punchIn or punchOut (fx is ${c.fx})`);
    if (!(scale >= 1 && scale <= 1.6)) throw new Error(`${where}: punch.scale must be within 1..1.6 (got ${scale})`);
    if (!(Number.isInteger(frames) && frames >= 1 && frames <= 45)) throw new Error(`${where}: punch.frames must be an integer 1..45 (got ${frames})`);
    if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) throw new Error(`${where}: punch.x / punch.y are frame fractions 0..1 (got ${x}, ${y})`);
  }

  /** Sub-visuals of one shot covering [0, d]: [{ at, end, type, props, fx, kinetic, card, ink }]. */
  function shotParts(es, ts, props, d) {
    const cuts = es.shot.cuts;
    const base = () => ({ at: 0, type: es.shot.type, props, fx: null, kinetic: null, ...overlays(props, `shot ${es.id}`) });
    if (cuts === undefined) return [{ ...base(), end: d }];
    if (!Array.isArray(cuts) || !cuts.length) throw new Error(`shot ${es.id}: cuts must be a non-empty array`);
    // cut times may be word-timed (from the shot start); each cut's shot is word-timed from its own start
    const ats = cuts.map((c, k) => resolveWords(c?.at, ts, ts.start, `cuts[${k}].at`));
    const list = [];
    if (!(ats[0] <= 1e-6)) list.push(base());
    cuts.forEach((c, k) => {
      const where = `shot ${es.id} cuts[${k}]`;
      const at = ats[k];
      if (typeof at !== 'number' || at < 0) throw new Error(`${where}: "at" (seconds from the shot start) is required (got ${at})`);
      if (k && at <= ats[k - 1]) throw new Error(`${where}: "at" must increase (${ats[k - 1]} -> ${at})`);
      checkSpec(c.shot, where);
      if (c.shot.cuts) throw new Error(`${where}: cuts cannot nest`);
      if (c.fx != null && !CUT_FX.includes(c.fx)) throw new Error(`${where}: unknown fx "${c.fx}" (${CUT_FX.join(', ')})`);
      if (c.punch != null) checkPunch(c, where);
      if (at > d - 1 / fps) {
        warn(`WARNING: ${where} at ${at}s starts after the shot ends (${d.toFixed(2)}s); dropped`);
        return;
      }
      const spec = withGrade(resolveWords(c.shot, ts, ts.start + at, `cuts[${k}].shot`));
      const kinetic = spec.kinetic ? kineticPlan(spec.kinetic, ts.words, ts.start, `${es.id}.cuts[${k}]`) : null;
      list.push({ at, type: spec.type, props: spec, fx: c.fx ?? null, kinetic, punch: c.punch ?? null, ...overlays(spec, where) });
    });
    list.forEach((p, i) => { p.end = list[i + 1]?.at ?? d; });
    return list;
  }

  // timeline entry + episode entry per shot, validated up front so a typo fails before frame 0
  const byId = new Map(ep.shots.map((s) => [s.id, s]));
  const shots = tl.shots.map((ts) => {
    const es = byId.get(ts.id);
    if (!es) throw new Error(`timeline shot ${ts.id} is not in episode.json`);
    checkSpec(es.shot, `shot ${ts.id}`);
    if (es.captions !== undefined && es.captions !== false) throw new Error(`shot ${ts.id}: "captions" is only false (opt out of the episode captions)`);
    const d = ts.end - ts.start;
    const props = withGrade(resolveWords(es.shot, ts, ts.start, 'shot', 'cuts'));
    return {
      ...ts, d, type: es.shot.type, props, parts: shotParts(es, ts, props, d),
      kinetic: props.kinetic ? kineticPlan(props.kinetic, ts.words, ts.start, ts.id) : null,
      ink: es.ink ? inkPlan(resolveWords(es.ink, ts, ts.start, 'ink'), `shot ${ts.id}`) : null,
      dialogue: es.dialogue, whois: es.whois, source: es.source, tag: es.tag, dip: es.dip, callback: es.callback, captions: es.captions,
      // build_essay's dialogue timing ({src_in, line_start, line_end}); older timelines only say `true`
      dialogueTiming: ts.dialogue && typeof ts.dialogue === 'object' ? ts.dialogue : null,
    };
  });
  const captions = captionPlan(ep.captions, shots);

  /** Every sub-visual in timeline order with absolute times. */
  const segs = shots.flatMap((s, i) => s.parts.map((p) => ({ s, i, p, start: s.start + p.at, end: s.start + p.end })));
  // a card continuing into the next part (same spec) neither fades out at the cut nor eases in again after it
  segs.forEach((g, k) => {
    const next = segs[k + 1]?.p.card;
    if (g.p.card && next && next.key === g.p.card.key) { g.p.cardKeep = true; segs[k + 1].p.cardCont = true; }
  });

  const segIndexAt = (T) => {
    const k = segs.findIndex((g) => T + 1e-6 < g.end);
    return k < 0 ? segs.length - 1 : k;
  };

  const fxCanvas = createCanvas(W, H);
  const fxCtx = fxCanvas.getContext('2d');
  const smears = [createCanvas(W, H), createCanvas(W, H)]; // ping-pong buffers of the whip smear

  const punchFrames = (p) => p.punch?.frames ?? PUNCH_F;
  const punchScale = (p, tp) => {
    const u = ease.out(seg(tp, 0, punchFrames(p) / fps));
    const top = p.punch?.scale ?? PUNCH;
    return p.fx === 'punchIn' ? lerp(1, top, u) : lerp(top, 1, u);
  };

  /**
   * Draw `src` (W x H) scaled by s about the centre, shifted by (ox, oy); smeared horizontally by factor k (1 = sharp).
   * The smear halves the width repeatedly (each pass a clean 2-pixel average, no aliasing), then stretches back.
   */
  function drawSmeared(ctx, src, s, ox, k, oy = 0) {
    let img = src, iw = W;
    if (k > 1.5) {
      const target = Math.max(8, Math.round(W / k));
      let n = 0;
      while (iw > target) {
        const w = Math.max(target, Math.round(iw / 2));
        const dst = smears[n++ % 2], g = dst.getContext('2d');
        g.imageSmoothingQuality = 'low';
        g.clearRect(0, 0, w, H);
        g.drawImage(img, 0, 0, iw, H, 0, 0, w, H);
        img = dst;
        iw = w;
      }
    }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, iw, H, W / 2 - (W * s) / 2 + ox, H / 2 - (H * s) / 2 + oy, W * s, H * s);
  }

  /** One sub-visual at time T, with its transition in (and a whip out when the next cut whips). */
  function drawSegment(ctx, k, T) {
    const g = segs[k], p = g.p, tp = T - g.start, dp = g.end - g.start;
    const draw = (c) => {
      c.save();
      if (p.type === 'stick') setStickStyle(stickStyle); // editor may interleave compositions with different fonts
      if (p.type === 'toon') setToonTimeline(tl); // ... and timelines
      SHOT_TYPES[p.type](c, tp, dp, p.props, g.start); // T0 (absolute part start): stick.js reads the voice envelope at T0 + t
      c.restore();
      if (p.card) drawCard(c, p.card, tp, dp, { cont: p.cardCont, keep: p.cardKeep });
      if (p.ink) drawInk(c, p.ink, tp);
      if (p.myth) drawMyth(c, p.myth, tp);
    };
    const whipIn = p.fx === 'whip' && tp < WHIP_IN_F / fps;
    const whipOut = segs[k + 1]?.p.fx === 'whip' && Math.abs(segs[k + 1].start - g.end) < 1e-6 && g.end - T < WHIP_OUT_F / fps;
    const punch = p.fx === 'punchIn' || p.fx === 'punchOut';
    const s1 = punch ? punchScale(p, tp) : 1;
    // the point the punch scales about (frame pixels): centre unless the cut aims it (punch.x / punch.y)
    const px = (p.punch?.x ?? 0.5) * W, py = (p.punch?.y ?? 0.5) * H;
    if (whipIn || whipOut) {
      draw(fxCtx);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      if (whipIn) {
        const u = ease.out(seg(tp, 0, WHIP_IN_F / fps));
        drawSmeared(ctx, fxCanvas, s1 * (1 + 0.1 * (1 - u)), (1 - u) * W * WHIP_SHIFT, lerp(WHIP_BLUR, 1, u));
      } else {
        const v = seg(T + 1 / fps, g.end - WHIP_OUT_F / fps, g.end) ** 2; // the last frame before the cut smears most
        drawSmeared(ctx, fxCanvas, s1 * (1 + 0.1 * v), -v * W * WHIP_SHIFT, lerp(1, WHIP_BLUR, v));
      }
      return;
    }
    if (punch && tp > 0 && tp < punchFrames(p) / fps) { // zoom blur: average of copies between the last frame's scale and this one
      const s0 = punchScale(p, tp - 1 / fps);
      draw(fxCtx);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      for (let n = 0; n < PUNCH_BLUR; n++) {
        ctx.globalAlpha = 1 / (n + 1);
        const sn = lerp(s0, s1, n / (PUNCH_BLUR - 1));
        drawSmeared(ctx, fxCanvas, sn, (px - W / 2) * (1 - sn), 1, (py - H / 2) * (1 - sn));
      }
      ctx.globalAlpha = 1;
      return;
    }
    ctx.save();
    if (s1 !== 1) {
      ctx.translate(px, py);
      ctx.scale(s1, s1);
      ctx.translate(-px, -py);
    }
    draw(ctx);
    ctx.restore();
  }

  function renderAt(ctx, T) {
    setFrame(width, height); // the editor may hold compositions of different sizes
    const k = segIndexAt(T);
    const g = segs[k], i = g.i, s = g.s, d = s.d;
    const t = Math.max(0, T - s.start);
    // slammed / stamped words shake the frame a little
    const plans = [s.kinetic, g.p.kinetic].filter(Boolean);
    const shake = plans.map((pl) => kineticShake(t, pl)).find(Boolean);
    ctx.save();
    if (shake) {
      ctx.translate(W / 2 + shake.x, H / 2 + shake.y);
      ctx.scale(1.03, 1.03);
      ctx.translate(-W / 2, -H / 2);
    }
    drawSegment(ctx, k, T);
    if ((s.type === 'clip' || s.type === 'photo') && s.props.text) textOverlay(ctx, t, d, s.props.text);
    for (const pl of plans) kineticOverlay(ctx, t, pl);
    if (s.ink) drawInk(ctx, s.ink, T - s.start);
    ctx.restore();
    if (s.dialogue && s.vo_start != null && s.dialogue.subs !== 'burned') {
      const tm = s.dialogueTiming;
      if (tm && s.dialogue.cues?.length) {
        const zero = s.vo_start - s.start - tm.src_in; // shot time at which source time 0 would play
        dialogueCues(ctx, t, s.dialogue.cues, (src) => zero + src);
      } else if (tm) dialogueSubtitle(ctx, t, s.dialogue, tm.line_start - s.start, tm.line_end - s.start);
      else dialogueSubtitle(ctx, t, s.dialogue, s.vo_start - s.start, s.vo_end - s.start);
    }
    if (s.whois) whoisStrap(ctx, s.whois, strapAlpha(t, d));
    if (s.source) sourceTag(ctx, s.source, strapAlpha(t, d, 0.8));
    // drawings carry their own CANLANDIRMA tag
    if (s.tag && !(s.type === 'drawing' && s.tag === 'CANLANDIRMA')) tagLabel(ctx, s.tag, strapAlpha(t, d, 0.2));
    if (captions) drawCaptions(ctx, captions, T);
    vignette(ctx, finish.vignette);
    grain(ctx, Math.round(T * fps), finish.grain, finish.flicker);
    // default (siyaset): dip to black between shots. ep.transitions === 'cut' (video essay): hard cuts; only shots
    // marked `dip: true` (act openings) dip in, and the shot before them dips out.
    const dips = (a, b) => (ep.transitions === 'cut' ? Boolean(b?.dip) : !sameSrc(a, b));
    const dipIn = dips(shots[i - 1], s) ? 1 - seg(t, 0, 0.25) : 0;
    const dipOut = dips(s, shots[i + 1]) ? seg(t, d - 0.2, d) : 0;
    black(ctx, Math.max(dipIn, dipOut));
    if (g.p.fx === 'flash') {
      const f = Math.floor((T - g.start) * fps + 1e-6);
      if (f < FLASH.length) {
        ctx.fillStyle = `rgba(255,255,255,${FLASH[f]})`;
        ctx.fillRect(0, 0, W, H);
      }
    }
  }

  return { fps, width, height, look: finish, SHOT_TYPES, shots, segs, segIndexAt, renderAt };
}
