// Media tab: every file of the episode's media folder; preview one in the viewer at a chosen time and put it
// into the selected clip part. New files: "Add files" or drop them on the page (main.js) -> upload().
import { H, W } from '../../render/look.js';
import { editPart } from './actions.js';
import { mediaUrl, thumbUrl, uploadMedia } from './api.js';
import { selectedSeg, store } from './store.js';
import { h, mmssd, toast } from './ui.js';

export class MediaTab {
  constructor(root, { player }) {
    this.root = root;
    this.player = player;
    this.q = '';
    this.progress = null; // last proxy progress
    this.current = null; // { m, video, t } previewed item
    this.bar = h('div.m-preview', { hidden: true });
    this.grid = h('div.m-grid');
    const search = h('input.search', { type: 'search', placeholder: 'Search…' });
    search.addEventListener('input', () => { this.q = search.value.toLowerCase(); this.render(); });
    search.addEventListener('keydown', (e) => e.stopPropagation());
    this.status = h('div.dim.small');
    this.up = h('div.small', { hidden: true });
    const pick = h('input', { type: 'file', multiple: true, accept: 'video/*,image/*', hidden: true });
    pick.addEventListener('change', () => { this.upload([...pick.files]); pick.value = ''; });
    const add = h('button.btn.mini', { title: 'Add a video or an image (dropping files on the page works too)', on: { click: () => pick.click() } }, 'Add files');
    root.append(h('div.m-top', h('div.row.m-search', search, add), this.status, this.up), pick, this.bar, this.grid);
  }

  /** Upload files one by one into the media folder; the server's media event refreshes the grid. */
  async upload(files) {
    for (const [i, f] of files.entries()) {
      const label = `uploading ${f.name}${files.length > 1 ? ` (${i + 1}/${files.length})` : ''}`;
      this.up.hidden = false;
      this.up.textContent = label;
      const r = await uploadMedia(f, (p) => { this.up.textContent = `${label} %${Math.round(p * 100)}`; });
      if (r.ok) toast(`${f.name} added`);
      else toast(`could not add ${f.name}: ${r.data?.error ?? r.status}`, { kind: 'bad', ms: 8000 });
    }
    this.up.hidden = true;
  }

  setProgress(p) {
    this.progress = p;
    this.#status();
    // per-item proxy state only changes in the grid when a file finishes or starts
    if (p?.ready || p?.started || p?.failed) this.render();
    else for (const r of p?.running ?? []) {
      const el = this.grid.querySelector(`[data-src="${CSS.escape(r.src)}"] .proxy`);
      if (el) el.textContent = `proxy %${Math.round(r.pct ?? 0)}`;
    }
  }

  #status() {
    const p = this.progress, media = store.project?.media ?? [];
    const ready = media.filter((m) => m.proxy).length, videos = media.filter((m) => m.kind === 'video').length;
    this.status.textContent = `${media.length} files · proxy ${ready}/${videos}${p?.running?.length ? ` · preparing: ${p.running.map((r) => `${r.src.split('/').pop()} %${Math.round(r.pct ?? 0)}`).join(', ')}` : ''}`;
  }

  render() {
    const media = (store.project?.media ?? []).filter((m) => m.src.toLowerCase().includes(this.q));
    const running = new Map((this.progress?.running ?? []).map((r) => [r.src, r.pct]));
    const failed = new Set((this.progress?.failed ?? []).map((f) => f.src));
    this.#status();
    this.grid.replaceChildren(...media.map((m) => {
      const proxy = m.kind !== 'video' ? '' : m.proxy ? 'proxy ready' : running.has(m.src) ? `proxy %${Math.round(running.get(m.src) ?? 0)}` : failed.has(m.src) ? 'proxy failed' : 'proxy queued';
      return h(`button.m-item${this.current?.m.src === m.src ? '.on' : ''}`, { 'data-src': m.src, on: { click: () => this.preview(m) } },
        h('img', { src: m.kind === 'video' ? thumbUrl(m.src, Math.min(5, (m.duration ?? 10) / 3)) : mediaUrl(m.src), loading: 'lazy', alt: '' }),
        h('span.name', m.src),
        h('span.meta', m.kind === 'video' ? `${mmssd(m.duration ?? 0)}` : `${m.width}×${m.height}`,
          m.used ? h('span.badge.used', 'in use') : null,
          proxy ? h('span.proxy', proxy) : null));
    }));
  }

  /** Show a media file in the viewer (instead of the composition) at a chosen time. */
  preview(m) {
    this.close();
    const t0 = Math.min(5, (m.duration ?? 10) / 3);
    const cur = { m, t: m.kind === 'video' ? t0 : 0, el: null };
    if (m.kind === 'video') {
      const v = document.createElement('video');
      v.muted = true;
      v.preload = 'auto';
      v.src = mediaUrl(m.src, m.proxy);
      v.addEventListener('seeked', () => this.player.invalidate());
      v.addEventListener('loadeddata', () => { v.currentTime = cur.t; });
      cur.el = v;
    } else {
      const img = new Image();
      img.onload = () => this.player.invalidate();
      img.src = mediaUrl(m.src);
      cur.el = img;
    }
    this.current = cur;
    this.player.pause();
    this.player.preview = {
      draw: (ctx) => {
        const el = cur.el, iw = el.videoWidth ?? el.naturalWidth, ih = el.videoHeight ?? el.naturalHeight;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, W, H);
        if (!iw || !ih) return;
        const sc = Math.min(W / iw, H / ih); // whole frame (contain), so the full source is visible
        ctx.drawImage(el, (W - iw * sc) / 2, (H - ih * sc) / 2, iw * sc, ih * sc);
      },
    };
    const sel = selectedSeg();
    const time = h('input.range', { type: 'range', min: 0, max: m.duration ?? 0, step: 0.04, value: cur.t, disabled: m.kind !== 'video' });
    const label = h('span.num', m.kind === 'video' ? mmssd(cur.t) : '');
    time.addEventListener('input', () => {
      cur.t = Number(time.value);
      label.textContent = mmssd(cur.t);
      if (cur.el.tagName === 'VIDEO') cur.el.currentTime = cur.t;
    });
    time.addEventListener('keydown', (e) => e.stopPropagation());
    const canPut = m.kind === 'video' && sel?.p.type === 'clip';
    this.bar.replaceChildren(
      h('div.row', h('strong', m.src), h('span.dim', m.kind === 'video' ? ` · ${m.width}×${m.height} · ${(m.duration ?? 0).toFixed(1)} s` : '')),
      h('div.row', time, label),
      h('div.row',
        h('button.btn.primary', {
          disabled: !canPut,
          title: canPut ? `this file becomes the source of the ${sel.s.id} part, starting at ${mmssd(cur.t)}` : 'Select a clip part on the timeline first',
          on: { click: () => this.#put(cur) },
        }, 'Use in selected part'),
        h('button.btn.ghost', { on: { click: () => this.close() } }, 'Back to the edit')));
    this.bar.hidden = false;
    this.render();
    this.player.invalidate();
  }

  #put(cur) {
    if (!store.sel) return;
    editPart(store.sel, ({ spec }) => {
      if (spec.type !== 'clip') return;
      spec.src = cur.m.src;
      spec.in = Number(cur.t.toFixed(3));
    });
    toast(`${store.sel.shot}: source ${cur.m.src} @ ${mmssd(cur.t)}`);
    store.emit('ep', { source: 'media' });
    this.close();
  }

  close() {
    if (!this.current) return;
    if (this.current.el.tagName === 'VIDEO') { this.current.el.removeAttribute('src'); this.current.el.load(); }
    this.current = null;
    this.player.preview = null;
    this.bar.hidden = true;
    this.player.invalidate();
    this.render();
  }
}
