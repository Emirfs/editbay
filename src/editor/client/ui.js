// Small DOM helpers shared by the panels: element builder, time formatting, toasts.

/** h('div.cls#id', {attrs, on: {click}}, ...children) */
export function h(tag, props, ...children) {
  const [, name = 'div', rest = ''] = tag.match(/^([a-z0-9-]*)(.*)$/i);
  const el = document.createElement(name || 'div');
  for (const part of rest.match(/[.#][^.#]+/g) ?? []) {
    if (part[0] === '.') el.classList.add(part.slice(1));
    else el.id = part.slice(1);
  }
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) {
    children.unshift(props);
    props = null;
  }
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
    else if (k === 'value' || k === 'checked' || k === 'disabled') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : String(c));
  }
}

/** mm:ss.ff (frames) */
export function timecode(T, fps = 30) {
  const f = Math.max(0, Math.round(T * fps));
  const s = Math.floor(f / fps), m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.${String(f % fps).padStart(2, '0')}`;
}

/** m:ss for rulers and lists */
export function mmss(T) {
  const s = Math.max(0, Math.floor(T + 1e-6));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** m:ss.s for comment ranges */
export function mmssd(T) {
  const s = Math.max(0, T);
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
}

/** Transient message at the bottom of the viewer; actions = [{label, run}] keep it open until one is chosen. */
export function toast(text, { actions = [], ms = 4000, kind = '' } = {}) {
  const box = document.getElementById('toasts');
  const el = h(`div.toast${kind ? `.${kind}` : ''}`, h('span', text));
  const close = () => el.remove();
  for (const a of actions) el.append(h('button.btn', { on: { click: () => { close(); a.run(); } } }, a.label));
  if (!actions.length) setTimeout(close, ms);
  else el.append(h('button.btn.ghost', { on: { click: close }, title: 'Kapat' }, 'Kapat'));
  box.append(el);
  return close;
}

export const isTyping = (e) => {
  const t = e.target;
  return t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
};

/** Number field that commits on change/enter; returns the <input>. */
export function numberInput(value, onCommit, { step = 0.01, min, max, placeholder, width } = {}) {
  const el = h('input.num', { type: 'number', step, min, max, placeholder, value: value ?? '', style: width ? { width } : undefined });
  el.addEventListener('change', () => onCommit(el.value === '' ? undefined : Number(el.value)));
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter') el.blur(); e.stopPropagation(); });
  return el;
}
