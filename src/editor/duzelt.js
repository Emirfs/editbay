// Automatic fixes for the edit problems lint.js finds, applied to episode.json (with a backup in _gecmis/).
// Usage (from the repository; add --root <workspace> for another workspace):
//   bun src/editor/duzelt.js <episode-id>            dry run: what would change, per rule
//   bun src/editor/duzelt.js <episode-id> --apply    write episode.json (then rebuild the audio: build_essay --offline)
//   --only surekli,zoom,punch,kesme,diyalog          a subset of the rules
// Needs build/<id>/analiz/ (araclar/analiz.py): kesmeler.json (source cuts), yuzler.json (faces), diyalog.json (whisper).
// Rules, in this order:
//   surekli  a cut that only continues the same footage (same file, no jump) inside one shot is removed, so the picture
//            plays on instead of zooming into the same image again; across shots the camera continues (push <-> pull,
//            same focus) instead of restarting.
//   zoom     fast zooms (in / out / snap) become slow push / pull aimed at the largest face at mid-span.
//   punch    punch cuts get 12 frames (0.4 s), scale 1.10, and scale about the largest face.
//   kesme    a clip span that shows a < 0.8 s sliver of another camera angle (a hard cut inside the source compilation)
//            is slid to the nearest source time where it fits inside clean shots, if that range is free.
//   diyalog  show lines take whisper's in/out and TV-subtitle cues, a J-cut (pre 0.3 s / post 0.4 s, lead >= 0.45 s),
//            and the show picture is synced to its own audio.
import { join } from 'node:path';
import { createComposition } from '../belgesel/compose.js';
import { cliArgs } from '../lib/workspace.js';
import { facesAt } from './lint.js';
import { projectPaths, readJson, writeEpisode } from './project.js';

const RULES = ['surekli', 'zoom', 'punch', 'kesme', 'diyalog'];
const MIN_PIECE = 0.8;
const FAST = { in: 'push', snap: 'push', out: 'pull' };
const OPPOSITE = { push: 'pull', pull: 'push' };
const PUNCH = { frames: 12, scale: 1.1 };
const DLG = { pre: 0.3, post: 0.4, lead: 0.45, match: 0.75, maxShift: 0.25 };
const OVERLAP = 0.05;

const args = cliArgs();
const id = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--only');
if (!id) throw new Error('usage: bun src/editor/duzelt.js <episode-id> [--apply] [--only surekli,zoom,punch,kesme,diyalog]');
const apply = args.includes('--apply');
const onlyArg = args[args.indexOf('--only') + 1];
const only = args.includes('--only') ? new Set(onlyArg.split(',')) : new Set(RULES);
for (const r of only) if (!RULES.includes(r)) throw new Error(`--only: unknown rule "${r}" (${RULES.join(', ')})`);

const P = projectPaths(id);
const ep = readJson(P.episode), tl = readJson(P.timeline);
if (!ep || !tl) throw new Error(`missing ${P.episode} or ${P.timeline}`);
const analysis = Object.fromEntries(['kesmeler', 'yuzler', 'diyalog'].map((k) => [k, readJson(join(P.analysis, `${k}.json`))]));
for (const [k, v] of Object.entries(analysis)) if (!v) console.warn(`(no ${k}.json: rules that need it are skipped; run araclar/analiz.py)`);

const next = structuredClone(ep);
const shotById = new Map(next.shots.map((s) => [s.id, s]));
const log = Object.fromEntries(RULES.map((r) => [r, []]));
const r2 = (x) => Math.round(x * 100) / 100;
const r3 = (x) => Math.round(x * 1000) / 1000;

/** The episode-side spec of a composed part: { spec (shot spec object), cut (cut entry or null) } inside `next`. */
function specOf(g) {
  const es = shotById.get(g.s.id);
  const cut = (es.shot.cuts ?? []).find((c) => Math.abs(c.at - g.p.at) < 1e-6) ?? null;
  return cut ? { spec: cut.shot, cut } : { spec: es.shot, cut: null };
}
const isClip = (g) => g.p.type === 'clip';
const rate = (g) => g.p.props.rate ?? 1;
const inOf = (g) => g.p.props.in ?? 0;
const outOf = (g) => inOf(g) + (g.end - g.start) * rate(g);
/** Largest confident face (frame fractions) in the source at time t, or null. */
function faceAt(src, t) {
  const faces = facesAt(analysis.yuzler?.[src], t, comp);
  if (!faces?.length) return null;
  return faces.reduce((a, b) => (b.w * b.h * b.score > a.w * a.h * a.score ? b : a));
}
const continuing = (a, b) => a && b && isClip(a) && isClip(b) && a.p.props.src === b.p.props.src && Math.abs(inOf(b) - outOf(a)) < 0.1;

// --- surekli (1/2): drop cuts that only continue the same footage inside a shot ----------------------------------
if (only.has('surekli')) {
  const comp = createComposition(next, tl, { warn: () => {} });
  comp.segs.forEach((g, k) => {
    const prev = comp.segs[k - 1];
    if (!prev || prev.s !== g.s || !continuing(prev, g)) return;
    const { spec, cut } = specOf(g);
    if (!cut || spec.kinetic || spec.text) return; // the cut carries its own words: keep it
    const es = shotById.get(g.s.id);
    es.shot.cuts = es.shot.cuts.filter((c) => c !== cut);
    if (!es.shot.cuts.length) delete es.shot.cuts;
    log.surekli.push(`${g.s.id}: cut at ${cut.at}s (${cut.fx ?? 'no fx'}) merged into the previous part`);
  });
}

// the remaining rules work on the merged structure
let comp = createComposition(next, tl, { warn: () => {} });

// --- zoom: fast zooms -> slow push / pull aimed at a face ---------------------------------------------------------
if (only.has('zoom')) {
  for (const g of comp.segs) {
    if (!isClip(g) || !FAST[g.p.props.zoom]) continue;
    const { spec } = specOf(g);
    const face = faceAt(spec.src, inOf(g) + ((g.end - g.start) / 2) * rate(g));
    const was = spec.zoom;
    spec.zoom = FAST[was];
    if (face) {
      spec.from = { ...spec.from, x: r3(face.x), y: r3(face.y) };
      spec.to = { ...spec.to, x: r3(face.x), y: r3(face.y) };
    }
    log.zoom.push(`${g.s.id}@${g.p.at}s: ${was} -> ${spec.zoom}${face ? ` at face (${r2(face.x)}, ${r2(face.y)})` : ''}`);
  }
}

// --- punch: slower, smaller, about the face ----------------------------------------------------------------------
if (only.has('punch')) {
  for (const g of comp.segs) {
    if (g.p.fx !== 'punchIn' && g.p.fx !== 'punchOut') continue;
    const { spec, cut } = specOf(g);
    const face = isClip(g) ? faceAt(spec.src, inOf(g)) : null;
    cut.punch = { ...PUNCH, ...(face ? { x: r3(face.x), y: r3(face.y) } : {}) };
    log.punch.push(`${g.s.id}@${g.p.at}s: ${g.p.fx} 12 frames x1.10${face ? ` at face (${r2(face.x)}, ${r2(face.y)})` : ''}`);
  }
}

// --- surekli (2/2): across shots, keep the camera moving instead of restarting -----------------------------------
if (only.has('surekli')) {
  comp = createComposition(next, tl, { warn: () => {} });
  comp.segs.forEach((g, k) => {
    const prev = comp.segs[k - 1];
    if (!prev || prev.s === g.s || !continuing(prev, g)) return;
    const a = specOf(prev).spec, { spec } = specOf(g);
    const focus = { x: a.from?.x ?? 0.5, y: a.from?.y ?? 0.5 };
    if (OPPOSITE[a.zoom]) {
      spec.zoom = OPPOSITE[a.zoom];
      spec.from = { ...spec.from, ...focus };
      spec.to = { ...spec.to, ...focus };
    } else if (!a.zoom) { // plain creep z -> z + 0.04: continue it
      const z = (a.to?.z ?? (a.from?.z ?? 1) + 0.04);
      delete spec.zoom;
      spec.from = { ...focus, z: r3(z) };
      spec.to = { ...focus, z: r3(z + 0.04) };
    } else return;
    log.surekli.push(`${g.s.id}: continues ${prev.s.id}'s footage; camera ${spec.zoom ?? 'creep'} from the same focus`);
  });
}

// --- media uses (for kesme / diyalog moves): every source range on screen, as main.js checks them ------------------
function usesOf(c) {
  const uses = [];
  c.segs.forEach((g, k) => {
    if (!isClip(g)) return;
    const free = g.s.callback || c.segs[k - 1]?.p.props.src === g.p.props.src;
    uses.push({ g, src: g.p.props.src, a: inOf(g), b: outOf(g), free });
  });
  for (const s of c.shots) {
    const dl = s.dialogue;
    if (dl && !c.segs.some((g) => g.s === s && g.p.props.src === dl.src)) uses.push({ g: null, s, src: dl.src, a: dl.in, b: dl.out, free: s.callback });
  }
  return uses;
}
const clash = (uses, self, src, a, b) => uses.find((u) => u.src === src && u.g !== self && !u.free && a < u.b - OVERLAP && b > u.a + OVERLAP);

// --- kesme: slide spans off slivers of other camera angles ---------------------------------------------------------
if (only.has('kesme') && analysis.kesmeler) {
  comp = createComposition(next, tl, { warn: () => {} });
  const uses = usesOf(comp);
  comp.segs.forEach((g, k) => {
    if (!isClip(g)) return;
    const src = g.p.props.src, info = analysis.kesmeler[src];
    if (!info) return;
    const synced = g.s.dialogue?.src === src; // lip sync wins over a clean edit: leave it to the diyalog rule / owner
    if (synced || continuing(comp.segs[k - 1], g) || continuing(g, comp.segs[k + 1])) return;
    const span = outOf(g) - inOf(g);
    const minPiece = (a) => {
      const inner = info.cuts.filter((c) => c > a + 1e-3 && c < a + span - 1e-3);
      const marks = [a, ...inner, a + span];
      return Math.min(...marks.slice(1).map((m, j) => m - marks[j]));
    };
    if (minPiece(inOf(g)) >= MIN_PIECE) return;
    const near = info.cuts.filter((c) => Math.abs(c - inOf(g)) < 10);
    const cands = [...near.map((c) => c + 0.02), ...near.map((c) => c - span - 0.02)]
      .filter((a) => a >= 0 && a + span <= info.duration - 0.05 && minPiece(a) >= MIN_PIECE && !clash(uses, g, src, a, a + span))
      .sort((p, q) => Math.abs(p - inOf(g)) - Math.abs(q - inOf(g)));
    if (!cands.length) { log.kesme.push(`${g.s.id}@${g.p.at}s: sliver at ${r2(inOf(g))}s in ${src}, no free clean range nearby (left for the owner)`); return; }
    const { spec } = specOf(g);
    const was = spec.in ?? 0;
    spec.in = r3(cands[0]);
    const u = uses.find((x) => x.g === g);
    if (u) { u.a = spec.in; u.b = spec.in + span; }
    log.kesme.push(`${g.s.id}@${g.p.at}s: in ${r2(was)} -> ${r2(spec.in)} (${src})`);
  });
}

// --- diyalog: whisper edit points, cues, J-cut, lip sync ------------------------------------------------------------
if (only.has('diyalog') && analysis.diyalog) {
  comp = createComposition(next, tl, { warn: () => {} });
  const uses = usesOf(comp);
  for (const s of comp.shots) {
    const es = shotById.get(s.id), dl = es.dialogue;
    if (!dl) continue;
    const a = analysis.diyalog[s.id];
    if (!a) { log.diyalog.push(`${s.id}: not in diyalog.json`); continue; }
    if (a.match < DLG.match) { log.diyalog.push(`${s.id}: whisper heard "${a.heard}" (match ${r2(a.match)}): left for the owner`); continue; }
    const old = { in: dl.in, pre: dl.pre ?? 0, lead: es.lead ?? 0 };
    // whisper's word times move with its window; a big jump is more likely a misheard edge than a better cut
    const jumps = [];
    if (Math.abs(a.suggest.in - dl.in) <= DLG.maxShift) dl.in = r3(a.suggest.in); else jumps.push(`in ${r2(dl.in)} kept (whisper says ${r2(a.suggest.in)})`);
    if (Math.abs(a.suggest.out - dl.out) <= DLG.maxShift) dl.out = r3(a.suggest.out); else jumps.push(`out ${r2(dl.out)} kept (whisper says ${r2(a.suggest.out)})`);
    if (a.cues?.length) dl.cues = a.cues.map((c) => ({ start: r3(c.start), end: r3(c.end), text: c.text }));
    dl.pre ??= DLG.pre;
    dl.post ??= DLG.post;
    // the fades of the J-cut stay inside the quiet gaps: no syllable of the previous / next speaker (analiz limits)
    const lim = a.limits ?? {};
    if (lim.end != null) {
      dl.out = r3(Math.min(dl.out, lim.end - 0.03));
      dl.post = r3(Math.max(0, Math.min(dl.post, lim.end - dl.out)));
    }
    if (lim.start != null) {
      if (dl.in < lim.start) dl.in = r3(lim.start);
      dl.pre = r3(Math.max(0, Math.min(dl.pre, dl.in - lim.start)));
    }
    let lead = Math.max(old.lead, DLG.lead);
    // the J-cut picture must not reach back into a sliver of the show's previous camera angle, nor into a range of
    // the file another shot shows (the render refuses a source range on screen twice)
    const srcCuts = analysis.kesmeler?.[dl.src]?.cuts ?? [];
    const others = uses.filter((u) => u.src === dl.src && !u.free && (u.g?.s.id ?? u.s.id) !== s.id);
    const baseSynced = es.shot.type === 'clip' && es.shot.src === dl.src && !(es.shot.cuts?.[0]?.at <= 1e-6);
    const trims = [];
    if (baseSynced) {
      const picStart = dl.in - dl.pre - lead;
      const head = [
        ...srcCuts.filter((c) => c > picStart && c < dl.in - 0.05 && c - picStart < MIN_PIECE).map((c) => c + 0.02),
        ...others.filter((u) => u.b > picStart && u.b < dl.in - 0.05).map((u) => u.b + 0.06),
      ];
      if (head.length) {
        const c = Math.max(...head);
        lead = Math.max(0, dl.in - dl.pre - c);
        if (dl.in - dl.pre - lead < c) dl.pre = r3(Math.max(0.04, dl.in - lead - c));
        trims.push(`head: lead ${r2(lead)}, pre ${dl.pre} (show cut / other use at ${r2(c)})`);
      }
    }
    es.lead = r3(lead);
    // keep every cut where it was relative to the show's audio
    const shift = es.lead - old.lead + dl.pre - old.pre - (dl.in - old.in);
    for (const c of es.shot.cuts ?? []) c.at = r3(c.at + shift);
    // lip sync: the part on screen when the line starts shows the line's own frames (and its continuation follows)
    const lineLocal = es.lead + dl.pre;
    const parts = [{ at: 0, spec: es.shot }, ...(es.shot.cuts ?? []).map((c) => ({ at: c.at, spec: c.shot }))]
      .filter((p, i, all) => i > 0 || !(all[1]?.at <= 1e-6));
    let k = parts.findLastIndex((p) => p.at <= lineLocal + 1e-6);
    const syncs = [];
    if (k >= 0 && parts[k].spec.type === 'clip' && parts[k].spec.src === dl.src) {
      let want = dl.in - (lineLocal - parts[k].at) * (parts[k].spec.rate ?? 1);
      for (; k < parts.length && parts[k].spec.src === dl.src; k++) {
        if (want < 0) break;
        syncs.push(`${parts[k].at}s in ${r2(parts[k].spec.in ?? 0)} -> ${r2(want)}`);
        const nextAt = parts[k + 1]?.at;
        parts[k].spec.in = r3(want);
        if (nextAt == null) break;
        want += (nextAt - parts[k].at) * (parts[k].spec.rate ?? 1);
      }
    }
    // ... nor run on past the show's next cut into a sliver of the next angle (shorten the audio tail / hold)
    const last = parts.at(-1);
    if (last.spec.type === 'clip' && last.spec.src === dl.src) {
      const hold = es.hold ?? 0.55;
      const localEnd = es.lead + dl.pre + (dl.out - dl.in) + dl.post + hold;
      const picEnd = (last.spec.in ?? 0) + (localEnd - last.at) * (last.spec.rate ?? 1);
      const tail = [
        // a show cut at (or just before) the line's end: end our shot on it, the line's audio still runs to `out`
        ...srcCuts.filter((c) => c > dl.out - 0.05 && c < picEnd && picEnd - c < MIN_PIECE).map((c) => Math.max(dl.out, c - 0.02)),
        ...others.filter((u) => u.a < picEnd && u.a > dl.out + 0.05).map((u) => u.a - 0.06),
      ];
      if (tail.length) {
        let need = picEnd - Math.min(...tail);
        const post = Math.max(0, dl.post - need);
        need -= dl.post - post;
        dl.post = r3(post);
        if (need > 0) es.hold = r3(Math.max(0, hold - need));
        trims.push(`tail: post ${dl.post}${need > 0 ? `, hold ${es.hold}` : ''} (show cut / other use at ${r2(Math.min(...tail))})`);
      }
    }
    log.diyalog.push(`${s.id}: in ${r2(old.in)} -> ${r2(dl.in)}, out -> ${r2(dl.out)}, ${dl.cues?.length ?? 0} cues, pre ${dl.pre}, lead ${es.lead}` +
      (shift ? `, cuts shifted ${r2(shift)}s` : '') + (syncs.length ? `; sync ${syncs.join(', ')}` : '') +
      (trims.length ? `; ${trims.join('; ')}` : '') + (jumps.length ? `; ${jumps.join('; ')}` : ''));
  }
}

// --- check and write ---------------------------------------------------------------------------------------------
createComposition(next, tl, { warn: () => {} }); // spec errors fail here, before anything is written
const clashes = [];
{
  const c = createComposition(next, tl, { warn: () => {} });
  const uses = usesOf(c);
  for (const u of uses) {
    const o = !u.free && clash(uses, u.g, u.src, u.a, u.b);
    if (o) clashes.push(`${u.g?.s.id ?? u.s.id} [${r2(u.a)}-${r2(u.b)}] overlaps ${o.g?.s.id ?? o.s.id} [${r2(o.a)}-${r2(o.b)}] in ${u.src}`);
  }
}
for (const r of RULES) {
  if (!only.has(r)) continue;
  console.log(`\n${r}: ${log[r].length}`);
  for (const line of log[r]) console.log(`  ${line}`);
}
if (clashes.length) console.log(`\nsource ranges used twice (${clashes.length / 2}; the render refuses these, fix by hand):\n  ${[...new Set(clashes)].join('\n  ')}`);
if (apply) {
  const name = writeEpisode(P, next);
  console.log(`\nwritten ${P.episode} (backup ${name}); now rebuild the audio: python -X utf8 araclar/build_essay.py ${P.episode} --offline`);
} else console.log('\n(dry run; --apply writes episode.json)');
