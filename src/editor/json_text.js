// JSON.stringify(value, null, 2) that keeps the original spelling of unchanged numbers ("1.0", "0.0", "1e-3").
// Why: build_essay.py hashes episode.json "voice" settings into the ElevenLabs cache key, so a browser round trip
// that turns 1.0 into 1 would make every narration chunk a cache miss.
// Numbers are matched by path (array items with a string "id" by that id, others by index) and reused only when
// they still have the same value.

/** Map path -> raw number text for every number in a JSON document. */
function numberLexemes(text) {
  let i = 0;
  const ws = () => { while (/\s/.test(text[i] ?? '')) i++; };
  const str = () => {
    const start = i++;
    while (text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    i++;
    return JSON.parse(text.slice(start, i));
  };
  /** Parse one value at `path`, recording its numbers in `sink`; returns the value (objects only as far as needed). */
  const value = (path, sink) => {
    ws();
    const c = text[i];
    if (c === '{') {
      const obj = {};
      i++; ws();
      if (text[i] === '}') { i++; return obj; }
      for (;;) {
        ws();
        const k = str();
        ws(); i++; // ':'
        obj[k] = value(`${path}\u0000${k}`, sink);
        ws();
        if (text[i++] === '}') return obj;
      }
    }
    if (c === '[') {
      i++; ws();
      if (text[i] === ']') { i++; return []; }
      for (let k = 0; ; k++) {
        // an item's numbers are keyed by its "id" when it has one, so inserting a shot does not shift the rest
        const local = new Map();
        const item = value('', local);
        const key = item && typeof item === 'object' && typeof item.id === 'string' ? `#${item.id}` : String(k);
        for (const [p, raw] of local) sink.set(`${path}\u0000${key}${p}`, raw);
        ws();
        if (text[i++] === ']') return [];
      }
    }
    if (c === '"') return str();
    const m = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|^true|^false|^null/.exec(text.slice(i, i + 64));
    if (!m) throw new Error(`JSON parse error at ${i}`);
    i += m[0].length;
    if (m[0] === 'true' || m[0] === 'false' || m[0] === 'null') return JSON.parse(m[0]);
    sink.set(path, m[0]);
    return Number(m[0]);
  };
  const out = new Map();
  value('', out);
  return out;
}

/** Serialise `value` like JSON.stringify(value, null, 2), reusing number spellings from `oldText` where unchanged. */
export function stringifyLike(value, oldText) {
  let lex = new Map();
  if (oldText) { try { lex = numberLexemes(oldText); } catch { /* unreadable old file: plain JSON */ } }
  const ser = (v, path, ind) => {
    if (v === null || typeof v === 'boolean' || typeof v === 'string') return JSON.stringify(v);
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) return 'null';
      const raw = lex.get(path);
      return raw !== undefined && Number(raw) === v ? raw : JSON.stringify(v);
    }
    if (typeof v.toJSON === 'function') return ser(v.toJSON(), path, ind);
    const inner = `${ind}  `;
    if (Array.isArray(v)) {
      if (!v.length) return '[]';
      const items = v.map((x, k) => {
        const key = x && typeof x === 'object' && typeof x.id === 'string' ? `#${x.id}` : String(k);
        return x === undefined || typeof x === 'function' ? 'null' : ser(x, `${path}\u0000${key}`, inner);
      });
      return `[\n${inner}${items.join(`,\n${inner}`)}\n${ind}]`;
    }
    const entries = Object.entries(v).filter(([, x]) => x !== undefined && typeof x !== 'function');
    if (!entries.length) return '{}';
    return `{\n${entries.map(([k, x]) => `${inner}${JSON.stringify(k)}: ${ser(x, `${path}\u0000${k}`, inner)}`).join(`,\n`)}\n${ind}}`;
  };
  return ser(value, '', '');
}
