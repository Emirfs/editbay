// Clip footage for the preview: a small pool of <video> elements feeds clipFrames (the browser counterpart of
// clip_node.js). Each frame: the clip part under T gets its <video> at source time in + (T - start) * rate, drawn
// cover-scaled and graded into a frame-sized canvas (look.js W x H) that essay_shots.js clip() reads. The next clip
// parts are preloaded and parked on their first frame so a cut shows its picture at once. Photos/drawings:
// registerMedia. Toon rigs (JSON) and backgrounds are loaded through the same media URL (no grading).
import { clipFrames } from '../../belgesel/clip_frames.js';
import { H, W } from '../../belgesel/look.js';
import { hasMedia, registerMedia } from '../../belgesel/shots.js';
import { dropToonAsset, hasToonAsset, registerToonAsset, toonAssets } from '../../belgesel/toon/toon.js';
import { createCanvas } from './canvas_shim.js';
import { mediaUrl } from './api.js';

/** ctx.filter approximations of clip_node.js GRADE_FILTERS (ffmpeg eq / colorchannelmixer). */
export const GRADE_CSS = {
  modern: 'contrast(1.06) saturate(1.04) brightness(0.99)',
  bw: 'grayscale(1) contrast(1.12) brightness(0.985) sepia(0.08)',
  color: 'saturate(0.92) contrast(1.04)',
  // film print (LUT + halation in the render): lifted blacks, compressed saturation, warm print; no expo / glow
  sinema: 'contrast(0.88) saturate(0.74) sepia(0.14) brightness(0.96)',
};

const POOL = 3; // current + next 2 (audio + SSE + these stay under the browser's 6 connections per host)
const AHEAD = 2;
const DRIFT = 0.12; // s: resync a playing video only beyond this
const SOFT = 0.02; // s: below this a playing video runs at its own rate; above, it is nudged 15 % faster / slower
const KEEP_FRAMES = 8; // clipFrames canvases kept (one frame each), least recently used dropped

/** Cover-scale a video frame into the frame-sized canvas of `g`, like ffmpeg scale=increase + crop. */
function drawCover(g, video, grade) {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh) return false;
  const W = g.canvas.width, H = g.canvas.height;
  const sc = Math.max(W / vw, H / vh);
  const sw = W / sc, sh = H / sc;
  g.filter = GRADE_CSS[grade] ?? 'none';
  g.imageSmoothingQuality = 'high';
  g.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, W, H);
  g.filter = 'none';
  return true;
}

export class ClipFeeder {
  constructor() {
    this.pool = Array.from({ length: POOL }, () => this.#makeVideo());
    this.frames = []; // props objects with a clipFrames entry, most recent last
    this.onFrame = null; // called when a paused seek lands (the player redraws)
    this.drift = 0; // |video - expected| of the current clip before resync (playing), s
    this.waiting = false; // the current clip's frame is not at its target yet
    this.proxyOf = () => false; // (src) -> whether a fresh proxy exists (set by main.js from /api/project)
    this.fpsOf = () => null; // (src) -> source frame rate, when /api/project lists it
  }

  #makeVideo() {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    const slot = { v, props: null, src: null, target: null, requested: null, seeking: false };
    v.addEventListener('seeked', () => {
      slot.seeking = false;
      if (slot.target !== null && slot.target !== slot.requested && v.paused) this.#seek(slot, slot.target);
      else this.onFrame?.();
    });
    v.addEventListener('loadeddata', () => this.onFrame?.());
    return slot;
  }

  #seek(slot, t) {
    if (slot.v.duration) t = Math.min(t, Math.max(0, slot.v.duration - 0.04));
    slot.target = t;
    if (slot.seeking) return; // the 'seeked' handler chases the latest target
    slot.seeking = true;
    slot.requested = t;
    slot.v.currentTime = t;
  }

  #entry(props) {
    let c = clipFrames.get(props);
    if (!c || c.canvas.width !== W || c.canvas.height !== H) { // new, or the frame size changed
      const canvas = createCanvas(W, H);
      const g = canvas.getContext('2d');
      g.fillStyle = '#000';
      g.fillRect(0, 0, W, H);
      c = { canvas, g, have: true, shown: null };
      clipFrames.set(props, c);
    }
    const i = this.frames.indexOf(props);
    if (i >= 0) this.frames.splice(i, 1);
    this.frames.push(props);
    while (this.frames.length > KEEP_FRAMES) clipFrames.delete(this.frames.shift());
    return c;
  }

  /**
   * Source time of a clip seg at T (clamped into the file when its duration is known). With the file's frame rate
   * known, the same source frame the render decodes (clip_node.js): output frame k = round((T - start) * fps),
   * ffmpeg -ss in + k / fps * rate keeps the first frame at or after that time; we aim at that frame's middle.
   */
  static sourceTime(g, T, duration, fps, srcFps) {
    const p = g.p.props, rate = p.rate ?? 1, t0 = p.in ?? 0;
    let t;
    if (srcFps && fps) {
      const k = Math.max(0, Math.round((T - g.start) * fps));
      t = (Math.ceil((t0 + (k / fps) * rate) * srcFps - 1e-3) + 0.5) / srcFps;
    } else t = t0 + Math.max(0, T - g.start) * rate;
    if (duration) t = Math.min(t, Math.max(0, duration - 0.04));
    return t;
  }

  /** Slot showing these props, else a free one (not among `keep`), loaded with src. */
  #slotFor(props, keep) {
    let s = this.pool.find((x) => x.props === props);
    if (s) return s;
    s = this.pool.find((x) => x.src === props.src && !keep.has(x.props))
      ?? this.pool.find((x) => !keep.has(x.props));
    s.props = props;
    this.#load(s, props.src);
    return s;
  }

  /** Point a slot at src (proxy or original, as /api/project says); keeps the slot when the URL is unchanged. */
  #load(s, src) {
    const url = mediaUrl(src, this.proxyOf(src));
    if (s.url === url) return;
    const resume = s.src === src ? s.target ?? s.v.currentTime : null;
    s.src = src;
    s.url = url;
    s.target = null;
    s.requested = null;
    s.seeking = false;
    s.v.src = url;
    if (resume !== null) s.v.addEventListener('loadedmetadata', () => this.#seek(s, resume), { once: true });
    return s;
  }

  /**
   * Make the frame for T current in clipFrames. comp = composition; playing = audio clock running.
   * Returns true when the frame is exactly the one for T (paused: after the seek landed).
   */
  prepare(comp, T, playing, speed = 1) {
    const k = comp.segIndexAt(T);
    const wanted = [];
    for (let j = k; j < comp.segs.length && wanted.length <= AHEAD; j++) if (comp.segs[j].p.type === 'clip') wanted.push(j);
    const keep = new Set(wanted.map((j) => comp.segs[j].p.props));
    const cur = comp.segs[k].p.type === 'clip' ? comp.segs[k] : null;
    for (const s of this.pool) if (!keep.has(s.props) && !s.v.paused) s.v.pause();

    let exact = true;
    for (const j of wanted) {
      const g = comp.segs[j], props = g.p.props;
      const slot = this.#slotFor(props, keep);
      const v = slot.v;
      const isCur = g === cur;
      const t = playing && isCur
        ? ClipFeeder.sourceTime(g, T, v.duration || 0)
        : ClipFeeder.sourceTime(g, isCur ? T : g.start, v.duration || 0, comp.fps, this.fpsOf(props.src));
      if (isCur && playing) {
        const base = (props.rate ?? 1) * speed;
        if (v.readyState >= 1) {
          const lag = t - v.currentTime; // > 0: the video is behind the audio clock
          const d = Math.abs(lag);
          this.drift = slot.seeking ? 0 : d;
          if (d > DRIFT && !slot.seeking) this.#seek(slot, t);
          // soft sync: a small lag (play() start-up latency) closes by a slightly faster/slower rate instead of a seek
          const want = d > SOFT ? base * (lag > 0 ? 1.15 : 0.87) : base;
          if (Math.abs(v.playbackRate - want) > 1e-3) v.playbackRate = want;
          if (v.paused && !(v.duration && t >= v.duration - 0.05)) v.play().catch(() => {});
        }
      } else {
        if (!v.paused) v.pause();
        if (v.readyState >= 1 && (slot.target === null || Math.abs(slot.target - t) > 0.004 || (!slot.seeking && Math.abs(v.currentTime - t) > 0.02))) this.#seek(slot, t);
        else if (v.readyState < 1) slot.target = t;
      }
      if (isCur) {
        const c = this.#entry(props);
        const ready = v.readyState >= 2 && !slot.seeking;
        if (v.readyState >= 2 && drawCover(c.g, v, props.grade ?? 'bw')) c.shown = v.currentTime;
        exact = ready && (playing || Math.abs(v.currentTime - t) < 0.02);
      }
    }
    this.waiting = !exact;
    return exact;
  }

  /** Whether every parked/current video has landed (for a paused frame that must be final, e.g. fidelity checks). */
  settled() {
    return this.pool.every((s) => !s.props || (!s.seeking && s.v.readyState >= 2));
  }

  pauseAll() { for (const s of this.pool) if (!s.v.paused) s.v.pause(); }

  /** A proxy finished: slots on src switch to it (proxyOf(src) now says true), keeping their position. */
  reload(src) {
    for (const s of this.pool) if (s.src === src) this.#load(s, src);
  }
}

/** Load every photo / drawing of the composition into the shots.js store (once per kind + src + grade). */
const loading = new Map();
export async function loadImages(comp) {
  const jobs = [];
  for (const g of comp.segs) {
    const { type, props } = g.p;
    if (type === 'toon') {
      for (const { src, kind } of toonAssets(props)) {
        if (hasToonAsset(src)) continue;
        const key = `toon|${src}`;
        if (!loading.has(key)) {
          loading.set(key, (async () => {
            const res = await fetch(mediaUrl(src));
            if (!res.ok) throw new Error(`${src}: HTTP ${res.status}`);
            registerToonAsset(src, kind === 'rig' ? await res.json() : await createImageBitmap(await res.blob()));
          })());
        }
        jobs.push(loading.get(key));
      }
      continue;
    }
    if (type !== 'photo' && type !== 'drawing') continue;
    if (hasMedia(type, props.src, props.grade)) continue;
    const key = `${type}|${props.src}|${props.grade}`;
    if (!loading.has(key)) {
      loading.set(key, (async () => {
        const res = await fetch(mediaUrl(props.src));
        if (!res.ok) throw new Error(`${props.src}: HTTP ${res.status}`);
        registerMedia(type, props.src, props.grade, await createImageBitmap(await res.blob()));
      })());
    }
    jobs.push(loading.get(key));
  }
  await Promise.all(jobs);
}

/** Toon rigs / images changed on disk (server `toon` event): forget them so the next frame loads them again. */
export function reloadToonAssets(changed) {
  for (const src of changed) {
    dropToonAsset(src);
    loading.delete(`toon|${src}`);
  }
}

/** Whether every image the seg at T needs is loaded (photos register asynchronously). */
export function imagesReady(g) {
  const { type, props } = g.p;
  if (type === 'toon') return toonAssets(props).every(({ src }) => hasToonAsset(src));
  return (type !== 'photo' && type !== 'drawing') || hasMedia(type, props.src, props.grade);
}
