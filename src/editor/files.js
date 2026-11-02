// File responses for the editor server: Content-Type, ETag / Last-Modified, HTTP Range (single range; <video> and
// <audio> seeking), If-Range, atomic writes and path containment.
import { renameSync, statSync, writeFileSync } from 'node:fs';
import { extname, isAbsolute, relative, resolve } from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.mp3': 'audio/mpeg',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
  '.bmp': 'image/bmp', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2',
};
export const mimeOf = (file) => MIME[extname(file).toLowerCase()] ?? 'application/octet-stream';

export const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
export const notFound = (what = 'bulunamadı') => json({ error: what }, 404);

/** `rel` (URL-decoded, '/'-separated) inside `base`, or null when it escapes it. */
export function safeJoin(base, rel) {
  const p = resolve(base, rel);
  const r = relative(base, p);
  return r && !r.startsWith('..') && !isAbsolute(r) ? p : null;
}

/** Write a file atomically (temp file + rename; retried because OneDrive / readers can hold the target briefly). */
export function writeAtomic(file, data) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, data);
  renameRetry(tmp, file);
}

/** renameSync with retries (Windows: EPERM / EBUSY while another process has the target open). */
export function renameRetry(from, to) {
  for (let i = 0; ; i++) {
    try { return renameSync(from, to); } catch (e) {
      if (i >= 40 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      Bun.sleepSync(50);
    }
  }
}

/** Serve `file` for GET/HEAD with Range support; 404 when missing. */
export function serveFile(req, file, { type, cache = 'no-cache' } = {}) {
  let st;
  try { st = statSync(file); } catch { return notFound(); }
  if (!st.isFile()) return notFound();
  const size = st.size;
  const etag = `"${size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  const lastModified = new Date(st.mtimeMs).toUTCString();
  const headers = {
    'Content-Type': type ?? mimeOf(file), 'Accept-Ranges': 'bytes', ETag: etag, 'Last-Modified': lastModified,
    'Cache-Control': cache,
  };
  if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
  const range = req.headers.get('range');
  const ifRange = req.headers.get('if-range');
  const m = range && (!ifRange || ifRange === etag || ifRange === lastModified) ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
  if (m && (m[1] || m[2])) {
    let start, end;
    if (m[1] === '') { start = Math.max(0, size - Number(m[2])); end = size - 1; }
    else { start = Number(m[1]); end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1; }
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
    }
    const h = { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) };
    return new Response(req.method === 'HEAD' ? null : Bun.file(file).slice(start, end + 1), { status: 206, headers: h });
  }
  const h = { ...headers, 'Content-Length': String(size) };
  return new Response(req.method === 'HEAD' ? null : Bun.file(file), { headers: h });
}
