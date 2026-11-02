// Kurgu Masası: local browser editor for a video essay (live preview without rendering, time-stamped comments for
// the AI assistant, hand edits of episode.json, media upload).
// Usage: bun src/editor/server.js <episode-id> [--port 5170] [--root <workspace>]   -> http://127.0.0.1:5170
// Without an id it lists the projects of the workspace (src/lib/workspace.js).
// Modules: project.js (paths, versions, episode writes + _gecmis), json_text.js (episode.json serialisation keeping
// number spellings), files.js (Range file responses), media.js (media list, thumbnails), proxy.js (540p proxies),
// audio.js (preview.m4a), build.js (offline build), comments.js (yorumlar.json), events.js (SSE + file watching),
// bundle.js (client bundle), lint_host.js (optional lint.js).
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createComposition } from '../belgesel/compose.js';
import { createPreview } from './audio.js';
import { createBuilder } from './build.js';
import { createBundler } from './bundle.js';
import { CommentError, createComments } from './comments.js';
import { createHub, createWatcher, fileSig, treeSig } from './events.js';
import { json, notFound, renameRetry, safeJoin, serveFile } from './files.js';
import { runLint } from './lint_host.js';
import {
  createProbeCache, createThumbs, listMediaFiles, listToonFiles, mediaKind, scanMedia, usedSources,
} from './media.js';
import {
  historyFile, listHistory, mediaDirOf, projectPaths, readJson, ROOT, timingChanged, versions, writeEpisode,
} from './project.js';
import { createProxies } from './proxy.js';
import { APP, cliArgs, listEpisodes } from '../lib/workspace.js';

const argv = cliArgs();
const portAt = argv.indexOf('--port');
const port = portAt >= 0 ? Number(argv[portAt + 1]) : 5170;
const id = argv.find((a, i) => !a.startsWith('--') && (portAt < 0 || i !== portAt + 1));
if (!id || !Number.isInteger(port)) {
  console.error('kullanım: bun run editor <proje-id> [--port 5170] [--root <çalışma-alanı>]');
  const eps = listEpisodes();
  console.error(eps.length ? `\n${ROOT} içindeki projeler:\n${eps.map((e) => `  ${e.id}${e.title ? `  (${e.title})` : ''}`).join('\n')}`
    : `\n${ROOT}/videolar/ içinde proje yok; yeni proje: bun run yeni <proje-id>`);
  process.exit(1);
}

const P = projectPaths(id);
const CLIENT = join(import.meta.dir, 'client');
const FONTS = join(APP, 'assets', 'fonts');
const SRC = join(APP, 'src');
mkdirSync(P.editor, { recursive: true });

const hub = createHub();
const watcher = createWatcher();
const ver = () => versions(P);

// current files (reloaded on change)
const ANALYSIS = ['kesmeler', 'yuzler', 'diyalog'];
const cur = { ep: null, tl: null, analysis: null, lint: [] };
const loadEp = () => { cur.ep = readJson(P.episode); };
const loadTl = () => { cur.tl = readJson(P.timeline); };
const loadAnalysis = () => {
  cur.analysis = Object.fromEntries(ANALYSIS.map((k) => [k, readJson(join(P.analysis, `${k}.json`))]));
};
loadEp(); loadTl(); loadAnalysis();
const mediaDir = () => mediaDirOf(P, cur.ep);

// lint: serialised, one rerun queued at most
let linting = null, lintAgain = false;
function lint() {
  if (linting) { lintAgain = true; return; }
  linting = (async () => {
    do {
      lintAgain = false;
      cur.lint = await runLint({ ep: cur.ep, tl: cur.tl, analysis: cur.analysis });
    } while (lintAgain);
    writeFileSync(P.lint, JSON.stringify(cur.lint, null, 2));
    hub.send('lint', { lint: cur.lint });
  })().catch((e) => console.error('lint:', e)).finally(() => { linting = null; });
}

// media, proxies, thumbnails, preview audio
const probes = createProbeCache(P.mediaCache);
const media = () => scanMedia(mediaDir(), probes);
const proxies = createProxies({ dir: P.proxy, probes, media, used: () => usedSources(cur.ep), send: hub.send });
const thumb = createThumbs(P.thumbs);
const builder = createBuilder({
  root: ROOT, episode: P.episode,
  onState: (build) => hub.send('build', { build }),
  onDone: () => { preview.refresh(); },
});
const preview = createPreview({
  wav: P.audio, out: P.preview, busy: builder.running,
  onReady: () => hub.send('audio', { versions: ver() }),
});
const bundler = createBundler(CLIENT);
const comments = createComments(P.comments, () => {
  watcher.markOwn('comments');
  hub.send('comments', { versions: ver() });
});

function episodeChanged() {
  loadEp();
  hub.send('episode', { versions: ver() });
  lint();
  proxies.refresh();
}

// change detection
watcher.add('episode', { sig: () => fileSig(P.episode), dirs: [{ dir: P.E }] }, episodeChanged);
watcher.add('timeline', { sig: () => fileSig(P.timeline) + fileSig(P.narration), dirs: [{ dir: P.B }] }, () => {
  loadTl();
  hub.send('timeline', { versions: ver() });
  lint();
});
watcher.add('audio', { sig: () => fileSig(P.audio) + fileSig(P.peaks), dirs: [{ dir: P.B }] }, () => {
  // the event goes out once preview.m4a matches the new audio.wav (immediately if only peaks.json changed)
  if (!preview.refresh() && !builder.running()) hub.send('audio', { versions: ver() });
});
watcher.add('comments', { sig: () => fileSig(P.comments), dirs: [{ dir: P.E }] }, () => hub.send('comments', { versions: ver() }));
watcher.add('analysis', {
  sig: () => ANALYSIS.map((k) => fileSig(join(P.analysis, `${k}.json`))).join(), dirs: [{ dir: P.analysis }],
}, () => {
  loadAnalysis();
  hub.send('analysis', { versions: ver() });
  lint();
});
watcher.add('code', { sig: () => treeSig(SRC), dirs: [{ dir: SRC, recursive: true }] }, () => {
  bundler.invalidate();
  hub.send('code', { versions: ver() });
  lint();
});
// media folder (as resolved at startup): files copied in by hand or uploaded show up in the Medya tab
mkdirSync(mediaDir(), { recursive: true });
const mediaSig = () => listMediaFiles(mediaDir()).map((f) => `${f.src}=${f.mtimeMs}:${f.size}`).join('|');
watcher.add('media', { sig: mediaSig, dirs: [{ dir: mediaDir(), recursive: true }] }, () => {
  hub.send('media', {});
  proxies.refresh();
});
// toon rigs (JSON) and images: the client drops exactly the changed / removed sources from its toon asset store
const toonStamps = () => new Map(listToonFiles(mediaDir()).map((f) => [f.src, `${f.mtimeMs}:${f.size}`]));
let toonSeen = toonStamps();
const toonSig = () => [...toonStamps()].map(([src, stamp]) => `${src}=${stamp}`).join('|');
watcher.add('toon', { sig: toonSig, dirs: [{ dir: mediaDir(), recursive: true }] }, () => {
  const now = toonStamps();
  const changed = [...new Set([...toonSeen.keys(), ...now.keys()])].filter((src) => toonSeen.get(src) !== now.get(src));
  toonSeen = now;
  if (changed.length) hub.send('toon', { changed });
});

/** PUT /api/media/<name>: the request body becomes <media_dir>/<name> (never overwrites); written as <name>.<pid>.part
 *  (not a media extension, so the watcher ignores it) and renamed when complete; the media watcher announces it. */
async function upload(req, src) {
  if (!mediaKind(src)) return json({ error: `desteklenmeyen dosya türü: ${src}` }, 415);
  const f = safeJoin(mediaDir(), src);
  if (!f) return json({ error: `geçersiz dosya adı: ${src}` }, 400);
  if (existsSync(f)) return json({ error: `aynı adda dosya zaten var: ${src}` }, 409);
  if (!req.body) return json({ error: 'dosya içeriği boş' }, 400);
  mkdirSync(dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.part`;
  const sink = Bun.file(tmp).writer();
  try {
    for await (const chunk of req.body) sink.write(chunk);
    await sink.end();
    renameRetry(tmp, f);
  } catch (e) {
    try { await sink.end(); } catch { /* already closed */ }
    try { unlinkSync(tmp); } catch { /* nothing written */ }
    throw e;
  }
  return json({ src }, 201);
}

/** Save an episode (PUT /api/episode; history restore passes the backup's text to write verbatim); returns a Response. */
function saveEpisode(ep, text) {
  if (!ep || typeof ep !== 'object' || !Array.isArray(ep.shots)) return json({ error: 'gövde { ep: {..., shots: [...] } } olmalı' }, 400);
  const old = readJson(P.episode);
  const timing = timingChanged(old, ep);
  if (!timing && cur.tl) {
    try { createComposition(ep, cur.tl, { warn: () => {} }); } catch (e) { return json({ error: e.message }, 422); }
  }
  const backup = writeEpisode(P, ep, text);
  watcher.markOwn('episode');
  episodeChanged();
  const build = timing ? builder.start() : builder.state();
  return json({ versions: ver(), timingChanged: timing, build, backup });
}

const PLACEHOLDER = `<!doctype html><html lang="tr"><meta charset="utf-8"><title>Kurgu Masası</title>
<body style="font:16px system-ui;background:#111;color:#ddd;padding:40px">
<h1>Kurgu Masası</h1><p>Sunucu çalışıyor; arayüz (src/editor/client/index.html) henüz yok.</p>
<p><a style="color:#9cf" href="/api/project">/api/project</a></p></body></html>`;

const tail = (path, prefix) => decodeURIComponent(path.slice(prefix.length));

async function route(req, server) {
  const url = new URL(req.url);
  const path = url.pathname;
  const m = req.method;
  const get = m === 'GET' || m === 'HEAD';

  if (get && path === '/') {
    const f = join(CLIENT, 'index.html');
    return existsSync(f) ? serveFile(req, f) : new Response(PLACEHOLDER, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
  if (get && path.startsWith('/client/')) {
    const f = safeJoin(CLIENT, tail(path, '/client/'));
    return f ? serveFile(req, f) : notFound();
  }
  if (get && path === '/app.js') {
    return new Response(await bundler.get(), { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' } });
  }
  if (get && path.startsWith('/fonts/')) {
    const f = safeJoin(FONTS, tail(path, '/fonts/'));
    return f ? serveFile(req, f, { cache: 'max-age=86400' }) : notFound();
  }
  if (get && (path.startsWith('/media/') || path.startsWith('/media-orig/'))) {
    const orig = path.startsWith('/media-orig/');
    const src = tail(path, orig ? '/media-orig/' : '/media/');
    const f = safeJoin(mediaDir(), src);
    if (!f || !existsSync(f)) return notFound(`medya yok: ${src}`);
    // ?p=0 pins the original (a <video> that started on it keeps the same bytes when a proxy appears)
    if (!orig && url.searchParams.get('p') !== '0') {
      const st = statSync(f);
      if (proxies.isFresh({ src, mtimeMs: st.mtimeMs, size: st.size })) return serveFile(req, proxies.fileOf(src));
    }
    return serveFile(req, f);
  }
  if (get && path.startsWith('/thumb/')) {
    const src = tail(path, '/thumb/');
    const f = safeJoin(mediaDir(), src);
    if (!f || !existsSync(f)) return notFound(`medya yok: ${src}`);
    const st = statSync(f);
    const item = (await media()).find((x) => x.src === src);
    const isVideo = item?.kind === 'video';
    let t = Number(url.searchParams.get('t') ?? 0) || 0;
    if (isVideo && item.duration) t = Math.min(t, Math.max(0, item.duration - 0.1));
    const input = isVideo && proxies.isFresh({ src, mtimeMs: st.mtimeMs, size: st.size }) ? proxies.fileOf(src) : f;
    try {
      return serveFile(req, await thumb({ src, orig: f, input, t, isVideo }), { type: 'image/jpeg', cache: 'max-age=3600' });
    } catch (e) { return json({ error: e.message }, 500); }
  }
  if (get && path === '/audio/preview.m4a') {
    const f = await preview.ensure();
    return f ? serveFile(req, f, { type: 'audio/mp4' }) : notFound('audio.wav yok (derleme gerekli)');
  }

  if (path === '/api/events' && get) return hub.response(req, server);
  if (path === '/api/project' && get) {
    const order = usedSources(cur.ep);
    const list = (await media()).map((x) => ({
      src: x.src, kind: x.kind, duration: x.duration, width: x.width, height: x.height, fps: x.fps,
      proxy: x.kind === 'video' && proxies.isFresh(x), used: order.has(x.src),
    }));
    return json({
      id, ep: cur.ep, tl: cur.tl, versions: ver(), media: list, narration: readJson(P.narration),
      peaks: readJson(P.peaks), analysis: cur.analysis, lint: cur.lint, build: builder.state(),
    });
  }
  if (path === '/api/episode' && m === 'PUT') {
    let body;
    try { body = await req.json(); } catch { return json({ error: 'geçersiz JSON' }, 400); }
    const now = ver();
    if (body?.baseVersion !== now.ep) return json({ ep: readJson(P.episode), versions: now }, 409);
    return saveEpisode(body.ep);
  }
  if (path === '/api/build' && m === 'POST') return json({ build: builder.start() });
  if (path.startsWith('/api/media/') && m === 'PUT') return upload(req, tail(path, '/api/media/'));
  if (path === '/api/history' && get) return json(listHistory(P));
  if (path.startsWith('/api/history/')) {
    const [file, action] = tail(path, '/api/history/').split('/');
    const f = historyFile(P, file);
    if (!f) return notFound(`geçmiş dosyası yok: ${file}`);
    if (get && !action) return serveFile(req, f, { type: 'application/json; charset=utf-8' });
    if (m === 'POST' && action === 'restore') {
      const text = readFileSync(f, 'utf8');
      const ep = readJson(f);
      return ep ? saveEpisode(ep, text) : json({ error: `${file} okunamadı` }, 500);
    }
  }
  if (path === '/api/comments' || path.startsWith('/api/comments/')) {
    const cid = path.startsWith('/api/comments/') ? tail(path, '/api/comments/') : null;
    try {
      if (!cid && get) return json(comments.list());
      if (!cid && m === 'POST') return json(comments.create(await req.json()), 201);
      if (cid && m === 'PATCH') return json(comments.update(cid, await req.json()));
      if (cid && m === 'DELETE') return json(comments.remove(cid));
    } catch (e) {
      if (e instanceof CommentError) return json({ error: e.message }, e.status);
      if (e instanceof SyntaxError) return json({ error: 'geçersiz JSON' }, 400);
      throw e;
    }
  }
  return notFound(`${m} ${path}`);
}

const server = Bun.serve({
  port, hostname: '127.0.0.1', idleTimeout: 120, // loopback only; browsers fall back from ::1 for "localhost"
  maxRequestBodySize: 2 ** 40, // media uploads (the default 128 MB is smaller than most clips)
  async fetch(req, srv) {
    try { return await route(req, srv); } catch (e) {
      console.error(e);
      return json({ error: String(e?.message ?? e) }, 500);
    }
  },
});

console.log(`Kurgu Masası: ${id}  (${P.E})`);
console.log(`http://127.0.0.1:${server.port}`); // not "localhost": another dev server on ::1 would answer instead
lint();
// a new project has no timeline / audio yet: build them (the client waits for the timeline event)
if (!existsSync(P.timeline) || !existsSync(P.audio)) builder.start();
// preview audio first (playback needs it), then the proxy queue
Promise.resolve(preview.refresh()).finally(() => proxies.refresh());
