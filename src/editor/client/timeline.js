// Canvas-drawn timeline: ruler + tracks (İşaretler, Görüntü, Yazı, Anlatım, Dizi sesi, Müzik, Efekt) with
// hit-testing, zoom/scroll, seeking and dragging a cut's `at` inside its shot.
import { clipFrames } from '../../belgesel/clip_frames.js';
import { wordKey } from '../../belgesel/compose.js';
import { H, W } from '../../belgesel/look.js';
import { createCanvas } from './canvas_shim.js';
import { thumbUrl } from './api.js';
import { edit, partSource, select, setRange, store } from './store.js';
import { mmss } from './ui.js';
import { GRADE_CSS, loadImages } from './videos.js';

const HEAD = 92; // track-name column, px
const RULER = 22;
const TRACKS = [
  { key: 'marks', name: 'İşaretler', h: 18 },
  { key: 'video', name: 'Görüntü', h: 60 },
  { key: 'text', name: 'Yazı', h: 20 },
  { key: 'vo', name: 'Anlatım', h: 40 },
  { key: 'dlg', name: 'Dizi sesi', h: 28 },
  { key: 'music', name: 'Müzik', h: 28 },
  { key: 'fx', name: 'Efekt', h: 18 },
];
const C = {
  bg: '#0d0d0e', head: '#121213', ruler: '#151516', rulerText: '#949494', grid: '#1d1d1f', text: '#e6e6e6',
  dim: '#9a9a9a', shotA: '#1e2124', shotB: '#2a2d31', sel: '#ff5a36', playhead: '#ff5a36', range: 'rgba(255,90,54,0.10)',
  block: '#22262b', blockB: '#2b3036', comment: '#e8c547', hata: '#e5566f', uyari: '#e8963c', bilgi: '#8a8a8a',
  wave: { vo: '#4f86a8', dlg: '#b08850', music: '#6f8f58', fx: '#a05a5a' }, highlight: '#e8c547',
};
const FX_MARK = { punchIn: 'P+', punchOut: 'P−', whip: 'W', flash: 'F' };
const THUMB_H = 54; // thumbnail height; its width follows the frame aspect (96 at 16:9, 30 at 9:16)

// built-in effects (build_essay.py SFX_BUILTIN): default start after the shot start and drawn length, s
const SFX_SPAN = { boom: [0.05, 0.45], sting: [0.05, 0.75], keys: [0.2, 2.2] };

/** Effect blocks of one shot as build_essay.py places them: [{t0, t1, label}]; `ts` = timeline shot (words). */
function sfxSpans(sfx, s, ts) {
  const items = (Array.isArray(sfx) ? sfx : [sfx]).map((x) => (typeof x === 'string' ? { name: x } : x));
  return items.flatMap((x) => {
    const [def, len] = SFX_SPAN[x.name] ?? [0, 0.5];
    let t = s.start + def;
    if (typeof x.at === 'number') t = s.start + x.at;
    else if (x.at && typeof x.at.word === 'string') {
      const hits = (ts?.words ?? []).filter((w) => wordKey(w.w) === wordKey(x.at.word));
      const w = hits[(x.at.nth ?? 1) - 1];
      if (!w) return [];
      t = w.start + (x.at.delay ?? 0);
    }
    return [{ t0: t, t1: Math.min(t + len, s.end), label: x.name }];
  });
}

/** Resolve episode music cues to times (build_essay.py render_music: shot edge + offset, "end" = total). */
export function musicSpans(ep, tl) {
  const pos = new Map(tl.shots.map((s) => [s.id, s]));
  const at = (a) => (a === 'end' ? tl.duration : (pos.get(a?.shot)?.[a.edge ?? 'start'] ?? NaN) + (a.offset ?? 0));
  return (ep.music ?? []).map((c, k) => ({ k, track: c.track, t0: Math.max(0, at(c.from)), t1: Math.min(tl.duration, at(c.to)), cue: c }))
    .filter((m) => Number.isFinite(m.t0) && Number.isFinite(m.t1) && m.t1 > m.t0);
}

export class Timeline {
  constructor(wrap, player) {
    this.wrap = wrap;
    this.player = player;
    this.canvas = wrap.querySelector('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.pps = 40; // pixels per second
    this.x0 = 0; // seconds at the left edge of the track area
    this.dirty = true;
    this.items = {}; // track key -> [{ t0, t1, label, ... }]
    this.thumbs = new Map(); // key -> canvas | 'pending'
    this.thumbQueue = [];
    this.thumbBusy = 0;
    this.drag = null;
    this.mouse = null; // { x, y } inside the canvas
    this.selComment = null;
    this.onComment = null; // (comment) clicked on İşaretler
    this.scratch = createCanvas(W, H);
    this.scratchG = this.scratch.getContext('2d');
    new ResizeObserver(() => this.resize()).observe(wrap);
    this.resize();
    this.#bind();
    player.onTick((T, drew) => this.#tick(T, drew));
  }
  clearThumbs() { this.thumbs.clear(); }


  get width() { return this.cssW - HEAD; }

  resize() {
    const r = this.wrap.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.cssW = Math.max(200, r.width);
    this.cssH = RULER + TRACKS.reduce((a, t) => a + t.h, 0) + 8;
    this.canvas.style.height = `${this.cssH}px`;
    this.canvas.width = Math.round(this.cssW * dpr);
    this.canvas.height = Math.round(this.cssH * dpr);
    this.dpr = dpr;
    this.dirty = true;
  }

  /** Fit the whole episode into the view. */
  fit() {
    const d = store.tl?.duration ?? 60;
    this.pps = this.width / d;
    this.x0 = 0;
    this.dirty = true;
  }

  timeAt(x) { return this.x0 + (x - HEAD) / this.pps; }
  xAt(t) { return HEAD + (t - this.x0) * this.pps; }

  zoom(f, aroundX) {
    const x = aroundX ?? this.xAt(this.player.time);
    const t = this.timeAt(x);
    const d = store.tl?.duration ?? 60;
    this.pps = Math.min(400, Math.max(this.width / (d * 1.05), this.pps * f));
    this.x0 = t - (x - HEAD) / this.pps;
    this.#clampScroll();
    this.dirty = true;
  }

  #clampScroll() {
    const d = store.tl?.duration ?? 60;
    this.x0 = Math.max(0, Math.min(this.x0, d - this.width / this.pps * 0.5));
  }

  /** Rebuild the track items from the composition, narration, peaks, comments and lint. */
  rebuild() {
    const comp = store.comp, tl = store.tl, p = store.project;
    if (!comp || !tl) return;
    const text = [], vo = [], dlg = [], fx = [];
    for (const s of comp.shots) {
      const words = (k) => (k?.words ?? []).map((w) => w.text).join(' ');
      if (s.kinetic) text.push({ t0: s.start, t1: s.end, label: `Kinetik: ${words(s.props.kinetic)}`, shot: s.id });
      for (const [i, part] of s.parts.entries()) {
        if (part.kinetic && i > 0) text.push({ t0: s.start + part.at, t1: s.start + part.end, label: `Kinetik: ${words(part.props.kinetic)}`, shot: s.id, part: i });
      }
      if ((s.type === 'clip' || s.type === 'photo') && s.props.text?.lines) text.push({ t0: s.start, t1: s.end, label: `Yazı: ${s.props.text.lines.join(' / ')}`, shot: s.id });
      if (s.dialogue && s.vo_start != null) {
        text.push({ t0: s.vo_start, t1: s.vo_end, label: `Altyazı: ${s.dialogue.text ?? ''}`, shot: s.id, sub: true });
        const td = tl.shots.find((x) => x.id === s.id)?.dialogue;
        dlg.push({ t0: s.vo_start, t1: s.vo_end, label: `${s.dialogue.speaker ?? ''}: ${s.dialogue.text ?? ''}`, shot: s.id,
          core: td && typeof td === 'object' ? [td.line_start, td.line_end] : null });
      }
      const es = store.ep.shots.find((x) => x.id === s.id);
      if (es?.sfx) for (const b of sfxSpans(es.sfx, s, tl.shots.find((x) => x.id === s.id))) fx.push({ ...b, shot: s.id });
    }
    for (const n of p.narration ?? []) if (!n.speaker) vo.push({ t0: n.start, t1: n.end, label: n.text, shot: n.shot });
    const marks = [];
    for (const c of store.comments) marks.push({ t0: c.t0, t1: c.t1 ?? c.t0, label: c.text, comment: c, color: C.comment });
    for (const l of p.lint ?? []) marks.push({ t0: l.t0 ?? 0, t1: l.t1 ?? l.t0 ?? 0, label: `${l.severity}: ${l.msg}`, lint: l, shot: l.shot, color: C[l.severity] ?? C.bilgi });
    marks.sort((a, b) => (a.lint ? 0 : 1) - (b.lint ? 0 : 1)); // comments on top
    this.items = {
      marks, text, vo, dlg, fx,
      video: comp.segs.map((g) => ({ t0: g.start, t1: g.end, seg: g, shot: g.s.id, part: g.s.parts.indexOf(g.p) })),
      music: musicSpans(store.ep, tl).map((m) => ({ ...m, label: m.track })),
    };
    this.dirty = true;
  }

  #tick(T, drew) {
    if (this.player.playing && drew) {
      const x = this.xAt(T);
      if (x > this.cssW - 16 || x < HEAD) { this.x0 = T - (16 / this.pps); this.#clampScroll(); }
      this.dirty = true;
    }
    if (T !== this.lastT) {
      this.lastT = T;
      this.dirty = true;
      const x = this.xAt(T); // a seek out of view (comment, Home/End, keys) pages the view to the playhead
      if (!this.drag && !this.player.playing && (x > this.cssW - 16 || x < HEAD)) { this.x0 = T - (this.width / this.pps) * 0.25; this.#clampScroll(); }
    }
    if (store.highlight.size) this.dirty = true;
    if (this.dirty) { this.dirty = false; this.draw(); }
    this.#pumpThumbs();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // drawing
  // ---------------------------------------------------------------------------------------------------------------

  trackY(key) {
    let y = RULER;
    for (const t of TRACKS) { if (t.key === key) return { y, h: t.h }; y += t.h; }
    return null;
  }

  draw() {
    const g = this.ctx, dpr = this.dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = C.bg;
    g.fillRect(0, 0, this.cssW, this.cssH);
    if (!store.comp) return;
    const tA = this.timeAt(HEAD), tB = this.timeAt(this.cssW);
    this.#ruler(tA, tB);
    g.save();
    g.beginPath();
    g.rect(HEAD, RULER, this.cssW - HEAD, this.cssH - RULER);
    g.clip();
    for (const tr of TRACKS) this.#track(tr, tA, tB);
    // I..O range
    const { in: ri, out: ro } = store.range;
    if (ri != null || ro != null) {
      const a = ri ?? ro, b = ro ?? ri;
      g.fillStyle = C.range;
      g.fillRect(this.xAt(Math.min(a, b)), RULER, Math.max(2, (Math.abs(b - a)) * this.pps), this.cssH - RULER);
    }
    if (this.drag?.kind === 'cut') {
      g.fillStyle = C.sel;
      g.fillRect(Math.round(this.xAt(this.drag.t)) - 1, RULER, 2, this.cssH - RULER);
    }
    g.restore();
    // playhead
    const x = Math.round(this.xAt(this.player.time)) + 0.5;
    if (x >= HEAD) {
      g.strokeStyle = C.playhead;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, this.cssH);
      g.stroke();
      g.fillStyle = C.playhead;
      g.beginPath();
      g.moveTo(x - 5, 0); g.lineTo(x + 5, 0); g.lineTo(x, 7);
      g.fill();
    }
    // headers
    g.fillStyle = C.head;
    g.fillRect(0, 0, HEAD, this.cssH);
    g.font = '12px Inter, system-ui, sans-serif';
    g.textBaseline = 'middle';
    g.fillStyle = C.dim;
    for (const tr of TRACKS) {
      const { y, h } = this.trackY(tr.key);
      g.fillText(tr.name, 10, y + h / 2);
      g.fillStyle = C.grid;
      g.fillRect(0, y + h - 1, this.cssW, 1);
      g.fillStyle = C.dim;
    }
  }

  #ruler(tA, tB) {
    const g = this.ctx;
    g.fillStyle = C.ruler;
    g.fillRect(HEAD, 0, this.cssW - HEAD, RULER);
    const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
    const step = steps.find((s) => s * this.pps >= 70) ?? 600;
    const minor = step / 5;
    g.font = '11px Inter, system-ui, sans-serif';
    g.textBaseline = 'top';
    g.fillStyle = '#3a3a3d';
    for (let t = Math.floor(tA / minor) * minor; t <= tB; t += minor) g.fillRect(Math.round(this.xAt(t)), RULER - 5, 1, 5);
    for (let t = Math.floor(tA / step) * step; t <= tB; t += step) {
      const x = Math.round(this.xAt(t));
      g.fillStyle = '#555';
      g.fillRect(x, 8, 1, RULER - 8);
      g.fillStyle = C.rulerText;
      g.fillText(step < 1 ? `${mmss(t)}.${Math.round((t % 1) * 10)}` : mmss(t), x + 4, 4);
    }
  }

  #visible(list, tA, tB) {
    return (list ?? []).filter((it) => it.t1 >= tA && it.t0 <= tB);
  }

  #track(tr, tA, tB) {
    const g = this.ctx, { y, h } = this.trackY(tr.key);
    const list = this.#visible(this.items[tr.key], tA, tB);
    const peaks = store.project?.peaks;
    if (peaks && ['vo', 'dlg', 'music', 'fx'].includes(tr.key)) this.#wave(peaks, tr.key, y, h, tA, tB);
    g.font = '11px Inter, system-ui, sans-serif';
    g.textBaseline = 'middle';
    if (tr.key === 'video') return this.#video(list, y, h);
    for (const it of list) {
      const x0 = this.xAt(it.t0), x1 = Math.max(x0 + 2, this.xAt(it.t1));
      if (tr.key === 'marks') {
        g.fillStyle = it.color;
        g.globalAlpha = it.comment && this.selComment && it.comment.id !== this.selComment ? 0.55 : 1;
        if (x1 - x0 < 4) { g.beginPath(); g.moveTo(x0, y + 3); g.lineTo(x0 + 5, y + 9); g.lineTo(x0, y + h - 3); g.lineTo(x0 - 5, y + 9); g.fill(); }
        else g.fillRect(x0, y + 4, x1 - x0, h - 8);
        g.globalAlpha = 1;
        continue;
      }
      const sel = store.sel && it.shot === store.sel.shot;
      const fill = tr.key === 'music' ? '#1f2a1c' : tr.key === 'dlg' ? '#2c2519' : tr.key === 'fx' ? '#2c1d1d' : (it.sub ? '#2c2519' : C.block);
      g.fillStyle = fill;
      g.globalAlpha = ['vo', 'dlg', 'music', 'fx'].includes(tr.key) ? 0.72 : 1;
      g.fillRect(x0, y + 2, x1 - x0 - 1, h - 4);
      g.globalAlpha = 1;
      if (it.core) {
        g.fillStyle = 'rgba(176,136,80,0.35)';
        g.fillRect(this.xAt(it.core[0]), y + h - 6, (it.core[1] - it.core[0]) * this.pps, 3);
      }
      if (sel) { g.strokeStyle = C.sel; g.lineWidth = 1; g.strokeRect(x0 + 0.5, y + 2.5, x1 - x0 - 2, h - 5); }
      if (x1 - x0 > 24) {
        g.save();
        g.beginPath();
        g.rect(x0 + 3, y, x1 - x0 - 6, h);
        g.clip();
        g.fillStyle = C.text;
        g.fillText(it.label ?? '', Math.max(x0, HEAD) + 5, y + (tr.key === 'vo' ? 11 : h / 2)); // stays readable when the block starts off screen
        g.restore();
      }
    }
  }

  #wave(peaks, key, y, h, tA, tB) {
    const arr = peaks.tracks?.[key];
    if (!arr?.length) return;
    const g = this.ctx, rate = peaks.rate ?? 100;
    g.fillStyle = C.wave[key];
    g.globalAlpha = 0.55;
    const mid = y + h / 2, amp = (h - 6) / 2;
    for (let x = Math.max(HEAD, Math.floor(this.xAt(Math.max(0, tA)))); x < this.cssW; x++) {
      const t0 = this.timeAt(x), t1 = this.timeAt(x + 1);
      if (t0 > tB) break;
      let i0 = Math.floor(t0 * rate), i1 = Math.max(i0 + 1, Math.ceil(t1 * rate));
      if (i0 >= arr.length) break;
      i1 = Math.min(i1, arr.length);
      let m = 0;
      for (let i = i0; i < i1; i++) if (arr[i] > m) m = arr[i];
      const a = (m / 255) * amp;
      if (a >= 0.5) g.fillRect(x, mid - a, 1, a * 2);
    }
    g.globalAlpha = 1;
  }

  #video(list, y, h) {
    const g = this.ctx, now = performance.now();
    for (const it of list) {
      const s = it.seg.s, x0 = this.xAt(it.t0), x1 = this.xAt(it.t1), w = x1 - x0;
      g.fillStyle = s.i % 2 ? C.shotB : C.shotA;
      g.fillRect(x0, y + 1, w - 1, h - 2);
      // shot boundary: a brighter left edge; cut inside a shot: a thin dark one
      g.fillStyle = it.part === 0 ? '#5a5d62' : '#0d0d0e';
      g.fillRect(x0, y + 1, 1, h - 2);
      const th = w > 12 ? this.#thumb(it) : null; // only segs wide enough to show one ask for a thumbnail
      if (th) {
        g.save();
        g.beginPath();
        g.rect(x0 + 1, y + 15, w - 3, h - 17);
        g.clip();
        g.drawImage(th, x0 + 2, y + 15, ((h - 17) * th.width) / th.height, h - 17);
        g.restore();
      }
      if (w > 20) {
        g.save();
        g.beginPath();
        g.rect(x0 + 2, y, w - 4, 15);
        g.clip();
        g.fillStyle = C.text;
        const label = `${s.id}${s.parts.length > 1 ? `.${it.part + 1}` : ''} ${it.seg.p.type}`;
        const fx = FX_MARK[it.seg.p.fx];
        const tx = Math.max(x0 + (fx ? 21 : 4), HEAD + 4); // fx badge sits at the cut; the label stays on screen
        if (fx) {
          g.fillStyle = C.sel;
          g.fillRect(x0 + 2, y + 3, 16, 11);
          g.fillStyle = '#000';
          g.font = '600 9px Inter, system-ui, sans-serif';
          g.fillText(fx, x0 + 4, y + 9);
          g.font = '11px Inter, system-ui, sans-serif';
        }
        g.fillStyle = C.text;
        g.fillText(label, tx, y + 9);
        g.restore();
      } else if (FX_MARK[it.seg.p.fx]) {
        g.fillStyle = C.sel;
        g.fillRect(x0, y + 2, 3, 6);
      }
      const hl = store.highlight.get(s.id);
      if (hl && hl > now) {
        g.strokeStyle = C.highlight;
        g.globalAlpha = 0.5 + 0.5 * Math.sin(now / 160);
        g.lineWidth = 2;
        g.strokeRect(x0 + 1, y + 2, w - 3, h - 4);
        g.globalAlpha = 1;
      } else if (hl) store.highlight.delete(s.id);
      if (store.sel && store.sel.shot === s.id && store.sel.part === it.part) {
        g.strokeStyle = C.sel;
        g.lineWidth = 2;
        g.strokeRect(x0 + 1, y + 2, w - 3, h - 4);
      }
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // thumbnails: the composition's own picture a few frames into each seg, drawn offscreen and cached
  // ---------------------------------------------------------------------------------------------------------------

  #thumbKey(it) {
    const g = it.seg;
    return `${g.s.id}|${it.part}|${g.start.toFixed(3)}|${g.end.toFixed(3)}|${JSON.stringify(g.p.props)}|${g.p.fx}`;
  }

  #thumbTime(g) {
    const fps = store.comp.fps;
    return g.start + Math.min(8 / fps, (g.end - g.start) * 0.4);
  }

  #thumb(it) {
    const key = this.#thumbKey(it);
    const v = this.thumbs.get(key);
    if (v && v !== 'pending') return v;
    if (!v) { this.thumbs.set(key, 'pending'); this.thumbQueue.push({ key, it, comp: store.comp }); }
    return null;
  }

  #pumpThumbs() {
    const budget = this.player.playing ? 1 : 4;
    let n = 0;
    const tA = this.timeAt(HEAD), tB = this.timeAt(this.cssW);
    while (this.thumbQueue.length && this.thumbBusy < 2 && n < budget) {
      const job = this.thumbQueue.pop(); // newest first: what is on screen now
      // stale (edited since) or scrolled out of view: forget it, it is asked for again when drawn
      if (job.comp !== store.comp || job.it.t1 < tA || job.it.t0 > tB) { this.thumbs.delete(job.key); continue; }
      n++;
      this.thumbBusy++;
      this.#makeThumb(job).catch(() => null).then((c) => {
        this.thumbBusy--;
        if (c) { this.thumbs.set(job.key, c); this.dirty = true; } else this.thumbs.delete(job.key);
        if (this.thumbs.size > 2000) this.thumbs.delete(this.thumbs.keys().next().value);
      });
    }
  }

  async #makeThumb({ it, comp }) {
    const g = it.seg, T = this.#thumbTime(g);
    let img = null;
    if (g.p.type === 'clip') {
      const p = g.p.props;
      const src = (p.in ?? 0) + (T - g.start) * (p.rate ?? 1);
      const res = await fetch(thumbUrl(p.src, src));
      if (!res.ok) return null;
      img = await createImageBitmap(await res.blob());
    } else if (g.p.type === 'photo' || g.p.type === 'drawing' || g.p.type === 'toon') {
      await loadImages(comp);
    }
    if (comp !== store.comp) return null;
    const { width: W, height: H } = comp; // this composition's frame (renderAt sets look.js W/H to it)
    const tw = Math.round((THUMB_H * W) / H);
    const c = createCanvas(tw, THUMB_H), ctx = c.getContext('2d');
    const props = g.p.props, prev = clipFrames.get(props);
    if (img) {
      if (this.scratch.width !== W || this.scratch.height !== H) { this.scratch = createCanvas(W, H); this.scratchG = this.scratch.getContext('2d'); }
      const sg = this.scratchG, sc = Math.max(W / img.width, H / img.height), sw = W / sc, sh = H / sc;
      sg.filter = GRADE_CSS[props.grade ?? 'bw'] ?? 'none';
      sg.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, W, H);
      sg.filter = 'none';
      clipFrames.set(props, { canvas: this.scratch, g: sg, have: true });
    }
    try {
      ctx.scale(tw / W, THUMB_H / H);
      comp.renderAt(ctx, T);
    } catch {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#300';
      ctx.fillRect(0, 0, tw, THUMB_H);
    } finally {
      if (img) { if (prev) clipFrames.set(props, prev); else clipFrames.delete(props); }
    }
    return c;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // input
  // ---------------------------------------------------------------------------------------------------------------

  #trackAt(y) {
    if (y < RULER) return 'ruler';
    let yy = RULER;
    for (const t of TRACKS) { if (y < yy + t.h) return t.key; yy += t.h; }
    return null;
  }

  /** Item under (x, y): { track, it } */
  hit(x, y) {
    const track = this.#trackAt(y);
    if (!track || track === 'ruler' || x < HEAD) return { track };
    const t = this.timeAt(x), tol = 4 / this.pps;
    const list = this.items[track] ?? [];
    let best = null;
    for (const it of list) {
      if (t >= it.t0 - tol && t <= it.t1 + tol) {
        if (!best || (best.t1 - best.t0) > (it.t1 - it.t0)) best = it;
        if (track === 'video' && t >= it.t0 && t < it.t1) { best = it; break; }
      }
    }
    return { track, it: best, t };
  }

  /** A cut boundary (left edge of a part that is not the shot's first) near x on the Görüntü track. */
  #cutEdge(x, y) {
    if (this.#trackAt(y) !== 'video') return null;
    for (const it of this.items.video ?? []) {
      if (it.part === 0) continue;
      if (Math.abs(this.xAt(it.t0) - x) <= 5) return it;
    }
    return null;
  }

  #bind() {
    const cv = this.canvas;
    const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const { x } = pos(e);
      if (e.ctrlKey || e.metaKey) this.zoom(Math.exp(-e.deltaY * 0.0025), Math.max(HEAD, x));
      else {
        this.x0 += (e.deltaX + e.deltaY) / this.pps;
        this.#clampScroll();
        this.dirty = true;
      }
    }, { passive: false });
    cv.addEventListener('mousemove', (e) => {
      const { x, y } = pos(e);
      this.mouse = { x, y };
      if (this.drag) return;
      const edge = this.#cutEdge(x, y);
      const { it, track } = this.hit(x, y);
      cv.style.cursor = edge ? 'ew-resize' : track === 'ruler' ? 'text' : it ? 'pointer' : 'grab';
      cv.title = it ? (track === 'video' ? `${it.seg.s.id} · ${it.seg.p.type}${it.seg.p.props.src ? ` · ${it.seg.p.props.src}` : ''}` : it.label ?? '') : '';
    });
    cv.addEventListener('mouseleave', () => { this.mouse = null; });
    cv.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const { x, y } = pos(e);
      const track = this.#trackAt(y);
      if (x < HEAD) return;
      if (track === 'ruler') {
        this.player.pause();
        this.player.seek(this.#snap(this.timeAt(x)));
        this.drag = { kind: 'seek' };
      } else {
        const edge = this.#cutEdge(x, y);
        if (edge) {
          const s = edge.seg.s, i = edge.part;
          const fps = store.comp.fps;
          this.drag = { kind: 'cut', it: edge, t: edge.t0, lo: s.start + s.parts[i - 1].at + 1 / fps, hi: s.start + s.parts[i].end - 1 / fps };
          select({ shot: s.id, part: i });
        } else {
          const { it } = this.hit(x, y);
          if (it) this.#click(track, it, this.timeAt(x));
          this.drag = { kind: 'pan', x, x0: this.x0, moved: false };
        }
      }
      e.preventDefault();
      const move = (ev) => this.#dragMove(pos(ev));
      const up = (ev) => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        this.#dragEnd(pos(ev));
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    });
  }

  #snap(t) {
    const fps = store.comp?.fps ?? 30;
    return Math.round(t * fps) / fps;
  }

  #click(track, it, t) {
    if (track === 'marks') {
      if (it.comment) { this.selComment = it.comment.id; this.onComment?.(it.comment); }
      this.player.seek(it.t0);
      if (it.comment?.t1 != null) setRange({ in: it.comment.t0, out: it.comment.t1 });
      if (it.lint?.shot) this.#selectAt(it.lint.shot, it.t0);
    } else if (track === 'video') {
      select({ shot: it.shot, part: it.part });
      this.player.seek(this.#snap(t));
    } else {
      this.player.seek(it.t0);
      if (it.shot) this.#selectAt(it.shot, it.t0);
    }
    this.dirty = true;
  }

  /** Select the part of `shot` showing at T. */
  #selectAt(shot, T) {
    const segs = store.comp.segs.filter((g) => g.s.id === shot);
    const g = segs.find((x) => T >= x.start - 1e-6 && T < x.end) ?? segs[0];
    if (g) select({ shot, part: g.s.parts.indexOf(g.p) });
  }

  #dragMove({ x }) {
    const d = this.drag;
    if (!d) return;
    if (d.kind === 'seek') this.player.seek(this.#snap(this.timeAt(x)));
    else if (d.kind === 'pan') {
      if (Math.abs(x - d.x) > 3) d.moved = true;
      this.x0 = d.x0 - (x - d.x) / this.pps;
      this.#clampScroll();
    } else if (d.kind === 'cut') {
      d.t = Math.min(d.hi, Math.max(d.lo, this.#snap(this.timeAt(x)))); // output frame inside the shot
      this.player.seek(d.t);
    }
    this.dirty = true;
  }

  #dragEnd() {
    const d = this.drag;
    this.drag = null;
    this.dirty = true;
    if (d?.kind !== 'cut') return;
    const s = d.it.seg.s, part = d.it.part;
    const at = Number((d.t - s.start).toFixed(4));
    const src = partSource(s.id, part);
    if (!src?.cut || Math.abs(at - src.cut.at) < 1e-6) return;
    const oldAt = src.cut.at;
    edit(() => {
      const delta = at - oldAt;
      src.cut.at = at;
      // roll edit: the incoming clip keeps showing the same source moment at the same absolute time
      if (src.cut.shot.type === 'clip') src.cut.shot.in = Math.max(0, Number(((src.cut.shot.in ?? 0) + delta * (src.cut.shot.rate ?? 1)).toFixed(3)));
    });
  }
}
