// Part tab: fields of the selected sub-visual (shot / cut), its dialogue line and shot timing.
import { CLIP_ZOOMS } from '../../render/essay_shots.js';
import { CUT_FX } from '../../render/compose.js';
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
      this.root.replaceChildren(h('p.empty', 'Select a part on the timeline (Picture track).'));
      return;
    }
    const { es, cut, spec } = src;
    const fps = store.comp.fps, s = g.s;
    const upd = (fn) => editPart(sel, fn);
    const field = (label, ...ctl) => h('div.field', h('span.lbl', label), h('span.ctl', ...ctl));
    const sections = [];

    sections.push(h('div.insp-head',
      h('div.insp-title', h('strong', es.id), h('span.dim', ` · part ${sel.part + 1}/${s.parts.length} · ${timecode(g.start, fps)}–${timecode(g.end, fps)}`)),
      h('div.row',
        h('button.btn', { on: { click: () => splitAt(this.player.time) }, title: 'S' }, 'Cut here'),
        h('button.btn', { on: { click: () => deleteSelected() }, title: 'Delete' }, cut ? 'Delete cut' : 'Delete part'),
        h('button.btn.ghost', { on: { click: () => this.player.seek(g.start) } }, 'Go to start')),
      h('div.insp-error', { hidden: !store.compError }, store.compError ?? '')));

    if (es.vo) sections.push(h('div.section', h('div.sec-title', 'Narration'), h('p.narr', es.vo)));

    // type
    const types = Object.keys(store.comp.SHOT_TYPES).sort();
    sections.push(h('div.section',
      field('Type', h('select', { on: { change: (e) => upd(({ spec: sp }) => { sp.type = e.target.value; }) } },
        types.map((t) => h('option', { value: t, selected: t === spec.type }, t))))));

    if (spec.type === 'clip') sections.push(this.#clip(spec, g, upd, field, fps));
    if (cut) {
      sections.push(h('div.section', h('div.sec-title', 'Cut'),
        field('Start (at, s)', this.#stepper(cut.at, (v) => upd(({ cut: c }) => {
          const parts = s.parts, i = sel.part;
          const lo = i > 0 ? parts[i - 1].at + 1 / fps : 0, hi = parts[i].end - 1 / fps;
          const at = Math.round((s.start + Math.min(hi, Math.max(lo, v))) * fps) / fps - s.start; // on an output frame
          if (c.shot.type === 'clip') c.shot.in = Math.max(0, r3((c.shot.in ?? 0) + (at - c.at) * (c.shot.rate ?? 1)));
          c.at = Number(at.toFixed(4));
        }), fps)),
        field('Transition (fx)', h('select', { on: { change: (e) => { upd(({ cut: c }) => {
          setOrDelete(c, 'fx', e.target.value || undefined);
          if (!PUNCH_FX.includes(c.fx)) delete c.punch; // punch settings only exist on punch cuts
        }); this.render(); } } },
          h('option', { value: '' }, 'none'), CUT_FX.map((f) => h('option', { value: f, selected: cut.fx === f }, f)))),
        PUNCH_FX.includes(cut.fx) ? this.#punch(cut, upd, field) : null));
    }

    // text overlay lines (base clip / photo shot only: drawn over the whole shot)
    if (!cut && (spec.type === 'clip' || spec.type === 'photo')) {
      const ta = h('textarea', { rows: 3, placeholder: 'One text line per line' }, (spec.text?.lines ?? []).join('\n'));
      ta.addEventListener('change', () => upd(({ spec: sp }) => {
        const lines = ta.value.split('\n').map((l) => l.trim()).filter(Boolean);
        if (!lines.length) delete sp.text;
        else {
          sp.text = { ...(sp.text ?? {}), lines };
          if (sp.text.at && sp.text.at.length !== lines.length) delete sp.text.at;
        }
      }));
      ta.addEventListener('keydown', (e) => e.stopPropagation());
      sections.push(h('div.section', h('div.sec-title', 'Text overlay'), ta));
    }
    const kin = (cut ? spec : es.shot).kinetic;
    if (kin) sections.push(h('div.section', h('div.sec-title', 'Kinetic text'), h('p.dim', `${kin.style ?? 'stamp'}: ${kin.words.map((w) => w.text).join(' · ')}`)));

    if (es.dialogue) sections.push(this.#dialogue(es, upd, field));

    sections.push(h('div.section', h('div.sec-title', 'Shot timing'),
      field('Lead', numberInput(es.lead, (v) => upd(({ es: e }) => setOrDelete(e, 'lead', v)), { step: 0.05 }), h('span.dim', 's')),
      field('Hold', numberInput(es.hold, (v) => upd(({ es: e }) => setOrDelete(e, 'hold', v)), { step: 0.05 }), h('span.dim', 's')),
      h('p.dim.small', 'Changing the timing rebuilds the audio and the timeline.')));

    this.root.replaceChildren(...sections);
  }

  /** number input with -0.5 s / -1 frame / +1 frame / +0.5 s buttons */
  #stepper(value, commit, fps) {
    const inp = numberInput(r3(value ?? 0), (v) => commit(v ?? 0), { step: 1 / fps, width: '86px' });
    const b = (label, d) => h('button.btn.mini', { on: { click: () => commit(r3((Number(inp.value) || 0) + d)) } }, label);
    return h('span.stepper', b('−0.5s', -0.5), b('−1f', -1 / fps), inp, b('+1f', 1 / fps), b('+0.5s', 0.5));
  }

  #clip(spec, g, upd, field, fps) {
    const media = (store.project.media ?? []).find((m) => m.src === spec.src);
    const srcBtn = h('button.src-btn', { on: { click: () => this.#picker(spec, upd) }, title: 'Change the source' },
      h('img', { src: thumbUrl(spec.src, spec.in ?? 0), alt: '' }),
      h('span', spec.src, media ? h('span.dim', ` · ${media.duration?.toFixed(1)} s`) : h('span.bad', ' · file missing')));
    const xyz = (key) => ['x', 'y', 'z'].map((k) => numberInput(spec[key]?.[k], (v) => upd(({ spec: sp }) => {
      const o = { ...(sp[key] ?? {}) };
      setOrDelete(o, k, v);
      if (Object.keys(o).length) sp[key] = o; else delete sp[key];
    }), { step: k === 'z' ? 0.01 : 0.01, placeholder: k === 'z' ? (key === 'to' ? 'z+0.04' : '1') : '0.5', width: '62px' }));
    const yz = store.project.analysis?.faces?.[spec.src];
    return h('div.section', h('div.sec-title', 'Clip'),
      field('Source', srcBtn),
      field('In (in, s)', this.#stepper(spec.in ?? 0, (v) => upd(({ spec: sp }) => { sp.in = Math.max(0, r3(v)); }), fps)),
      field('Speed (rate)', numberInput(spec.rate, (v) => upd(({ spec: sp }) => setOrDelete(sp, 'rate', v)), { step: 0.05, min: 0.1, placeholder: '1', width: '70px' })),
      field('Zoom', h('select', { on: { change: (e) => upd(({ spec: sp }) => setOrDelete(sp, 'zoom', e.target.value || undefined)) } },
        h('option', { value: '' }, 'none'), Object.keys(CLIP_ZOOMS).map((z) => h('option', { value: z, selected: spec.zoom === z }, z)))),
      field('Camera start (from)', ...xyz('from')),
      field('Camera end (to)', ...xyz('to')),
      h('div.row',
        h('button.btn', { on: { click: () => this.overlay.startPick() } }, 'Pick focus'),
        h('span.dim.small', yz ? 'Faces are shown as boxes on the picture; click a box to focus there.' : 'No face analysis for this source.')),
      g.p.props.grade ? h('p.dim.small', `Grade: ${g.p.props.grade}`) : null);
  }

  #picker(spec, upd) {
    const list = (store.project.media ?? []).filter((m) => m.kind === 'video');
    const q = h('input.search', { type: 'search', placeholder: 'Search…' });
    const grid = h('div.picker-grid');
    const close = () => dlg.remove();
    const fill = () => {
      const s = q.value.toLowerCase();
      grid.replaceChildren(...list.filter((m) => m.src.toLowerCase().includes(s)).map((m) => h('button.pick', {
        on: { click: () => { upd(({ spec: sp }) => { sp.src = m.src; if ((sp.in ?? 0) > m.duration - 1) sp.in = 0; }); close(); } },
        class: m.src === spec.src ? 'pick current' : 'pick',
      }, h('img', { src: thumbUrl(m.src, Math.min(5, (m.duration ?? 10) / 3)), loading: 'lazy', alt: '' }),
      h('span.name', m.src), h('span.dim', `${(m.duration ?? 0).toFixed(0)} s${m.used ? ' · in use' : ''}`))));
    };
    q.addEventListener('input', fill);
    q.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); });
    const dlg = h('div.modal', { on: { click: (e) => { if (e.target === dlg) close(); } } },
      h('div.modal-box.wide', h('div.modal-head', h('strong', 'Pick a source'), h('button.btn.ghost', { on: { click: close } }, 'Close')), q, grid));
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
    const an = store.project.analysis?.dialogue?.[es.id];
    const sugg = an?.suggest;
    return h('div.section', h('div.sec-title', 'Show dialogue'),
      field('Source', h('span', d.src)),
      field('In (in)', numberInput(d.in, set('in'), { step: 0.01, width: '86px' }), h('span.dim', 's')),
      field('Out (out)', numberInput(d.out, set('out'), { step: 0.01, width: '86px' }), h('span.dim', `s · ${(d.out - d.in).toFixed(2)} s`)),
      field('Text', text('text', 'Subtitle')),
      field('Speaker', text('speaker', 'Name')),
      field('Pre-roll (pre)', numberInput(d.pre, set('pre'), { step: 0.05, placeholder: '0.3', width: '70px' })),
      field('Post-roll (post)', numberInput(d.post, set('post'), { step: 0.05, placeholder: '0.4', width: '70px' })),
      this.#cues(es, upd, field),
      an ? h('div.suggest',
        h('div.dim.small', `Heard: “${an.heard ?? ''}”${an.match != null ? ` · match ${(an.match * 100).toFixed(0)}%` : ''}`),
        sugg ? h('div.row', h('span', `Suggestion: in ${sugg.in?.toFixed(2)} · out ${sugg.out?.toFixed(2)}${an.cues?.length ? ` · ${an.cues.length} subtitle lines` : ''}`),
          h('button.btn', { on: { click: () => {
            upd(({ es: e }) => {
              e.dialogue.in = r3(sugg.in);
              e.dialogue.out = r3(sugg.out);
              if (an.cues?.length) e.dialogue.cues = structuredClone(an.cues);
            });
            this.render();
          } } }, 'Apply suggestion')) : null) : null);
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
      return h('span.stepper', b('−1f', -step), inp, b('+1f', step));
    };
    const rows = cues.map((c, i) => {
      const ta = h('textarea', { rows: Math.max(1, c.text.split('\n').length), placeholder: 'Subtitle (Enter: new line, "- " speaker change)' }, c.text);
      ta.addEventListener('change', () => change((l) => { l[i].text = ta.value; }));
      ta.addEventListener('keydown', (e) => e.stopPropagation());
      return h('div.cue',
        h('div.row', h('span.dim.small', `${i + 1}`), time('start', i, 'start'), h('span.dim', '–'), time('end', i, 'end')),
        ta,
        h('div.row',
          h('button.btn.mini', { title: 'Split the line in half', on: { click: () => change((l) => {
            const a = l[i], mid = r3((a.start + a.end) / 2);
            const [t1, t2] = splitText(a.text);
            l.splice(i, 1, { start: a.start, end: mid, text: t1 }, { start: mid, end: a.end, text: t2 });
          }, true) } }, 'Split'),
          h('button.btn.mini.ghost', { on: { click: () => change((l) => { l.splice(i, 1); }, true) } }, 'Delete')));
    });
    const add = h('button.btn.mini', { on: { click: () => change((l) => {
      const d = es.dialogue, last = l.at(-1);
      const start = r3(last ? last.end : d.in), end = r3(Math.min(d.out + (d.post ?? 0.4), start + 1.5));
      l.push({ start, end: Math.max(end, r3(start + step)), text: '' });
    }, true) } }, '+ Add line');
    return h('div.cues',
      field('Subtitle lines', h('span.dim.small', cues.length ? `${cues.length} lines · source seconds` : 'none: the text is shown as one line')),
      rows, h('div.row', add),
      h('p.dim.small.cue-hint', { hidden: this.cuesEdited !== es.id }, 'The subtitle file updates on the next build.'));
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
      field('Punch scale', numberInput(p.scale, (v) => set('scale', v === undefined ? v : Math.min(1.6, Math.max(1, v))), { step: 0.01, min: 1, max: 1.6, placeholder: '1.15', width: '70px' })),
      field('Punch length', numberInput(p.frames, (v) => set('frames', v === undefined ? v : Math.min(45, Math.max(1, Math.round(v)))), { step: 1, min: 1, max: 45, placeholder: '6', width: '70px' }), h('span.dim', 'frames')),
      field('Punch focus', numberInput(p.x, (v) => set('x', v), { step: 0.01, min: 0, max: 1, placeholder: '0.5', width: '62px' }),
        numberInput(p.y, (v) => set('y', v), { step: 0.01, min: 0, max: 1, placeholder: '0.5', width: '62px' })),
      h('div.row', h('button.btn', { on: { click: () => this.overlay.startPick() } }, 'Pick focus'),
        h('span.dim.small', 'The punch scales toward this point; clicking a face box on the picture sets the focus there too.')));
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
