// Editor state: the project from the server, the working copy of episode.json, its composition, selection,
// undo/redo and autosave. Panels listen with store.on(event, fn); events: 'project', 'ep', 'comp', 'select',
// 'range', 'save', 'build', 'comments', 'lint', 'analysis', 'media', 'error'.
import { createComposition } from '../../render/compose.js';
import { setVoicePeaks } from '../../render/stick.js';
import { api } from './api.js';

const UNDO_DEPTH = 200;
const SAVE_DELAY = 800;
const listeners = new Map();

export const store = {
  project: null, // last /api/project
  ep: null, // working copy (mutated by edits)
  tl: null,
  comp: null, // last good composition
  compError: null, // message of the last failed compose, null when ep composes
  versions: {},
  comments: [],
  sel: null, // { shot, part } (part = index into the shot's parts)
  range: { in: null, out: null },
  dirty: false, // edits not yet accepted by the server
  saveState: 'saved', // 'saved' | 'saving' | 'error'
  saveError: null,
  build: { state: 'idle' },
  undoStack: [],
  redoStack: [],
  ownVersions: new Set(), // episode mtimes this client wrote (to tell own SSE echoes from outside edits)
  highlight: new Map(), // shot id -> until (performance.now ms)

  on(ev, fn) {
    if (!listeners.has(ev)) listeners.set(ev, new Set());
    listeners.get(ev).add(fn);
  },
  emit(ev, data) {
    for (const fn of listeners.get(ev) ?? []) {
      try { fn(data); } catch (e) { console.error(`store '${ev}' listener:`, e); }
    }
  },
};

/** Compose ep against tl; on failure keep the previous composition and record the error. */
export function recompose() {
  try {
    store.comp = createComposition(store.ep, store.tl, { warn: () => {} });
    store.compError = null;
  } catch (e) {
    store.compError = e.message;
  }
  store.emit('comp');
}

export function setProject(p) {
  store.project = p;
  setVoicePeaks(p.peaks); // stick shots' lip sync
  store.ep = structuredClone(p.ep);
  store.tl = p.tl;
  store.versions = { ...p.versions };
  store.build = p.build ?? { state: 'idle' };
  store.media = new Map((p.media ?? []).map((m) => [m.src, m]));
  recompose();
  store.emit('project');
  store.emit('ep', { external: true });
}

// ---------------------------------------------------------------------------------------------------------------
// selection helpers
// ---------------------------------------------------------------------------------------------------------------

/** Episode entry of a shot id. */
export const epShot = (id) => store.ep.shots.find((s) => s.id === id);

/** Composed seg of the selection (or null). */
export function selectedSeg() {
  const c = store.comp, sel = store.sel;
  if (!c || !sel) return null;
  return c.segs.find((g) => g.s.id === sel.shot && g.s.parts.indexOf(g.p) === sel.part) ?? null;
}

/**
 * Take an outside episode (the assistant edited episode.json): local unsaved edits are dropped, the previous
 * state stays on the undo stack. Returns the ids of the shots that changed.
 */
export function adopt(p) {
  clearTimeout(saveTimer);
  const ids = changedShots(store.ep, p.ep);
  store.undoStack.push(JSON.stringify(store.ep));
  if (store.undoStack.length > UNDO_DEPTH) store.undoStack.shift();
  store.redoStack = [];
  store.dirty = false;
  store.saveState = 'saved';
  store.saveError = null;
  setProject(p);
  store.emit('save');
  const until = performance.now() + 10000;
  for (const id of ids) store.highlight.set(id, until);
  return ids;
}

/**
 * Episode-side objects behind a composed part: { es, cut (the cuts[] entry or null for the base), spec }.
 * The base part is the shot's own `shot`; a cut part is the cuts entry whose `at` matches.
 */
export function partSource(shotId, part) {
  const es = epShot(shotId);
  if (!es) return null;
  const cuts = es.shot.cuts;
  const hasBase = !cuts || !(cuts[0]?.at <= 1e-6);
  if (hasBase && part === 0) return { es, cut: null, spec: es.shot };
  const p = store.comp?.shots.find((s) => s.id === shotId)?.parts[part];
  const cut = p && (cuts ?? []).find((c) => c.at === p.at);
  return cut ? { es, cut, spec: cut.shot } : null;
}

export function select(sel) {
  store.sel = sel;
  store.emit('select');
}

export function setRange(r) {
  store.range = { ...store.range, ...r };
  store.emit('range');
}

// ---------------------------------------------------------------------------------------------------------------
// edits, undo, save
// ---------------------------------------------------------------------------------------------------------------

let saveTimer = null;

/** Apply `fn(ep)` to the working copy as one undoable step; recompose; autosave. */
export function edit(fn, { source } = {}) {
  const before = JSON.stringify(store.ep);
  fn(store.ep);
  if (JSON.stringify(store.ep) === before) return;
  store.undoStack.push(before);
  if (store.undoStack.length > UNDO_DEPTH) store.undoStack.shift();
  store.redoStack = [];
  changed(source);
}

function changed(source) {
  store.dirty = true;
  recompose();
  store.emit('ep', { source });
  scheduleSave();
}

export function undo() {
  if (!store.undoStack.length) return false;
  store.redoStack.push(JSON.stringify(store.ep));
  store.ep = JSON.parse(store.undoStack.pop());
  changed('undo');
  return true;
}

export function redo() {
  if (!store.redoStack.length) return false;
  store.undoStack.push(JSON.stringify(store.ep));
  store.ep = JSON.parse(store.redoStack.pop());
  changed('undo');
  return true;
}

function scheduleSave() {
  clearTimeout(saveTimer);
  store.saveState = 'saving';
  store.emit('save');
  saveTimer = setTimeout(save, SAVE_DELAY);
}

let saving = null;

/** PUT the working copy. 409 -> conflict callback; 422 -> error state (the edit stays local). */
export async function save() {
  clearTimeout(saveTimer);
  if (saving) { await saving; if (!store.dirty) return; }
  const ep = JSON.parse(JSON.stringify(store.ep));
  const sent = JSON.stringify(ep);
  saving = (async () => {
    store.saveState = 'saving';
    store.emit('save');
    let r;
    try { r = await api.saveEpisode(ep, store.versions.ep); } catch (e) { r = { status: 0, data: { error: e.message } }; }
    if (r.ok) {
      store.ownVersions.add(r.data.versions.ep);
      store.versions = { ...store.versions, ...r.data.versions };
      store.project.ep = ep;
      if (JSON.stringify(store.ep) === sent) store.dirty = false;
      store.saveState = store.dirty ? 'saving' : 'saved';
      store.saveError = null;
      if (r.data.build) setBuild(r.data.build);
      if (store.dirty) scheduleSave();
    } else if (r.status === 409) {
      store.saveState = 'error';
      store.saveError = 'The episode changed outside the editor';
      store.emit('conflict', r.data);
    } else {
      store.saveState = 'error';
      store.saveError = r.data?.error ?? `HTTP ${r.status}`;
    }
    store.emit('save');
  })();
  await saving;
  saving = null;
}

/** Keep the local copy: overwrite the outside change (base = its version). */
export function keepMine(versions) {
  store.versions = { ...store.versions, ...versions };
  return save();
}

export function setBuild(b) {
  const was = store.build?.state;
  store.build = { ...store.build, ...b };
  store.emit('build', { was });
}

/** Shot ids whose episode entry differs between two episode states. */
export function changedShots(a, b) {
  const old = new Map(a.shots.map((s) => [s.id, JSON.stringify(s)]));
  return b.shots.filter((s) => old.get(s.id) !== JSON.stringify(s)).map((s) => s.id);
}
