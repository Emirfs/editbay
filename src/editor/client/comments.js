// Comments tab: time-stamped notes for the assistant (E/comments.json via /api/comments), filters, replies,
// status, the new-comment dialog and the A/B "Before" view of a comment's `before` episode.
import { createComposition } from '../../render/compose.js';
import { api } from './api.js';
import { select, setRange, store } from './store.js';
import { h, mmssd, toast } from './ui.js';

const STATUS = { open: 'Open', done: 'Done', question: 'Question' };
const AUTHOR = { user: 'You', ai: 'AI', claude: 'AI' };
const badge = (author) => h(`span.badge.${author === 'user' ? 'user' : 'ai'}`, AUTHOR[author] ?? author);

export class Comments {
  constructor(root, { player, overlay, timeline }) {
    this.root = root;
    this.player = player;
    this.overlay = overlay;
    this.timeline = timeline;
    this.filter = localStorage.getItem('editbay.commentFilter') ?? 'open';
    this.selected = null;
    this.ab = null; // { id, comp } while the BEFORE view is on
    this.list = h('div.c-list');
    this.filters = h('div.seg-ctl');
    root.append(h('div.c-bar', this.filters, h('button.btn.primary', { on: { click: () => this.openNew() }, title: 'C' }, '+ Comment')), this.list);
    timeline.onComment = (c) => { this.selected = c.id; this.render(true); };
  }

  async load() {
    try {
      store.comments = (await api.comments()).comments ?? [];
    } catch (e) {
      toast(`Could not read comments: ${e.message}`, { kind: 'bad' });
    }
    store.emit('comments');
    this.render();
  }

  #shotAt(T) {
    const c = store.comp;
    return c ? c.segs[c.segIndexAt(T)].s.id : null;
  }

  render(scroll = false) {
    const counts = { open: 0, done: 0, all: store.comments.length };
    for (const c of store.comments) if (c.status === 'done') counts.done++; else counts.open++;
    this.filters.replaceChildren(...[['open', 'Open'], ['done', 'Done'], ['all', 'All']].map(([k, label]) => h('button', {
      class: this.filter === k ? 'on' : '',
      on: { click: () => { this.filter = k; localStorage.setItem('editbay.commentFilter', k); this.render(); } },
    }, `${label} ${counts[k]}`)));
    const rows = store.comments
      .filter((c) => this.filter === 'all' || (this.filter === 'done' ? c.status === 'done' : c.status !== 'done'))
      .sort((a, b) => a.t0 - b.t0 || String(a.created).localeCompare(String(b.created)));
    if (!rows.length) {
      this.list.replaceChildren(h('p.empty', this.filter === 'open' ? 'No open comments. Press C to comment at the playhead.' : 'No comments.'));
      return;
    }
    this.list.replaceChildren(...rows.map((c) => this.#row(c)));
    if (scroll) this.list.querySelector('.c-row.sel')?.scrollIntoView({ block: 'nearest' });
  }

  #row(c) {
    const range = c.t1 != null ? `${mmssd(c.t0)}–${mmssd(c.t1)}` : mmssd(c.t0);
    const reply = h('input.reply-in', { type: 'text', placeholder: 'Write a reply, Enter' });
    reply.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && reply.value.trim()) this.#patch(c, { reply: { author: 'user', text: reply.value.trim() } });
    });
    reply.addEventListener('click', (e) => e.stopPropagation());
    const btn = (label, fn, cls = '') => h(`button.btn.mini${cls}`, { on: { click: (e) => { e.stopPropagation(); fn(); } } }, label);
    const abOn = this.ab?.id === c.id;
    return h(`div.c-row${this.selected === c.id ? '.sel' : ''}${c.status === 'done' ? '.done' : ''}`, {
      on: { click: () => this.#go(c) },
    },
    h('div.c-head',
      h('span.c-time', range),
      c.shot ? h('span.c-shot', c.shot) : null,
      badge(c.author),
      h(`span.status.${c.status}`, STATUS[c.status] ?? c.status)),
    h('div.c-text', c.text),
    (c.replies ?? []).length ? h('div.c-replies', c.replies.map((r) => h('div.c-reply',
      badge(r.author), h('span', r.text)))) : null,
    h('div.c-actions',
      Object.entries(STATUS).filter(([k]) => k !== c.status).map(([k, label]) => btn(label, () => this.#patch(c, { status: k }))),
      c.before ? btn(abOn ? 'Current' : 'Before', () => this.toggleAB(c), abOn ? '.on' : '') : null,
      btn('Delete', () => this.#remove(c), '.ghost')),
    reply);
  }

  #go(c) {
    this.selected = c.id;
    this.timeline.selComment = c.id;
    this.player.seek(c.t0);
    setRange({ in: c.t0, out: c.t1 ?? null });
    if (c.shot && store.comp) {
      const g = store.comp.segs.find((x) => x.s.id === c.shot && c.t0 >= x.start - 1e-6 && c.t0 < x.end)
        ?? store.comp.segs.find((x) => x.s.id === c.shot);
      if (g) select({ shot: c.shot, part: g.s.parts.indexOf(g.p) });
    }
    this.render();
  }

  async #patch(c, patch) {
    const r = await api.patchComment(c.id, patch);
    if (!r.ok) return toast(`Could not update the comment: ${r.data?.error ?? r.status}`, { kind: 'bad' });
    const i = store.comments.findIndex((x) => x.id === c.id);
    if (i >= 0) store.comments[i] = r.data;
    store.emit('comments');
    this.render();
  }

  async #remove(c) {
    const r = await api.deleteComment(c.id);
    if (!r.ok) return toast(`Could not delete: ${r.data?.error ?? r.status}`, { kind: 'bad' });
    store.comments = store.comments.filter((x) => x.id !== c.id);
    store.emit('comments');
    this.render();
  }

  /** New-comment dialog at the I..O range (or the playhead). */
  openNew() {
    const { in: ri, out: ro } = store.range;
    const T = this.player.time;
    let t0 = T, t1 = null;
    if (ri != null && ro != null && ro > ri) { t0 = ri; t1 = ro; } else if (ri != null && ro == null) t0 = ri;
    const shot = this.#shotAt(t0);
    const ta = h('textarea', { rows: 4, placeholder: 'What should change? (Ctrl+Enter: add)' });
    const close = () => dlg.remove();
    const submit = async () => {
      const text = ta.value.trim();
      if (!text) return ta.focus();
      const r = await api.addComment({ t0: Number(t0.toFixed(3)), t1: t1 == null ? null : Number(t1.toFixed(3)), shot, text, author: 'user' });
      if (!r.ok) return toast(`Could not add the comment: ${r.data?.error ?? r.status}`, { kind: 'bad' });
      close();
      store.comments = [...store.comments.filter((x) => x.id !== r.data.id), r.data];
      this.selected = r.data.id;
      store.emit('comments');
      if (this.filter === 'done') this.filter = 'open';
      this.render(true);
    };
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
      if (e.key === 'Escape') close();
    });
    const dlg = h('div.modal', { on: { click: (e) => { if (e.target === dlg) close(); } } },
      h('div.modal-box',
        h('div.modal-head', h('strong', 'New comment'), h('span.dim', `${t1 != null ? `${mmssd(t0)}–${mmssd(t1)}` : mmssd(t0)}${shot ? ` · ${shot}` : ''}`)),
        ta,
        h('div.row.end', h('button.btn.ghost', { on: { click: close } }, 'Cancel'), h('button.btn.primary', { on: { click: submit } }, 'Add'))));
    document.body.append(dlg);
    ta.focus();
  }

  /** BEFORE view: the comment's `before` episode composed against the current timeline (picture only). */
  async toggleAB(c) {
    if (this.ab?.id === c?.id || !c) {
      this.ab = null;
      this.overlay.abLabel = false;
      this.player.invalidate();
      this.render();
      return;
    }
    try {
      const old = await api.historyFile(c.before);
      const comp = createComposition(old, store.tl, { warn: () => {} });
      this.ab = { id: c.id, comp };
      this.overlay.abLabel = true;
      this.player.seek(c.t0);
    } catch (e) {
      toast(`Cannot show the before view: ${e.message}`, { kind: 'bad' });
    }
    this.player.invalidate();
    this.render();
  }
}
