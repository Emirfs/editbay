// <episode>/yorumlar.json: time-stamped comments between the owner ("kanal") and the AI assistant ("ai"; "claude" is
// the same role in older files). The assistant edits the file too (src/cli.js yanitla, or by hand), so every operation
// re-reads it from disk (sync read-modify-write, so requests inside this server never interleave) and writes atomically.
import { readFileSync } from 'node:fs';
import { writeAtomic } from './files.js';

export const AUTHORS = ['kanal', 'ai', 'claude'];
export const STATUSES = ['acik', 'yapildi', 'soru'];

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
    try { data = JSON.parse(text); } catch (e) { throw new CommentError(500, `yorumlar.json okunamadı: ${e.message}`); }
    if (!Array.isArray(data?.comments)) throw new CommentError(500, 'yorumlar.json: "comments" dizisi yok');
    return data;
  }
  function save(data) {
    writeAtomic(file, `${JSON.stringify(data, null, 2)}\n`);
    onWrite();
  }
  const find = (data, id) => data.comments.find((c) => c.id === id) ?? (() => { throw new CommentError(404, `yorum yok: ${id}`); })();

  function checkFields(b) {
    if ('t0' in b && !isTime(b.t0)) bad('t0 saniye olmalı');
    if ('t1' in b && b.t1 !== null && !isTime(b.t1)) bad('t1 saniye ya da null olmalı');
    if ('shot' in b && b.shot !== null && typeof b.shot !== 'string') bad('shot metin ya da null olmalı');
    if ('text' in b && (typeof b.text !== 'string' || !b.text.trim())) bad('text boş olamaz');
    if ('author' in b && !AUTHORS.includes(b.author)) bad(`author: ${AUTHORS.join(' | ')}`);
    if ('status' in b && !STATUSES.includes(b.status)) bad(`status: ${STATUSES.join(' | ')}`);
    if ('before' in b && b.before !== null && typeof b.before !== 'string') bad('before dosya adı ya da null olmalı');
  }

  return {
    list: () => load(),
    create(b) {
      checkFields(b ?? {});
      if (!isTime(b?.t0)) bad('t0 gerekli');
      if (typeof b.text !== 'string') bad('text gerekli');
      const data = load();
      const now = new Date().toISOString();
      let id;
      do id = newId(); while (data.comments.some((c) => c.id === id));
      const c = {
        id, t0: b.t0, t1: b.t1 ?? null, shot: b.shot ?? null, text: b.text, author: b.author ?? 'kanal',
        status: b.status ?? 'acik', created: now, updated: now, replies: [], before: b.before ?? null,
      };
      data.comments.push(c);
      save(data);
      return c;
    },
    update(id, b) {
      checkFields(b ?? {});
      if (b.reply !== undefined) {
        if (typeof b.reply?.text !== 'string' || !b.reply.text.trim()) bad('reply.text boş olamaz');
        if (!AUTHORS.includes(b.reply.author ?? 'kanal')) bad(`reply.author: ${AUTHORS.join(' | ')}`);
      }
      const data = load();
      const c = find(data, id);
      for (const k of ['text', 'status', 't0', 't1', 'shot', 'before']) if (k in b) c[k] = b[k];
      const now = new Date().toISOString();
      if (b.reply) (c.replies ??= []).push({ author: b.reply.author ?? 'kanal', text: b.reply.text, at: now });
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
