// Parça tab: fields of the selected sub-visual (shot / cut), its dialogue line and shot timing.
import { CLIP_ZOOMS } from '../../belgesel/essay_shots.js';
import { CUT_FX } from '../../belgesel/compose.js';
import { deleteSelected, editPart, PUNCH_FX, setOrDelete, splitAt } from './actions.js';
import { thumbUrl } from './api.js';
import { partSource, selectedSeg, store } from './store.js';
import { h, numberInput, timecode } from './ui.js';

const r3 = (v) => Number(Number(v).toFixed(3));

export class Inspector {
  constructor(root, { player, overlay }) {
    this.root = root;
    this.player = player;
    this.overlay = overlay;
    store.on('select', () => this.render());
    store.on('ep', (e) => { if (e?.source !== 'inspector') this.render(); });
    store.on('comp', () => this.#status());
    store.on('analysis', () => this.render());
  }

  #status() {
    const el = this.root.querySelector('.insp-error');
    if (el) { el.hidden = !store.compError; el.textContent = store.compError ?? ''; }
  }

  render() {
    const sel = store.sel, g = selectedSeg();
    const src = sel && partSource(sel.shot, sel.part);
    if (!g || !src) {
      this.root.replaceChildren(h('p.empty', 'Zaman çizelgesinde bir parça seçin (Görüntü izi).'));
      return;
    }
    const { es, cut, spec } = src;
    const fps = store.comp.fps, s = g.s;
    const upd = (fn) => editPart(sel, fn);
    const field = (label, ...ctl) => h('div.field', h('span.lbl', label), h('span.ctl', ...ctl));
    const sections = [];

    sections.push(h('div.insp-head',
      h('div.insp-title', h('strong', es.id), h('span.dim', ` · parça ${sel.part + 1}/${s.parts.length} · ${timecode(g.start, fps)}–${timecode(g.end, fps)}`)),
      h('div.row',
        h('button.btn', { on: { click: () => splitAt(this.player.time) }, title: 'S' }, 'Burada kes'),
        h('button.btn', { on: { click: () => deleteSelected() }, title: 'Delete' }, cut ? 'Kesmeyi sil' : 'Parçayı sil'),
        h('button.btn.ghost', { on: { click: () => this.player.seek(g.start) } }, 'Başına git')),
      h('div.insp-error', { hidden: !store.compError }, store.compError ?? '')));

    if (es.vo) sections.push(h('div.section', h('div.sec-title', 'Anlatım'), h('p.narr', es.vo)));

    // type
    const types = Object.keys(store.comp.SHOT_TYPES).sort();
    sections.push(h('div.section',
      field('Tür', h('select', { on: { change: (e) => upd(({ spec: sp }) => { sp.type = e.target.value; }) } },
        types.map((t) => h('option', { value: t, selected: t === spec.type }, t))))));

    if (spec.type === 'clip') sections.push(this.#clip(spec, g, upd, field, fps));
    if (cut) {
      sections.push(h('div.section', h('div.sec-title', 'Kesme'),
        field('Başlangıç (at, s)', this.#stepper(cut.at, (v) => upd(({ cut: c }) => {
          const parts = s.parts, i = sel.part;
          const lo = i > 0 ? parts[i - 1].at + 1 / fps : 0, hi = parts[i].end - 1 / fps;
          const at = Math.round((s.start + Math.min(hi, Math.max(lo, v))) * fps) / fps - s.start; // on an output frame
          if (c.shot.type === 'clip') c.shot.in = Math.max(0, r3((c.shot.in ?? 0) + (at - c.at) * (c.shot.rate ?? 1)));
          c.at = Number(at.toFixed(4));
        }), fps)),
        field('Geçiş (fx)', h('select', { on: { change: (e) => { upd(({ cut: c }) => {
          setOrDelete(c, 'fx', e.target.value || undefined);
          if (!PUNCH_FX.includes(c.fx)) delete c.punch; // punch settings only exist on punch cuts
        }); this.render(); } } },
          h('option', { value: '' }, 'yok'), CUT_FX.map((f) => h('option', { value: f, selected: cut.fx === f }, f)))),
        PUNCH_FX.includes(cut.fx) ? this.#punch(cut, upd, field) : null));
    }

    // text overlay lines (base clip / photo shot only: drawn over the whole shot)
    if (!cut && (spec.type === 'clip' || spec.type === 'photo')) {
      const ta = h('textarea', { rows: 3, placeholder: 'Her satır bir yazı satırı' }, (spec.text?.lines ?? []).join('\n'));
      ta.addEventListener('change', () => upd(({ spec: sp }) => {
        const lines = ta.value.split('\n').map((l) => l.trim()).filter(Boolean);
        if (!lines.length) delete sp.text;
        else {
          sp.text = { ...(sp.text ?? {}), lines };
          if (sp.text.at && sp.text.at.length !== lines.length) delete sp.text.at;
        }
      }));
      ta.addEventListener('keydown', (e) => e.stopPropagation());
      sections.push(h('div.section', h('div.sec-title', 'Yazı katmanı'), ta));
    }
    const kin = (cut ? spec : es.shot).kinetic;
    if (kin) sections.push(h('div.section', h('div.sec-title', 'Kinetik yazı'), h('p.dim', `${kin.style ?? 'stamp'}: ${kin.words.map((w) => w.text).join(' · ')}`)));

    if (es.dialogue) sections.push(this.#dialogue(es, upd, field));

    sections.push(h('div.section', h('div.sec-title', 'Çekim zamanlaması'),
      field('Lead', numberInput(es.lead, (v) => upd(({ es: e }) => setOrDelete(e, 'lead', v)), { step: 0.05 }), h('span.dim', 's')),
      field('Hold', numberInput(es.hold, (v) => upd(({ es: e }) => setOrDelete(e, 'hold', v)), { step: 0.05 }), h('span.dim', 's')),
      h('p.dim.small', 'Zamanlama değişince ses ve zaman çizelgesi yeniden kurulur.')));

    this.root.replaceChildren(...sections);
  }

  /** number input with -0.5 s / -1 frame / +1 frame / +0.5 s buttons */
  #stepper(value, commit, fps) {
    const inp = numberInput(r3(value ?? 0), (v) => commit(v ?? 0), { step: 1 / fps, width: '86px' });
    const b = (label, d) => h('button.btn.mini', { on: { click: () => commit(r3((Number(inp.value) || 0) + d)) } }, label);
    return h('span.stepper', b('−0.5s', -0.5), b('−1k', -1 / fps), inp, b('+1k', 1 / fps), b('+0.5s', 0.5));
  }

  #clip(spec, g, upd, field, fps) {
    const media = (store.project.media ?? []).find((m) => m.src === spec.src);
    const srcBtn = h('button.src-btn', { on: { click: () => this.#picker(spec, upd) }, title: 'Kaynağı değiştir' },
      h('img', { src: thumbUrl(spec.src, spec.in ?? 0), alt: '' }),
      h('span', spec.src, media ? h('span.dim', ` · ${media.duration?.toFixed(1)} s`) : h('span.bad', ' · dosya yok')));
    const xyz = (key) => ['x', 'y', 'z'].map((k) => numberInput(spec[key]?.[k], (v) => upd(({ spec: sp }) => {
      const o = { ...(sp[key] ?? {}) };
      setOrDelete(o, k, v);
      if (Object.keys(o).length) sp[key] = o; else delete sp[key];
    }), { step: k === 'z' ? 0.01 : 0.01, placeholder: k === 'z' ? (key === 'to' ? 'z+0.04' : '1') : '0.5', width: '62px' }));
    const yz = store.project.analysis?.yuzler?.[spec.src];
    return h('div.section', h('div.sec-title', 'Klip'),
      field('Kaynak', srcBtn),
      field('Giriş (in, s)', this.#stepper(spec.in ?? 0, (v) => upd(({ spec: sp }) => { sp.in = Math.max(0, r3(v)); }), fps)),
      field('Hız (rate)', numberInput(spec.rate, (v) => upd(({ spec: sp }) => setOrDelete(sp, 'rate', v)), { step: 0.05, min: 0.1, placeholder: '1', width: '70px' })),
      field('Zoom', h('select', { on: { change: (e) => upd(({ spec: sp }) => setOrDelete(sp, 'zoom', e.target.value || undefined)) } },
        h('option', { value: '' }, 'yok'), Object.keys(CLIP_ZOOMS).map((z) => h('option', { value: z, selected: spec.zoom === z }, z)))),
      field('Kamera başı (from)', ...xyz('from')),
      field('Kamera sonu (to)', ...xyz('to')),
      h('div.row',
        h('button.btn', { on: { click: () => this.overlay.startPick() } }, 'Odak seç'),
        h('span.dim.small', yz ? 'Yüzler görüntüde kutu olarak gösterilir; kutuya tıklamak oraya odaklar.' : 'Bu kaynak için yüz analizi yok.')),
      g.p.props.grade ? h('p.dim.small', `Renk: ${g.p.props.grade}`) : null);
  }

  #picker(spec, upd) {
    const list = (store.project.media ?? []).filter((m) => m.kind === 'video');
    const q = h('input.search', { type: 'search', placeholder: 'Ara…' });
    const grid = h('div.picker-grid');
    const close = () => dlg.remove();
    const fill = () => {
      const s = q.value.toLowerCase();
      grid.replaceChildren(...list.filter((m) => m.src.toLowerCase().includes(s)).map((m) => h('button.pick', {
        on: { click: () => { upd(({ spec: sp }) => { sp.src = m.src; if ((sp.in ?? 0) > m.duration - 1) sp.in = 0; }); close(); } },
        class: m.src === spec.src ? 'pick current' : 'pick',
      }, h('img', { src: thumbUrl(m.src, Math.min(5, (m.duration ?? 10) / 3)), loading: 'lazy', alt: '' }),
      h('span.name', m.src), h('span.dim', `${(m.duration ?? 0).toFixed(0)} s${m.used ? ' · kullanılıyor' : ''}`))));
    };
    q.addEventListener('input', fill);
    q.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); });
    const dlg = h('div.modal', { on: { click: (e) => { if (e.target === dlg) close(); } } },
      h('div.modal-box.wide', h('div.modal-head', h('strong', 'Kaynak seç'), h('button.btn.ghost', { on: { click: close } }, 'Kapat')), q, grid));
    document.body.append(dlg);
    fill();
    q.focus();
  }

  #dialogue(es, upd, field) {
    const d = es.dialogue;
    const set = (k) => (v) => upd(({ es: e }) => setOrDelete(e.dialogue, k, v));
    const text = (k, ph) => {
      const el = h('input', { type: 'text', value: d[k] ?? '', placeholder: ph });
      el.addEventListener('change', () => set(k)(el.value || undefined));
      el.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') el.blur(); });
      return el;
    };
    const an = store.project.analysis?.diyalog?.[es.id];
    const sugg = an?.suggest;
    return h('div.section', h('div.sec-title', 'Dizi diyaloğu'),
      field('Kaynak', h('span', d.src)),
      field('Giriş (in)', numberInput(d.in, set('in'), { step: 0.01, width: '86px' }), h('span.dim', 's')),
      field('Çıkış (out)', numberInput(d.out, set('out'), { step: 0.01, width: '86px' }), h('span.dim', `s · ${(d.out - d.in).toFixed(2)} s`)),
      field('Metin', text('text', 'Altyazı')),
      field('Konuşmacı', text('speaker', 'İsim')),
      field('Ön (pre)', numberInput(d.pre, set('pre'), { step: 0.05, placeholder: '0.3', width: '70px' })),
      field('Son (post)', numberInput(d.post, set('post'), { step: 0.05, placeholder: '0.4', width: '70px' })),
      this.#cues(es, upd, field),
      an ? h('div.suggest',
        h('div.dim.small', `Duyulan: “${an.heard ?? ''}”${an.match != null ? ` · eşleşme ${(an.match * 100).toFixed(0)}%` : ''}`),
        sugg ? h('div.row', h('span', `Öneri: in ${sugg.in?.toFixed(2)} · out ${sugg.out?.toFixed(2)}${an.cues?.length ? ` · ${an.cues.length} altyazı satırı` : ''}`),
          h('button.btn', { on: { click: () => {
            upd(({ es: e }) => {
              e.dialogue.in = r3(sugg.in);
              e.dialogue.out = r3(sugg.out);
              if (an.cues?.length) e.dialogue.cues = structuredClone(an.cues);
            });
            this.render();
          } } }, 'Öneriyi uygula')) : null) : null);
  }

  /**
   * dialogue.cues: subtitle lines in SOURCE-file seconds (essay_shots.js dialogueCues); text may hold "\n" line
   * breaks and "- " speaker-turn lines. Not a timing field: no rebuild, but the SRT only follows on the next build.
   */
  #cues(es, upd, field) {
    const cues = es.dialogue.cues ?? [];
    const step = 1 / (store.media?.get(es.dialogue.src)?.fps || store.comp.fps);
    const change = (fn, rerender = false) => {
      upd(({ es: e }) => {
        const list = e.dialogue.cues ?? [];
        fn(list);
        if (list.length) e.dialogue.cues = list; else delete e.dialogue.cues;
      });
      this.cuesEdited = es.id;
      if (rerender) this.render();
      else this.root.querySelector('.cue-hint')?.removeAttribute('hidden');
    };
    const time = (k, i, key) => {
      const inp = numberInput(r3(cues[i][key]), (v) => change((l) => { l[i][key] = r3(v ?? 0); }), { step, width: '76px' });
      const b = (label, d) => h('button.btn.mini', { on: { click: () => {
        inp.value = r3((Number(inp.value) || 0) + d);
        change((l) => { l[i][key] = Number(inp.value); });
      } } }, label);
      return h('span.stepper', b('−1k', -step), inp, b('+1k', step));
    };
    const rows = cues.map((c, i) => {
      const ta = h('textarea', { rows: Math.max(1, c.text.split('\n').length), placeholder: 'Altyazı (Enter: yeni satır, "- " konuşmacı değişimi)' }, c.text);
      ta.addEventListener('change', () => change((l) => { l[i].text = ta.value; }));
      ta.addEventListener('keydown', (e) => e.stopPropagation());
      return h('div.cue',
        h('div.row', h('span.dim.small', `${i + 1}`), time('start', i, 'start'), h('span.dim', '–'), time('end', i, 'end')),
        ta,
        h('div.row',
          h('button.btn.mini', { title: 'Satırı ortadan ikiye böl', on: { click: () => change((l) => {
            const a = l[i], mid = r3((a.start + a.end) / 2);
            const [t1, t2] = splitText(a.text);
            l.splice(i, 1, { start: a.start, end: mid, text: t1 }, { start: mid, end: a.end, text: t2 });
          }, true) } }, 'Böl'),
          h('button.btn.mini.ghost', { on: { click: () => change((l) => { l.splice(i, 1); }, true) } }, 'Sil')));
    });
    const add = h('button.btn.mini', { on: { click: () => change((l) => {
      const d = es.dialogue, last = l.at(-1);
      const start = r3(last ? last.end : d.in), end = r3(Math.min(d.out + (d.post ?? 0.4), start + 1.5));
      l.push({ start, end: Math.max(end, r3(start + step)), text: '' });
    }, true) } }, '+ Satır ekle');
    return h('div.cues',
      field('Altyazı satırları', h('span.dim.small', cues.length ? `${cues.length} satır · kaynak saniyesi` : 'yok: metin tek satır gösterilir')),
      rows, h('div.row', add),
      h('p.dim.small.cue-hint', { hidden: this.cuesEdited !== es.id }, 'Altyazı dosyası bir sonraki derlemede güncellenir.'));
  }

  /** punch: {scale, frames, x, y} on a punchIn / punchOut cut (compose.js checkPunch ranges). */
  #punch(cut, upd, field) {
    const set = (k, v) => upd(({ cut: c }) => {
      const p = { ...(c.punch ?? {}) };
      setOrDelete(p, k, v);
      if (Object.keys(p).length) c.punch = p; else delete c.punch;
    });
    const p = cut.punch ?? {};
    return h('div.punch',
      field('Punch ölçeği', numberInput(p.scale, (v) => set('scale', v === undefined ? v : Math.min(1.6, Math.max(1, v))), { step: 0.01, min: 1, max: 1.6, placeholder: '1.15', width: '70px' })),
      field('Punch süresi', numberInput(p.frames, (v) => set('frames', v === undefined ? v : Math.min(45, Math.max(1, Math.round(v)))), { step: 1, min: 1, max: 45, placeholder: '6', width: '70px' }), h('span.dim', 'kare')),
      field('Punch odağı', numberInput(p.x, (v) => set('x', v), { step: 0.01, min: 0, max: 1, placeholder: '0.5', width: '62px' }),
        numberInput(p.y, (v) => set('y', v), { step: 0.01, min: 0, max: 1, placeholder: '0.5', width: '62px' })),
      h('div.row', h('button.btn', { on: { click: () => this.overlay.startPick() } }, 'Odak seç'),
        h('span.dim.small', 'Punch bu noktaya doğru büyür; görüntüdeki yüz kutusuna tıklamak da odağı oraya koyar.')));
  }
}

/** Split a cue text in two: at its middle line break, else at the word nearest the middle. */
function splitText(text) {
  const lines = text.split('\n');
  if (lines.length > 1) {
    const k = Math.ceil(lines.length / 2);
    return [lines.slice(0, k).join('\n'), lines.slice(k).join('\n')];
  }
  const words = text.split(' ');
  if (words.length < 2) return [text, ''];
  const k = Math.ceil(words.length / 2);
  return [words.slice(0, k).join(' '), words.slice(k).join(' ')];
}
