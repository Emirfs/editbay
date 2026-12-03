// Server-sent events (GET /api/events) and change detection for the editor server.
// Files are watched with fs.watch AND a 1 s stat poll (OneDrive folders can drop watch events); every trigger is
// debounced 150 ms and a target only fires when its signature (mtime + size of its files) differs from the last one.
import { existsSync, readdirSync, statSync, watch } from 'node:fs';
import { join } from 'node:path';

const enc = new TextEncoder();

export function createHub() {
  const clients = new Set();
  /** Broadcast one event to every connected client. */
  function send(event, data = {}) {
    const chunk = enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    for (const c of clients) {
      try { c.enqueue(chunk); } catch { clients.delete(c); }
    }
  }
  /** The SSE response for one client; `server.timeout(req, 0)` keeps Bun from closing the idle stream. */
  function response(req, server) {
    server.timeout(req, 0);
    let ctrl, beat;
    const close = () => { clearInterval(beat); clients.delete(ctrl); };
    const stream = new ReadableStream({
      start(c) {
        ctrl = c;
        clients.add(c);
        c.enqueue(enc.encode('retry: 2000\n: connected\n\n'));
        beat = setInterval(() => {
          try { c.enqueue(enc.encode(': ping\n\n')); } catch { close(); }
        }, 15000);
      },
      cancel: close,
    });
    req.signal?.addEventListener('abort', close);
    return new Response(stream, {
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' },
    });
  }
  return { send, response };
}

/** mtime:size of a file, '-' when missing. */
export function fileSig(file) {
  try { const s = statSync(file); return `${s.mtimeMs}:${s.size}`; } catch { return '-'; }
}

/** Signature of every file under `dir` (recursive). */
export function treeSig(dir) {
  const out = [];
  const walk = (d) => {
    let names;
    try { names = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const n of names) {
      const p = join(d, n.name);
      if (n.isDirectory()) walk(p);
      else out.push(`${p}=${fileSig(p)}`);
    }
  };
  walk(dir);
  return out.sort().join('|');
}

/**
 * createWatcher() -> { add(name, { sig, dirs: [{ dir, recursive }] }, onChange), markOwn(name), sig(name) }.
 * onChange(name) runs (debounced) whenever sig() differs from the last seen value. markOwn(name) records the current
 * signature after the server wrote the file itself, so the watcher does not report that write a second time.
 */
export function createWatcher({ debounce = 150, poll = 1000 } = {}) {
  const targets = new Map();
  const watchers = new Map(); // dir -> { w, names: Set<target>, recursive }

  const check = (t) => {
    t.timer = null;
    t.since = 0;
    const s = t.sig();
    if (s === t.last) return;
    t.last = s;
    try { t.onChange(t.name); } catch (e) { console.error(`watch ${t.name}:`, e); }
  };
  /** Debounce, but fire at least once a second while events keep coming (a file being written for a long time). */
  const schedule = (t) => {
    const now = Date.now();
    if (t.timer && now - t.since > 1000) return;
    if (!t.timer) t.since = now;
    clearTimeout(t.timer);
    t.timer = setTimeout(() => check(t), debounce);
  };

  const unwatch = (entry) => {
    try { entry.w?.close(); } catch { /* already closed */ }
    entry.w = null;
  };
  function watchDir(dir, recursive) {
    if (watchers.get(dir)?.w) return;
    const entry = watchers.get(dir) ?? { w: null, names: new Set(), recursive };
    watchers.set(dir, entry);
    try {
      entry.w = watch(dir, { recursive }, () => {
        // Bun on Windows fires hundreds of events a second once the watched folder is deleted: drop the watcher,
        // the poll notices the change and re-watches when the folder comes back
        if (!existsSync(dir)) unwatch(entry);
        entry.names.forEach((n) => schedule(targets.get(n)));
      });
      entry.w.on('error', () => unwatch(entry));
    } catch { entry.w = null; } // missing folder: the poll retries
  }

  setInterval(() => {
    for (const [dir, e] of watchers) if (!e.w) watchDir(dir, e.recursive);
    for (const t of targets.values()) if (!t.timer && t.sig() !== t.last) schedule(t);
  }, poll).unref?.();

  return {
    add(name, { sig, dirs }, onChange) {
      const t = { name, sig, onChange, last: sig(), timer: null };
      targets.set(name, t);
      for (const { dir, recursive = false } of dirs) {
        watchDir(dir, recursive);
        watchers.get(dir).names.add(name);
      }
    },
    markOwn(name) { const t = targets.get(name); clearTimeout(t.timer); t.timer = null; t.last = t.sig(); },
    sig: (name) => targets.get(name).last,
  };
}
