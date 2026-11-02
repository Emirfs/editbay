// Kurgu Masası: browser editor of a video-essay episode. Wires the store, the viewer, the timeline and the
// panels; keyboard; live updates from the server (SSE).
import { api, listen } from './api.js';
import { deleteSelected, splitAt } from './actions.js';
import { fontsReady } from './canvas_shim.js';
import { Comments } from './comments.js';
import { Inspector } from './inspector.js';
import { MediaTab } from './mediatab.js';
import { Overlay } from './overlay.js';
import { Player } from './player.js';
import {
  adopt, keepMine, recompose, redo, save, select, setBuild, setProject, setRange, store, undo,
} from './store.js';
import { setVoicePeaks } from '../../belgesel/stick.js';
import { Timeline } from './timeline.js';
import { loadImages, reloadToonAssets } from './videos.js';
import { h, isTyping, timecode, toast } from './ui.js';

const $ = (sel) => document.querySelector(sel);

/** No timeline yet (new project): show the build log until the server's first build writes timeline.json. */
function waitForBuild(p) {
  const log = h('pre.log', p.build?.log ?? '');
  const state = h('span.dim', '');
  const retry = h('button.btn', { on: { click: () => api.build() } }, 'Yeniden kur');
  const show = (b) => {
    state.textContent = b.state === 'running' ? 'kuruluyor…' : b.state === 'failed' ? 'kurulamadı' : b.state;
    retry.hidden = b.state === 'running';
    log.textContent = b.log ?? '';
  };
  document.body.append(h('div.modal', h('div.modal-box.wide',
    h('div.modal-head', h('strong', `${p.id}: ses ve zaman çizelgesi kuruluyor`), state, retry),
    h('p.dim.small', 'Yeni projede önce araclar/build_essay.py çalışır (anlatım, müzik, zamanlama). Bitince editör açılır.'),
    log)));
  show(p.build ?? {});
  if (p.build?.state !== 'running') api.build();
  listen({ build: (d) => d.build && show(d.build), timeline: () => location.reload() });
}

async function start() {
  const missingFonts = await fontsReady();
  const project = await api.project();
  if (!project.tl) return waitForBuild(project);
  setProject(project);
  if (missingFonts.length) toast(`Yazı tipi yüklenemedi: ${missingFonts.join(', ')} (sayfayı yenileyin)`, { kind: 'bad', ms: 10000 });

  const canvas = $('#viewer canvas'), audio = $('#audio');
  let comments = null;
  const player = new Player(canvas, audio, () => comments?.ab?.comp ?? store.comp);
  player.feeder.fpsOf = (src) => store.media?.get(src)?.fps ?? null;
  player.feeder.proxyOf = (src) => Boolean(store.media?.get(src)?.proxy);
  player.duration = store.tl.duration;
  const audioUrl = () => `/audio/preview.m4a?v=${store.versions.audio ?? 0}`;
  audio.src = audioUrl();

  const overlay = new Overlay($('#viewer .layer'), player);
  const timeline = new Timeline($('#timeline .tl-canvas'), player);
  comments = new Comments($('#tab-yorumlar'), { player, overlay, timeline });
  const inspector = new Inspector($('#tab-parca'), { player, overlay });
  const mediaTab = new MediaTab($('#tab-medya'), { player });
  // files dropped anywhere on the page go into the media folder
  window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault();
    showTab('medya');
    mediaTab.upload([...e.dataTransfer.files]);
  });

  // ---------------------------------------------------------------------------------------------------------------
  // layout: the viewer keeps the frame's aspect (16:9 or 9:16, the canvas size) inside its box
  // ---------------------------------------------------------------------------------------------------------------
  const box = $('#viewer'), frame = $('#viewer .frame');
  const fitViewer = () => {
    const r = box.getBoundingClientRect(), a = canvas.width / canvas.height;
    const w = Math.max(90 * a, Math.min(r.width - 16, (r.height - 16) * a)); // at least 90 px high
    frame.style.width = `${w}px`;
    frame.style.height = `${w / a}px`;
  };
  new ResizeObserver(fitViewer).observe(box);
  player.onResize = fitViewer;

  // tabs
  const tabs = [...document.querySelectorAll('.tabs button')];
  const showTab = (name) => {
    for (const b of tabs) b.classList.toggle('on', b.dataset.tab === name);
    for (const p of document.querySelectorAll('.tab')) p.hidden = p.id !== `tab-${name}`;
    overlay.showFaces = name === 'parca';
    if (name === 'medya') mediaTab.render();
    localStorage.setItem('kurgu.sekme', name);
  };
  for (const b of tabs) b.addEventListener('click', () => showTab(b.dataset.tab));
  showTab(localStorage.getItem('kurgu.sekme') ?? 'yorumlar');

  // ---------------------------------------------------------------------------------------------------------------
  // top bar
  // ---------------------------------------------------------------------------------------------------------------
  $('#title').textContent = store.ep.title ?? store.ep.id;
  document.title = `Kurgu Masası · ${store.ep.title ?? store.ep.id}`;
  const tc = $('#timecode'), playBtn = $('#play');
  $('#to-start').addEventListener('click', () => player.seek(0));
  $('#to-end').addEventListener('click', () => player.seek(store.tl.duration));
  $('#prev-frame').addEventListener('click', () => player.step(-1));
  $('#next-frame').addEventListener('click', () => player.step(1));
  playBtn.addEventListener('click', () => player.toggle());
  const qualBtns = [...document.querySelectorAll('#quality button')];
  const setQ = (q) => { player.setQuality(q); for (const b of qualBtns) b.classList.toggle('on', b.dataset.q === player.quality); };
  for (const b of qualBtns) b.addEventListener('click', () => setQ(b.dataset.q));
  setQ(player.quality);

  const saveEl = $('#save-state');
  const showSave = () => {
    const s = store.saveState;
    saveEl.textContent = s === 'saved' ? 'Kaydedildi' : s === 'saving' ? 'Kaydediliyor…' : 'Hata';
    saveEl.className = `state ${s}`;
    saveEl.title = store.saveError ?? '';
  };
  store.on('save', showSave);
  showSave();

  const buildEl = $('#build-state');
  const showBuild = () => {
    const b = store.build ?? {};
    buildEl.hidden = b.state === 'idle' && !b.queued;
    buildEl.className = `state build ${b.state}`;
    buildEl.textContent = b.state === 'running' ? `Ses yeniden kuruluyor…${b.queued ? ' (+1 sırada)' : ''}` : b.state === 'failed' ? 'Ses kurulamadı (ayrıntı)' : b.queued ? 'Kurulum sırada' : '';
  };
  buildEl.addEventListener('click', () => {
    const b = store.build ?? {};
    const dlg = h('div.modal', { on: { click: (e) => { if (e.target === dlg) dlg.remove(); } } },
      h('div.modal-box.wide', h('div.modal-head', h('strong', 'Ses kurulumu'), h('span.dim', b.state),
        h('button.btn', { on: { click: () => { api.build(); dlg.remove(); } } }, 'Yeniden kur'),
        h('button.btn.ghost', { on: { click: () => dlg.remove() } }, 'Kapat')),
      h('pre.log', b.log ?? '')));
    document.body.append(dlg);
  });
  store.on('build', async ({ was }) => {
    showBuild();
    if (was === 'running' && store.build.state === 'idle') await refresh({ tl: true });
    if (was === 'running' && store.build.state === 'failed') toast('Ses kurulamadı: ayrıntı için üstteki uyarıya tıklayın', { kind: 'bad', ms: 8000 });
  });
  showBuild();

  const help = $('#help');
  help.addEventListener('click', () => {
    const dlg = h('div.modal', { on: { click: () => dlg.remove() } }, h('div.modal-box', h('div.modal-head', h('strong', 'Kısayollar')), h('table.keys', [
      ['Boşluk', 'Oynat / durdur'], ['← / →', 'Bir kare'], ['Shift + ← / →', 'Bir saniye'], ['J / K / L', 'Geri / dur / ileri (tekrar: hızlı)'],
      ['Home / End', 'Başa / sona'], ['I / O', 'Aralık başı / sonu'], ['C', 'Yeni yorum'], ['S', 'Burada kes'], ['Delete', 'Seçili kesmeyi sil'],
      ['Ctrl+Z / Ctrl+Y', 'Geri al / yinele'], ['Ctrl + tekerlek, + / −', 'Zaman çizelgesi yakınlaştır'], ['Esc', 'Seçimi bırak'], ['F', 'Kare hızı göstergesi'],
    ].map(([k, v]) => h('tr', h('td.k', k), h('td', v))))));
    document.body.append(dlg);
  });

  // timeline toolbar
  $('#tl-fit').addEventListener('click', () => timeline.fit());
  $('#tl-in').addEventListener('click', () => timeline.zoom(1.5));
  $('#tl-out').addEventListener('click', () => timeline.zoom(1 / 1.5));
  const rangeEl = $('#tl-range');
  const showRange = () => {
    const { in: a, out: b } = store.range;
    rangeEl.textContent = a == null && b == null ? '' : `Aralık ${a != null ? timecode(a, store.comp.fps) : '—'} – ${b != null ? timecode(b, store.comp.fps) : '—'}`;
    timeline.dirty = true;
  };
  store.on('range', showRange);

  let lastTc = '';
  player.onTick((T) => {
    const s = timecode(T, store.comp?.fps ?? 30);
    if (s !== lastTc) { tc.textContent = s; lastTc = s; }
    playBtn.classList.toggle('on', player.playing);
    playBtn.title = player.playing ? 'Durdur (Boşluk)' : 'Oynat (Boşluk)';
  });

  // ---------------------------------------------------------------------------------------------------------------
  // store -> views
  // ---------------------------------------------------------------------------------------------------------------
  store.on('comp', () => { timeline.rebuild(); player.invalidate(); });
  store.on('comments', () => timeline.rebuild());
  store.on('conflict', (d) => {
    toast('Episode dışarıda değişti; senin düzenlemelerin henüz kaydedilmedi.', {
      actions: [
        { label: 'Benimkini koru', run: () => keepMine(d.versions) },
        { label: 'Onlarınkini al', run: () => refresh({ ep: true, force: true }) },
      ],
    });
  });
  timeline.rebuild();
  timeline.fit();
  inspector.render();
  comments.load();

  /** Re-read /api/project; ep: take an outside episode.json; tl: new timeline/narration/peaks (playhead kept). */
  async function refresh({ ep = false, tl = false, force = false } = {}) {
    let p;
    try { p = await api.project(); } catch (e) { toast(`Proje okunamadı: ${e.message}`, { kind: 'bad' }); return; }
    if (ep) {
      const outside = p.versions.ep !== store.versions.ep && !store.ownVersions.has(p.versions.ep);
      if (!outside && !force) { Object.assign(store.versions, p.versions); return; }
      if (store.dirty && !force) {
        toast('Episode dışarıda güncellendi, senin kaydedilmemiş düzenlemelerin var.', {
          actions: [
            { label: 'Benimkini koru', run: () => keepMine(p.versions) },
            { label: 'Onlarınkini al', run: () => refresh({ ep: true, force: true }) },
          ],
        });
        return;
      }
      const ids = adopt(p);
      player.duration = store.tl.duration;
      toast(`Episode güncellendi: ${ids.length} çekim değişti`);
      return;
    }
    store.project = { ...store.project, media: p.media, narration: p.narration, peaks: p.peaks, analysis: p.analysis, lint: p.lint, build: p.build };
    setVoicePeaks(p.peaks);
    store.media = new Map((p.media ?? []).map((m) => [m.src, m]));
    if (tl) {
      store.tl = p.tl;
      store.project.tl = p.tl;
      player.duration = p.tl.duration;
      Object.assign(store.versions, { tl: p.versions.tl });
      recompose();
    }
    timeline.rebuild();
    store.emit('analysis');
  }

  // ---------------------------------------------------------------------------------------------------------------
  // server events
  // ---------------------------------------------------------------------------------------------------------------
  const connEl = $('#conn');
  listen({
    episode: (d) => {
      const v = d.versions?.ep;
      if (v != null && (store.ownVersions.has(v) || v === store.versions.ep)) { Object.assign(store.versions, d.versions); return; }
      refresh({ ep: true });
    },
    timeline: () => refresh({ tl: true }),
    audio: (d) => {
      if (d.versions?.audio != null) store.versions.audio = d.versions.audio;
      player.reloadAudio(audioUrl());
      refresh();
    },
    comments: () => comments.load(),
    analysis: () => refresh(),
    lint: (d) => {
      if (Array.isArray(d.lint)) { store.project.lint = d.lint; timeline.rebuild(); } else refresh();
    },
    build: (d) => { if (d.build) setBuild(d.build); },
    code: async () => {
      if (store.dirty) await save();
      location.reload();
    },
    proxy: async (d) => {
      mediaTab.setProgress(d.progress);
      const ready = d.progress?.ready;
      if (ready) {
        await refresh();
        player.feeder.reload(ready);
        mediaTab.render();
      }
    },
    media: async () => {
      await refresh();
      mediaTab.render();
    },
    toon: async (d) => {
      reloadToonAssets(d.changed ?? []);
      if (store.comp) await loadImages(store.comp).catch((e) => toast(e.message));
      timeline.clearThumbs?.();
      timeline.rebuild();
      player.invalidate();
    },
  }, (ok, reconnected) => {
    connEl.hidden = ok;
    if (reconnected) resync();
  });

  /** After an SSE drop: catch up on what the missed events would have said. */
  async function resync() {
    let p;
    try { p = await api.project(); } catch { return; }
    setBuild(p.build ?? { state: 'idle' });
    if (p.versions.audio !== store.versions.audio) { store.versions.audio = p.versions.audio; player.reloadAudio(audioUrl()); }
    if (p.versions.tl !== store.versions.tl) await refresh({ tl: true });
    if (p.versions.ep !== store.versions.ep && !store.ownVersions.has(p.versions.ep)) await refresh({ ep: true });
    comments.load();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // keyboard
  // ---------------------------------------------------------------------------------------------------------------
  let lRate = 0, jRate = 0;
  const snapT = () => Math.round(player.time * store.comp.fps) / store.comp.fps;
  const withCtrl = {
    z: (e) => { if (e.shiftKey ? redo() : undo()) toast(e.shiftKey ? 'Yinelendi' : 'Geri alındı', { ms: 1200 }); },
    y: () => { if (redo()) toast('Yinelendi', { ms: 1200 }); },
    s: () => save(),
  };
  const plain = {
    ' ': () => { lRate = jRate = 0; player.toggle(); },
    arrowleft: (e) => player.step(e.shiftKey ? -store.comp.fps : -1),
    arrowright: (e) => player.step(e.shiftKey ? store.comp.fps : 1),
    home: () => player.seek(0),
    end: () => player.seek(store.tl.duration),
    k: () => { lRate = jRate = 0; player.pause(); },
    l: () => { jRate = 0; lRate = Math.min(3, lRate + 1); player.play([1, 1.5, 2][lRate - 1]); },
    j: () => { lRate = 0; jRate = Math.min(3, jRate + 1); player.playReverse([1, 2, 4][jRate - 1]); },
    i: () => setRange({ in: snapT() }),
    o: () => setRange({ out: snapT() }),
    c: () => { showTab('yorumlar'); player.pause(); comments.openNew(); },
    s: () => splitAt(player.time),
    delete: () => deleteSelected(),
    backspace: () => deleteSelected(),
    f: () => overlay.toggleDebug(),
    '+': () => timeline.zoom(1.4, timeline.mouse?.x),
    '=': () => timeline.zoom(1.4, timeline.mouse?.x),
    '-': () => timeline.zoom(1 / 1.4, timeline.mouse?.x),
    escape: () => {
      if (overlay.picking) overlay.stopPick();
      else if (mediaTab.current) mediaTab.close();
      else if (comments.ab) comments.toggleAB(null);
      else if (store.sel) select(null);
      else setRange({ in: null, out: null });
    },
  };
  plain['ı'] = plain.i; // Turkish Q layout: the I key types ı (Shift: İ, lower-cased to i + U+0307)
  plain['i\u0307'] = plain.i;
  window.addEventListener('keydown', (e) => {
    if (isTyping(e)) return;
    const modal = document.querySelector('.modal');
    if (modal) { if (e.key === 'Escape') modal.remove(); return; }
    const key = e.key.toLowerCase();
    const fn = e.ctrlKey || e.metaKey ? withCtrl[key] : e.altKey ? null : plain[key];
    if (!fn) return;
    e.preventDefault();
    fn(e);
  });
  window.addEventListener('beforeunload', (e) => {
    if (store.dirty) { save(); e.preventDefault(); }
  });

  // debug / verification hook (used by the fidelity check; harmless in normal use)
  window.kurgu = { store, player, timeline, frameReady: (T) => player.frameReady(T), setQuality: setQ };
}

start().catch((e) => {
  document.body.append(h('pre.fatal', `Kurgu Masası başlatılamadı:\n${e.stack ?? e.message}`));
  console.error(e);
});
