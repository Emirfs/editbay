// 540p edit proxies of the episode's videos in build/<id>/editor/proxy/<src>.mp4: a background queue (files the
// episode uses first, in order of first use), 2 ffmpeg processes at a time, progress as `proxy` events.
// A proxy is fresh when it is newer than its source and has the same duration (+-0.1 s).
import { existsSync, mkdirSync, statSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { run } from './ffmpeg.js';
import { renameRetry } from './files.js';

const CONCURRENT = 2;
const ARGS = ['-vf', 'scale=-2:540', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-g', '12', '-keyint_min', '12',
  '-sc_threshold', '0', '-pix_fmt', 'yuv420p', '-an', '-movflags', '+faststart'];

/**
 * createProxies({ dir, probes, media: async () => scanMedia list, used: () => Map src -> order, send })
 *   -> { fileOf(src), isFresh(item), refresh(), status() }
 */
export function createProxies({ dir, probes, media, used, send }) {
  const fresh = new Map(); // src -> 'srcMtime|srcSize|proxyMtime|proxySize' of a verified proxy
  const failed = new Map(); // src -> { error, key } (not retried until the source changes)
  const fail = (item, error) => failed.set(item.src, { error, key: `${item.mtimeMs}|${item.size}` });
  let queue = []; // media items waiting
  const running = new Map(); // src -> { pct, item }
  let done = 0;
  const stats = { files: 0, sourceSeconds: 0, wallSeconds: 0 };
  let lastProgress = 0;

  const fileOf = (src) => join(dir, `${src}.mp4`);
  const key = (item, pst) => `${item.mtimeMs}|${item.size}|${pst.mtimeMs}|${pst.size}`;
  const statOr = (f) => { try { return statSync(f); } catch { return null; } };

  /** Sync check used per request: the proxy verified earlier is still the same file and the source is unchanged. */
  function isFresh(item) {
    const pst = statOr(fileOf(item.src));
    return !!pst && fresh.get(item.src) === key(item, pst);
  }

  /** Probe an existing proxy file; records it as fresh when it matches the source. */
  async function verify(item) {
    const pst = statOr(fileOf(item.src));
    if (!pst || pst.mtimeMs <= item.mtimeMs) return false;
    const info = await probes.get(fileOf(item.src), pst);
    const want = item.vdur ?? item.duration;
    if (!info?.duration || !want || Math.abs(info.duration - want) > 0.1) return false;
    fresh.set(item.src, key(item, pst));
    return true;
  }

  function status(extra = {}) {
    return {
      total: done + queue.length + running.size, done, pending: queue.length,
      running: [...running].map(([src, r]) => ({ src, pct: Math.round(r.pct * 1000) / 10 })),
      failed: [...failed].map(([src, f]) => ({ src, error: f.error })),
      stats: { ...stats, secondsPerSourceMinute: stats.sourceSeconds ? (stats.wallSeconds / stats.sourceSeconds) * 60 : null },
      ...extra,
    };
  }
  const emit = (extra) => send('proxy', { progress: status(extra) });

  async function convert(item) {
    const out = fileOf(item.src), tmp = `${out}.${process.pid}.tmp`;
    mkdirSync(dirname(out), { recursive: true });
    const r = { pct: 0, item };
    running.set(item.src, r);
    emit({ started: item.src });
    const t0 = performance.now();
    const dur = item.vdur ?? item.duration ?? 0;
    const { code, err } = await run(['ffmpeg', '-y', '-v', 'error', '-nostats', '-progress', 'pipe:1', '-i', item.file,
      ...ARGS, '-f', 'mp4', tmp], {
      onOut(line) {
        const m = /^out_time_us=(\d+)/.exec(line);
        if (!m || !dur) return;
        r.pct = Math.min(1, Number(m[1]) / 1e6 / dur);
        const now = Date.now();
        if (now - lastProgress > 1000) { lastProgress = now; emit(); }
      },
    });
    running.delete(item.src);
    done++;
    const wall = (performance.now() - t0) / 1000;
    if (code || !existsSync(tmp)) {
      try { unlinkSync(tmp); } catch { /* nothing written */ }
      fail(item, err.trim().split('\n').pop() || `ffmpeg exit ${code}`);
      console.error(`proxy ${item.src} failed: ${failed.get(item.src).error}`);
      emit({ failedSrc: item.src });
      return;
    }
    renameRetry(tmp, out);
    stats.files++; stats.sourceSeconds += dur; stats.wallSeconds += wall;
    const ok = await verify(item);
    if (!ok) fail(item, 'proxy duration does not match the source');
    console.log(`proxy ${item.src}: ${dur.toFixed(1)} s source in ${wall.toFixed(1)} s (${(wall / dur * 60).toFixed(1)} s/min)`);
    emit(ok ? { ready: item.src } : { failedSrc: item.src });
  }

  function pump() {
    while (running.size < CONCURRENT && queue.length) {
      const item = queue.shift();
      convert(item).catch((e) => console.error('proxy', item.src, e)).finally(pump);
    }
  }

  let refreshing = null;
  /** Rescan media, verify existing proxies, (re)build the queue in priority order and run it. */
  async function refresh() {
    if (refreshing) return refreshing;
    refreshing = (async () => {
      const items = (await media()).filter((m) => m.kind === 'video' && m.duration);
      const order = used();
      const todo = [];
      for (const item of items) {
        if (running.has(item.src) || isFresh(item)) continue;
        if (failed.has(item.src) && failed.get(item.src).key === `${item.mtimeMs}|${item.size}`) continue;
        if (await verify(item)) continue;
        todo.push(item);
      }
      const rank = (m) => (order.has(m.src) ? order.get(m.src) : 1e9);
      todo.sort((a, b) => rank(a) - rank(b) || (a.src < b.src ? -1 : 1));
      queue = todo;
      emit();
      pump();
    })().finally(() => { refreshing = null; });
    return refreshing;
  }

  return { fileOf, isFresh, refresh, status };
}
