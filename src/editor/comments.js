// <episode>/comments.json: time-stamped comments between the owner ("user") and the AI assistant ("ai"; "claude" is
// the same role in older files). The assistant edits the file too (src/cli.js yanitla, or by hand), so every operation
// re-reads it from disk (sync read-modify-write, so requests inside this server never interleave) and writes atomically.
import { readFileSync } from 'node:fs';
import { writeAtomic } from './files.js';

export const AUTHORS = ['user', 'ai', 'claude'];
export const STATUSES = ['open', 'done', 'question'];

export class CommentError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const bad = (msg) => { throw new CommentError(400, msg); };
const isTime = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const newId = () => Math.random().toString(36).slice(2, 8);

export function createComments(file, onWrite) {
  function load() {
    let text;
    try { text = readFileSync(file, 'utf8'); } catch (e) {
      if (e.code === 'ENOENT') return { comments: [] };
      throw e;
    }
    let data;
    try { data = JSON.parse(text); } catch (e) { throw new CommentError(500, `cannot read comments.json: ${e.message}`); }
    if (!Array.isArray(data?.comments)) throw new CommentError(500, 'comments.json: no "comments" array');
    return data;
  }
  function save(data) {
    writeAtomic(file, `${JSON.stringify(data, null, 2)}\n`);
    onWrite();
  }
  const find = (data, id) => data.comments.find((c) => c.id === id) ?? (() => { throw new CommentError(404, `no such comment: ${id}`); })();

  function checkFields(b) {
    if ('t0' in b && !isTime(b.t0)) bad('t0 must be seconds');
    if ('t1' in b && b.t1 !== null && !isTime(b.t1)) bad('t1 must be seconds or null');
    if ('shot' in b && b.shot !== null && typeof b.shot !== 'string') bad('shot must be a string or null');
    if ('text' in b && (typeof b.text !== 'string' || !b.text.trim())) bad('text cannot be empty');
    if ('author' in b && !AUTHORS.includes(b.author)) bad(`author: ${AUTHORS.join(' | ')}`);
    if ('status' in b && !STATUSES.includes(b.status)) bad(`status: ${STATUSES.join(' | ')}`);
    if ('before' in b && b.before !== null && typeof b.before !== 'string') bad('before must be a file name or null');
  }

  return {
    list: () => load(),
    create(b) {
      checkFields(b ?? {});
      if (!isTime(b?.t0)) bad('t0 is required');
      if (typeof b.text !== 'string') bad('text is required');
      const data = load();
      const now = new Date().toISOString();
      let id;
      do id = newId(); while (data.comments.some((c) => c.id === id));
      const c = {
        id, t0: b.t0, t1: b.t1 ?? null, shot: b.shot ?? null, text: b.text, author: b.author ?? 'user',
        status: b.status ?? 'open', created: now, updated: now, replies: [], before: b.before ?? null,
      };
      data.comments.push(c);
      save(data);
      return c;
    },
    update(id, b) {
      checkFields(b ?? {});
      if (b.reply !== undefined) {
        if (typeof b.reply?.text !== 'string' || !b.reply.text.trim()) bad('reply.text cannot be empty');
        if (!AUTHORS.includes(b.reply.author ?? 'user')) bad(`reply.author: ${AUTHORS.join(' | ')}`);
      }
      const data = load();
      const c = find(data, id);
      for (const k of ['text', 'status', 't0', 't1', 'shot', 'before']) if (k in b) c[k] = b[k];
      const now = new Date().toISOString();
      if (b.reply) (c.replies ??= []).push({ author: b.reply.author ?? 'user', text: b.reply.text, at: now });
      c.updated = now;
      save(data);
      return c;
    },
    remove(id) {
      const data = load();
      const c = find(data, id);
      data.comments = data.comments.filter((x) => x !== c);
      save(data);
      return c;
    },
  };
}
