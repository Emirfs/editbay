// DOM layer over the viewer canvas: error bar, ÖNCE label, fps readout (F), faces from analysis/yuzler.json for
// the selected clip part (click = focus there), the punch focus point of a punch cut and the "Odak seç" pick mode.
import { CLIP_ZOOMS } from '../../belgesel/essay_shots.js';
import { H, W } from '../../belgesel/look.js';
import { clamp, ease, lerp, seg } from '../../lib/util.js';
import { editPart, PUNCH_FX } from './actions.js';
import { selectedSeg, store } from './store.js';
import { h } from './ui.js';

/** The clip() camera at part time t: { sx, sy, z } in cover-canvas (W x H) pixels (essay_shots.js clip). */
export function clipCamera(p, t, d) {
  const a = { x: 0.5, y: 0.5, z: 1, ...p.from };
  const b = { ...a, z: a.z + 0.04, ...p.to };
  const u = lerp(seg(t, 0, d), ease.smooth(seg(t, 0, d)), 0.4);
  let z = lerp(a.z, b.z, u);
  if (p.zoom && CLIP_ZOOMS[p.zoom]) z = a.z * CLIP_ZOOMS[p.zoom](t, d);
  z = Math.max(1, z);
  const sw = W / z, sh = H / z;
  return { z, sx: clamp(lerp(a.x, b.x, u) * W - sw / 2, 0, W - sw), sy: clamp(lerp(a.y, b.y, u) * H - sh / 2, 0, H - sh) };
}

export class Overlay {
  constructor(layer, player) {
    this.layer = layer;
    this.player = player;
    this.err = h('div.errbar', { hidden: true });
    this.before = h('div.before-label', { hidden: true }, 'ÖNCE');
    this.debug = h('div.debug', { hidden: localStorage.getItem('kurgu.debug') !== '1' });
    this.faces = h('div.faces');
    this.punchPt = h('div.punch-pt', { hidden: true });
    this.pickHint = h('div.pick-hint', { hidden: true }, 'Odak için görüntüye tıklayın (Esc: vazgeç)');
    layer.append(this.faces, this.punchPt, this.err, this.before, this.pickHint, this.debug);
    this.picking = false;
    this.showFaces = false; // the Parça tab is open
    this.abLabel = false;
    layer.addEventListener('click', (e) => this.#click(e));
    player.onTick((T) => this.#tick(T));
    this.lastFacesKey = '';
  }

  toggleDebug() {
    this.debug.hidden = !this.debug.hidden;
    localStorage.setItem('kurgu.debug', this.debug.hidden ? '0' : '1');
  }

  startPick() {
    const g = selectedSeg();
    if (!g || (g.p.type !== 'clip' && !PUNCH_FX.includes(g.p.fx))) return;
    this.picking = true;
    this.layer.classList.add('picking');
    this.pickHint.hidden = false;
  }

  stopPick() {
    this.picking = false;
    this.layer.classList.remove('picking');
    this.pickHint.hidden = true;
  }

  /** Part time of the selected seg at the playhead (or its first frame when the playhead is elsewhere). */
  #partTime(g, T) {
    return T >= g.start && T < g.end ? T - g.start : 0;
  }

  /**
   * Aim the selected part at a point: a punch cut gets punch.x/y (frame fractions: where it was clicked on screen);
   * any other clip part gets its camera from/to (cover-canvas fractions).
   */
  #focus({ camX, camY, frameX, frameY }) {
    const r = (v) => Number(clamp(v).toFixed(3));
    editPart(store.sel, ({ cut, spec }) => {
      if (cut && PUNCH_FX.includes(cut.fx)) cut.punch = { ...(cut.punch ?? {}), x: r(frameX), y: r(frameY) };
      else if (camX !== undefined) {
        spec.from = { ...(spec.from ?? {}), x: r(camX), y: r(camY) };
        spec.to = { ...(spec.to ?? {}), x: r(camX), y: r(camY) };
      }
    });
    store.emit('ep', { source: 'overlay' }); // the inspector shows the new numbers
  }

  #click(e) {
    if (!this.picking) return;
    const g = selectedSeg();
    if (!g) return this.stopPick();
    const r = this.layer.getBoundingClientRect();
    const X = ((e.clientX - r.left) / r.width) * W, Y = ((e.clientY - r.top) / r.height) * H;
    const at = { frameX: X / W, frameY: Y / H };
    if (g.p.type === 'clip') {
      const cam = clipCamera(g.p.props, this.#partTime(g, this.player.time), g.end - g.start);
      Object.assign(at, { camX: (cam.sx + X / cam.z) / W, camY: (cam.sy + Y / cam.z) / H });
    }
    this.#focus(at);
    this.stopPick();
  }

  /** Punch focus point of the selected punch cut, while the Parça tab is open. */
  #punchPoint() {
    const g = this.showFaces && !this.player.preview ? selectedSeg() : null;
    const on = g && PUNCH_FX.includes(g.p.fx);
    this.punchPt.hidden = !on;
    if (!on) return;
    this.punchPt.style.left = `${(g.p.punch?.x ?? 0.5) * 100}%`;
    this.punchPt.style.top = `${(g.p.punch?.y ?? 0.5) * 100}%`;
    this.punchPt.title = `Punch odağı ${g.p.fx} ×${g.p.punch?.scale ?? 1.15}`;
  }

  #tick(T) {
    const err = store.compError ?? this.player.error;
    this.err.hidden = !err;
    if (err) this.err.textContent = err;
    this.before.hidden = !this.abLabel;
    if (!this.debug.hidden) {
      const s = this.player.stats;
      const rate = this.player.playing ? `${s.fps.toFixed(1)} fps` : 'duraklatıldı';
      this.debug.textContent = `${rate} · çizim ${s.renderMs.toFixed(1)} ms · kayma ${(s.drift * 1000).toFixed(0)} ms (en çok ${(s.maxDrift * 1000).toFixed(0)}) · ${this.player.quality === 'tam' ? 'Tam' : 'Yarım'}${this.player.feeder.waiting ? ' · kare bekleniyor' : ''}`;
    }
    this.#faces(T);
    this.#punchPoint();
  }

  #faces(T) {
    const g = this.showFaces && !this.player.preview ? selectedSeg() : null;
    const yz = store.project?.analysis?.yuzler;
    const p = g?.p.props;
    const info = g && g.p.type === 'clip' && yz?.[p.src];
    if (!info?.samples?.length) {
      if (this.lastFacesKey) { this.faces.replaceChildren(); this.lastFacesKey = ''; }
      return;
    }
    const t = this.#partTime(g, T), d = g.end - g.start;
    const srcT = (p.in ?? 0) + t * (p.rate ?? 1);
    let best = null;
    for (const s of info.samples) if (!best || Math.abs(s.t - srcT) < Math.abs(best.t - srcT)) best = s;
    if (!best || Math.abs(best.t - srcT) > (info.step ?? 1) * 1.5) best = null;
    const cam = clipCamera(p, t, d);
    const key = `${best?.t}|${cam.sx.toFixed(1)}|${cam.sy.toFixed(1)}|${cam.z.toFixed(4)}`;
    if (key === this.lastFacesKey) return;
    this.lastFacesKey = key;
    const vw = info.w, vh = info.h, sc = Math.max(W / vw, H / vh);
    const ox = (vw * sc - W) / 2, oy = (vh * sc - H) / 2;
    const boxes = (best?.faces ?? []).map((f) => {
      const cx = f.x * vw * sc - ox, cy = f.y * vh * sc - oy; // cover-canvas px
      const bw = f.w * vw * sc * cam.z, bh = f.h * vh * sc * cam.z;
      const X = (cx - cam.sx) * cam.z, Y = (cy - cam.sy) * cam.z;
      const el = h('button.face', {
        title: `Yüz (${(f.score ?? 0).toFixed(2)}): buraya odaklan`,
        style: { left: `${((X - bw / 2) / W) * 100}%`, top: `${((Y - bh / 2) / H) * 100}%`, width: `${(bw / W) * 100}%`, height: `${(bh / H) * 100}%` },
        on: { click: (e) => { e.stopPropagation(); this.#focus({ camX: cx / W, camY: cy / H, frameX: X / W, frameY: Y / H }); this.stopPick(); } },
      });
      return el;
    });
    this.faces.replaceChildren(...boxes);
  }
}
