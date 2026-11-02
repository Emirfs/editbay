// Viewer + transport. Master clock: the <audio> of the episode mix. Each animation frame takes T from the audio
// (playing) or the playhead (paused), makes the clip frame current (videos.js) and draws comp.renderAt into the
// viewer canvas at the composition's frame size x quality (Yarım: half size with ctx.scale(0.5), Tam: full size;
// 1920x1080 -> 960x540 / 1920x1080, 1080x1920 -> 540x960 / 1080x1920). onResize fires when the canvas size changes.
import { H, W } from '../../belgesel/look.js';
import { ClipFeeder, imagesReady, loadImages } from './videos.js';

const QUALITY = { yarim: 0.5, tam: 1 };

export class Player {
  /** getComp() -> the composition to draw (the store's, or the ÖNCE one). */
  constructor(canvas, audio, getComp) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.audio = audio;
    this.getComp = getComp;
    this.feeder = new ClipFeeder();
    this.feeder.onFrame = () => this.invalidate();
    this.T = 0; // playhead (paused)
    this.playing = false;
    this.reverse = 0; // J: seconds of playhead per second backwards (manual clock, audio paused)
    this.dirty = true;
    this.quality = localStorage.getItem('kurgu.kalite') ?? 'yarim';
    this.listeners = new Set();
    this.overlay = null; // (ctx, T, scale) extra drawing after the frame (media preview)
    this.onResize = null; // () after the canvas changed size (frame size or quality): the page refits the viewer
    this.preview = null; // { draw(ctx, k) } replaces the composition (Medya tab)
    this.stats = { fps: 0, frames: 0, last: performance.now(), maxDrift: 0, drift: 0, renderMs: 0 };
    this.error = null;
    this.duration = 0;
    this.lastFrameT = -1;
    this.setQuality(this.quality);
    audio.addEventListener('ended', () => this.pause());
    audio.addEventListener('durationchange', () => { this.duration = audio.duration || this.duration; });
    requestAnimationFrame((now) => this.#loop(now));
  }

  onTick(fn) { this.listeners.add(fn); }

  setQuality(q) {
    this.quality = QUALITY[q] ? q : 'yarim';
    localStorage.setItem('kurgu.kalite', this.quality);
    this.#fit(W, H);
    this.invalidate();
  }

  /** Canvas = frame w x h x quality. */
  #fit(w, h) {
    const k = QUALITY[this.quality], cw = Math.round(w * k), ch = Math.round(h * k);
    if (this.canvas.width === cw && this.canvas.height === ch) return;
    this.canvas.width = cw;
    this.canvas.height = ch;
    this.onResize?.();
  }

  get scale() { return QUALITY[this.quality]; }

  /** Current time: the audio clock while playing. */
  get time() { return this.playing && !this.reverse ? this.audio.currentTime : this.T; }

  invalidate() { this.dirty = true; }

  play(rate = 1) {
    this.reverse = 0;
    this.audio.playbackRate = rate;
    if (!this.playing) {
      if (this.T >= this.duration - 0.05) this.T = 0;
      this.audio.currentTime = this.T;
    }
    this.playing = true;
    this.stats.maxDrift = 0;
    this.audio.play().catch((e) => { this.playing = false; this.error = `Ses çalınamadı: ${e.message}`; });
  }

  /** Backwards at `speed` x (J): the audio is paused, the playhead runs on the frame clock. */
  playReverse(speed = 1) {
    this.audio.pause();
    this.feeder.pauseAll();
    this.playing = true;
    this.reverse = speed;
  }

  pause() {
    if (this.playing && !this.reverse) this.T = this.audio.currentTime;
    this.playing = false;
    this.reverse = 0;
    this.audio.pause();
    this.feeder.pauseAll();
    this.invalidate();
  }

  toggle() { if (this.playing) this.pause(); else this.play(); }

  seek(T) {
    const fps = this.getComp()?.fps ?? 30;
    T = Math.max(0, Math.min(T, Math.max(0, (this.duration || 1e9) - 1 / fps)));
    this.T = T;
    if (this.playing && !this.reverse) this.audio.currentTime = T;
    this.invalidate();
  }

  /** Step by whole frames (paused). */
  step(frames) {
    const fps = this.getComp()?.fps ?? 30;
    if (this.playing) this.pause();
    this.seek(Math.round(this.T * fps + frames) / fps);
  }

  /** Swap the audio file (after a rebuild) keeping the playhead and the play state. */
  reloadAudio(url) {
    const was = this.playing && !this.reverse, T = this.time;
    this.audio.pause();
    this.audio.src = url;
    this.audio.addEventListener('loadedmetadata', () => {
      this.audio.currentTime = T;
      this.T = T;
      if (was) this.audio.play().catch(() => {});
    }, { once: true });
    this.audio.load();
  }

  #loop(now) {
    requestAnimationFrame((n) => this.#loop(n));
    const dt = Math.min(0.1, (now - (this.prevNow ?? now)) / 1000);
    this.prevNow = now;
    if (this.reverse) {
      this.T = Math.max(0, this.T - dt * this.reverse);
      if (this.T <= 0) this.pause();
    }
    const T = this.time;
    if (!this.playing && !this.dirty && T === this.lastFrameT) { this.#tick(T, false); return; }
    this.dirty = false;
    this.lastFrameT = T;
    this.#draw(T);
    this.#tick(T, true);
  }

  #draw(T) {
    const ctx = this.ctx, k = this.scale;
    const t0 = performance.now();
    const comp = this.preview ? null : this.getComp();
    if (comp) this.#fit(comp.width, comp.height);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    if (this.preview) {
      this.preview.draw(ctx);
    } else {
      if (!comp) return;
      const g = comp.segs[comp.segIndexAt(T)];
      if (!imagesReady(g)) {
        loadImages(comp).then(() => this.invalidate(), (e) => { this.error = e.message; });
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, W, H);
        return;
      }
      this.feeder.prepare(comp, T, this.playing && !this.reverse, this.audio.playbackRate || 1);
      if (this.playing && !this.reverse) {
        this.stats.drift = this.feeder.drift;
        this.stats.maxDrift = Math.max(this.stats.maxDrift, this.feeder.drift);
      }
      try {
        comp.renderAt(ctx, T);
        this.error = null;
      } catch (e) {
        this.error = `Çizim hatası (${g.s.id}): ${e.message}`;
      }
      // a paused frame whose clip seek has not landed: draw again when it does (feeder.onFrame)
    }
    this.overlay?.(ctx, T);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.stats.renderMs = performance.now() - t0;
    const s = this.stats, now = performance.now();
    s.frames++;
    if (now - s.last >= 500) {
      s.fps = (s.frames * 1000) / (now - s.last);
      s.frames = 0;
      s.last = now;
    }
  }

  #tick(T, drew) { for (const fn of this.listeners) fn(T, drew); }

  /** Resolve when the paused frame at T is final (every clip seek landed and drawn). */
  async frameReady(T) {
    this.pause();
    this.seek(T);
    for (let n = 0; n < 600; n++) {
      await new Promise((r) => requestAnimationFrame(r));
      const comp = this.getComp();
      const g = comp.segs[comp.segIndexAt(T)];
      if (!imagesReady(g)) continue;
      const exact = this.feeder.prepare(comp, T, false);
      if (exact && this.feeder.settled()) {
        this.invalidate();
        await new Promise((r) => requestAnimationFrame(r));
        await new Promise((r) => requestAnimationFrame(r));
        return true;
      }
    }
    return false;
  }
}
