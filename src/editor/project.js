// Where an episode's files live, their versions (mtimeMs), the timing diff that decides whether a save needs a new
// audio build, and episode.json writes with a backup in <episode>/_gecmis/.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { findEpisodeDir, ROOT } from '../lib/workspace.js';
import { writeAtomic } from './files.js';
import { stringifyLike } from './json_text.js';

export { ROOT };
const HISTORY_KEEP = 200;

export function projectPaths(id) {
  const E = findEpisodeDir(id);
  const B = join(ROOT, 'build', id);
  const editor = join(B, 'editor');
  return {
    E, B, editor,
    episode: join(E, 'episode.json'), comments: join(E, 'yorumlar.json'), history: join(E, '_gecmis'),
    timeline: join(B, 'timeline.json'), audio: join(B, 'audio.wav'), narration: join(B, 'narration.json'),
    peaks: join(B, 'peaks.json'), analysis: join(B, 'analiz'),
    lint: join(editor, 'lint.json'), thumbs: join(editor, 'thumbs'), proxy: join(editor, 'proxy'),
    mediaCache: join(editor, 'media.json'), preview: join(editor, 'preview.m4a'),
  };
}

/** Parsed JSON, or `fallback` when the file is missing or unreadable. */
export function readJson(file, fallback = null) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; }
}

const mtime = (f) => { try { return statSync(f).mtimeMs; } catch { return null; } };
export const versions = (P) => ({ ep: mtime(P.episode), tl: mtime(P.timeline), audio: mtime(P.audio), comments: mtime(P.comments) });

/** media_dir of the episode (relative to the episode folder, absolute allowed). */
export const mediaDirOf = (P, ep) => resolve(P.E, ep?.media_dir ?? 'media');

/** Key-order independent JSON, so re-serialised objects compare equal. */
function canon(v) {
  if (v === undefined) return 'undefined';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
}

const TIMING_TOP = ['voice', 'voices', 'music', 'outro', 'tail', 'fps', 'width', 'height']; // width/height: timeline.json copies them
const TIMING_SHOT = ['vo', 'lines', 'lead', 'hold', 'min', 'dialogue', 'sfx', 'key'];
/** A shot field as far as timing goes: dialogue.cues only place subtitles (renderer + SRT), not audio. */
const timingValue = (s, k) => {
  if (k !== 'dialogue' || !s?.dialogue || typeof s.dialogue !== 'object') return canon(s?.[k]);
  const { cues, ...rest } = s.dialogue;
  return canon(rest);
};
/** Does going from episode `a` to `b` change audio / timeline (needs a build)? */
export function timingChanged(a, b) {
  if (TIMING_TOP.some((k) => canon(a?.[k]) !== canon(b?.[k]))) return true;
  const sa = a?.shots ?? [], sb = b?.shots ?? [];
  if (sa.length !== sb.length) return true;
  return sa.some((s, i) => s.id !== sb[i].id || TIMING_SHOT.some((k) => timingValue(s, k) !== timingValue(sb[i], k)));
}

const pad = (n, w = 2) => String(n).padStart(w, '0');
const stamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${pad(d.getMilliseconds(), 3)}`;
const HISTORY_RE = /^episode-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)-(\d{3})(?:-\d+)?\.json$/;

/** Copy the current episode.json into _gecmis/ (newest HISTORY_KEEP kept); returns the backup's file name. */
function backup(P) {
  if (!existsSync(P.episode)) return null;
  mkdirSync(P.history, { recursive: true });
  const base = `episode-${stamp(new Date())}`;
  let name = `${base}.json`;
  for (let k = 2; existsSync(join(P.history, name)); k++) name = `${base}-${k}.json`;
  copyFileSync(P.episode, join(P.history, name));
  const all = readdirSync(P.history).filter((f) => HISTORY_RE.test(f)).sort().reverse();
  for (const f of all.slice(HISTORY_KEEP)) { try { unlinkSync(join(P.history, f)); } catch { /* next save retries */ } }
  return name;
}

/** Back up and atomically rewrite episode.json (`text` verbatim, else `ep` serialised keeping the current file's
 *  number spellings, see json_text.js, and its line endings); returns the backup name. */
export function writeEpisode(P, ep, text) {
  let old = null;
  try { old = readFileSync(P.episode, 'utf8'); } catch { /* new file */ }
  const eol = old?.includes('\r\n') ? '\r\n' : '\n';
  const name = backup(P);
  writeAtomic(P.episode, text ?? `${stringifyLike(ep, old)}\n`.replaceAll('\n', eol)); // JSON strings never hold raw \n
  return name;
}

/** [{ file, time (ISO), size }] newest first. */
export function listHistory(P) {
  let files;
  try { files = readdirSync(P.history); } catch { return []; }
  return files.map((file) => ({ file, m: HISTORY_RE.exec(file) })).filter((x) => x.m)
    .map(({ file, m }) => {
      const [, y, mo, d, h, mi, s, ms] = m.map(Number);
      return { file, time: new Date(y, mo - 1, d, h, mi, s, ms).toISOString(), size: statSync(join(P.history, file)).size };
    })
    .sort((a, b) => (a.file < b.file ? 1 : -1));
}

/** Path of a history file by name, or null if the name is not a history file. */
export function historyFile(P, file) {
  const f = join(P.history, file);
  return HISTORY_RE.test(file) && existsSync(f) ? f : null;
}
