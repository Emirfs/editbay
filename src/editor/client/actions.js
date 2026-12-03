// Edit commands shared by the keyboard, the timeline and the inspector.
import { edit, partSource, select, store } from './store.js';
import { toast } from './ui.js';

/** Cut transitions that take a `punch: {scale, frames, x, y}` (compose.js checkPunch). */
export const PUNCH_FX = ['punchIn', 'punchOut'];

const r3 = (v) => Number(v.toFixed(3));
const r4 = (v) => Number(v.toFixed(4));

/** "Cut here": a new cut at T (frame-snapped) copying the part under T; a clip's `in` continues the picture. */
export function splitAt(T) {
  const comp = store.comp;
  if (!comp) return;
  const g = comp.segs[comp.segIndexAt(T)], s = g.s, fps = comp.fps;
  const tp = Math.round(T * fps) / fps - s.start; // shot time of the new cut, on an output frame
  if (tp - g.p.at < 1 / fps - 1e-6 || g.p.end - tp < 1 / fps - 1e-6 || tp > s.d - 1 / fps) {
    toast('Cannot cut here: first or last frame of the part');
    return;
  }
  const part = s.parts.indexOf(g.p);
  edit(() => {
    const src = partSource(s.id, part);
    const copy = structuredClone(src.spec);
    delete copy.cuts;
    delete copy.kinetic; // shot-level overlays stay on the base
    if (!src.cut) delete copy.text;
    if (copy.type === 'clip') copy.in = r3((src.spec.in ?? 0) + (tp - g.p.at) * (src.spec.rate ?? 1));
    const cuts = src.es.shot.cuts ?? [];
    cuts.push({ at: r4(tp), shot: copy });
    cuts.sort((a, b) => a.at - b.at);
    src.es.shot.cuts = cuts;
  });
  select({ shot: s.id, part: part + 1 });
}

/** Delete the selected cut. The base of a shot with cuts gives way to the first cut (which then starts at 0). */
export function deleteSelected() {
  const sel = store.sel;
  if (!sel) return;
  const src = partSource(sel.shot, sel.part);
  if (!src) return;
  const cuts = src.es.shot.cuts;
  if (!src.cut && !cuts?.length) {
    toast('The only part of a shot cannot be deleted');
    return;
  }
  edit(() => {
    if (src.cut) {
      cuts.splice(cuts.indexOf(src.cut), 1);
      if (!cuts.length) delete src.es.shot.cuts;
    } else {
      const first = cuts[0];
      if (first.shot.type === 'clip') first.shot.in = Math.max(0, r3((first.shot.in ?? 0) - first.at * (first.shot.rate ?? 1)));
      first.at = 0;
    }
  });
  select({ shot: sel.shot, part: Math.max(0, sel.part - (src.cut ? 1 : 0)) });
}

/** Change fields of the selected part's spec / cut / episode shot via fn({ es, cut, spec }). */
export function editPart(sel, fn) {
  edit(() => {
    const src = partSource(sel.shot, sel.part);
    if (src) fn(src);
  }, { source: 'inspector' });
}

/** Set obj[key] = v, deleting it when v is undefined / '' / NaN. */
export function setOrDelete(obj, key, v) {
  if (v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v))) delete obj[key];
  else obj[key] = v;
}
