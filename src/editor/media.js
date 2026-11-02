// Media files of the episode (every video / image under media_dir) with ffprobe metadata cached in
// build/<id>/editor/media.json by path + size + mtime, which sources the episode uses, and thumbnails.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { limiter, probe, run } from './ffmpeg.js';
import { renameRetry, writeAtomic } from './files.js';

const VIDEO = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi']);
const IMAGE = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp']);

/** 'video' | 'image' by file extension, else null (not a media file). */
export function mediaKind(name) {
  const ext = extname(name).toLowerCase();
  return VIDEO.has(ext) ? 'video' : IMAGE.has(ext) ? 'image' : null;
}

/** Every file under `dir` whose kind(name) is truthy: [{ src ('/'-separated, relative), file, kind, size, mtimeMs }]
 *  sorted by src. */
function listFiles(dir, kindOf) {
  const out = [];
  const walk = (d, rel) => {
    let names;
    try { names = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const n of names) {
      const p = join(d, n.name), src = rel ? `${rel}/${n.name}` : n.name;
      if (n.isDirectory()) { walk(p, src); continue; }
      const kind = kindOf(n.name);
      if (!kind) continue;
      const st = statSync(p);
      out.push({ src, file: p, kind, size: st.size, mtimeMs: st.mtimeMs });
    }
  };
  walk(dir, '');
  return out.sort((a, b) => (a.src < b.src ? -1 : 1));
}

/** Every media file under `dir` (video / image). */
export const listMediaFiles = (dir) => listFiles(dir, mediaKind);

/** Files toon shots load from `dir`: rig JSON ('rig') and images ('image'). */
export const listToonFiles = (dir) => listFiles(dir, (name) => (extname(name).toLowerCase() === '.json' ? 'rig'
  : mediaKind(name) === 'image' ? 'image' : null));

/** Map src -> order of first use for every "src" string anywhere in the episode (shots, cuts, dialogue, ...). */
export function usedSources(ep) {
  const used = new Map();
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      if (typeof v.src === 'string' && !used.has(v.src)) used.set(v.src, used.size);
      Object.values(v).forEach(walk);
    }
  };
  walk(ep?.shots);
  return used;
}

const PROBE_VERSION = 2; // bump when probe() returns new fields (2: fps)

/** ffprobe with a persistent cache keyed by absolute path + size + mtime (+ PROBE_VERSION). */
export function createProbeCache(cacheFile) {
  let cache = {};
  try { cache = JSON.parse(readFileSync(cacheFile, 'utf8')); } catch { /* first run */ }
  const inflight = new Map();
  const lim = limiter(4);
  let saveTimer = null;
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      mkdirSync(dirname(cacheFile), { recursive: true });
      writeAtomic(cacheFile, JSON.stringify(cache));
    }, 300);
  };
  /** Cached probe of `file` with its stat; null if the probe fails. */
  async function get(file, st = statSync(file)) {
    const hit = cache[file];
    if (hit && hit.v === PROBE_VERSION && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit.info;
    const key = `${file}|${st.size}|${st.mtimeMs}`;
    if (!inflight.has(key)) {
      inflight.set(key, lim(async () => {
        try {
          const info = await probe(file);
          cache[file] = { v: PROBE_VERSION, size: st.size, mtimeMs: st.mtimeMs, info };
          save();
          return info;
        } catch (e) {
          console.error(e.message);
          return null;
        } finally { inflight.delete(key); }
      }));
    }
    return inflight.get(key);
  }
  return { get };
}

/** [{ src, kind, duration, width, height, fps, file, size, mtimeMs, vdur }] for every media file (probed in parallel). */
export async function scanMedia(dir, probes) {
  const files = listMediaFiles(dir);
  return Promise.all(files.map(async (f) => {
    const info = await probes.get(f.file, f);
    const video = f.kind === 'video';
    return { ...f, duration: video ? info?.duration ?? null : null, width: info?.width ?? null,
      height: info?.height ?? null, fps: video ? info?.fps ?? null : null, vdur: info?.vdur ?? null };
  }));
}

/** Thumbnails: 320 px wide JPEG of `src` at t seconds, decoded from `input` (the proxy when fresh, else `orig`),
 *  cached as <thumbs>/<src>@<t>.jpg until the original changes. */
export function createThumbs(thumbDir) {
  const lim = limiter(3);
  const inflight = new Map();
  return async function thumb({ src, orig, input, t, isVideo }) {
    const tt = isVideo ? Math.max(0, Math.round(t * 100) / 100) : 0;
    const out = join(thumbDir, `${src}@${tt.toFixed(2)}.jpg`);
    if (existsSync(out) && statSync(out).mtimeMs >= statSync(orig).mtimeMs) return out;
    if (!inflight.has(out)) {
      inflight.set(out, lim(async () => {
        mkdirSync(dirname(out), { recursive: true });
        const tmp = `${out}.${process.pid}.tmp`;
        const seek = isVideo ? ['-ss', String(tt)] : [];
        const { code, err } = await run(['ffmpeg', '-y', '-v', 'error', ...seek, '-i', input, '-frames:v', '1',
          '-vf', 'scale=320:-2', '-q:v', '4', '-f', 'image2', tmp]);
        if (code || !existsSync(tmp)) throw new Error(`thumb ${src}@${tt}: ${err.trim() || 'no frame'}`);
        renameRetry(tmp, out);
        return out;
      }).finally(() => inflight.delete(out)));
    }
    return inflight.get(out);
  };
}
