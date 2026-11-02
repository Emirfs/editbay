// Tiny SVG path parser for toon rigs: M L H V C S Q T Z (absolute + relative) flattened to polylines, so outlines can
// be jittered (line boil) and drawn as variable-width brush strokes. Also circle / ellipse helpers for rig parts.
// A polyline is { pts: [x0, y0, x1, y1, ...], closed }. Curves are split by their control-polygon length (STEP units,
// at least 2 pieces); straight edges are split too (LINE_STEP), so a boiling outline bends along long straight sides.

const STEP = 2.5;
const LINE_STEP = 10;
const MAX_PIECES = 96;

const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, Z: 0 };

function tokenize(d) {
  const out = [];
  const re = /([MmLlHhVvCcSsQqTtZzAa])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;
  let m;
  while ((m = re.exec(d))) out.push(m[1] ?? Number(m[2]));
  return out;
}

/** Flatten an SVG path `d` string into polylines (local coordinates). Throws on unknown commands (arcs: use ellipse). */
export function parsePath(d) {
  const tok = tokenize(d);
  const polys = [];
  let cur = null, x = 0, y = 0, sx = 0, sy = 0, cmd = null, lcx = 0, lcy = 0, lastCmd = '';
  let i = 0;
  const num = () => {
    const v = tok[i++];
    if (typeof v !== 'number') throw new Error(`svg path: number expected near token ${i} in "${d.slice(0, 60)}"`);
    return v;
  };
  const start = (nx, ny) => {
    if (cur && cur.pts.length > 2) polys.push(cur);
    cur = { pts: [nx, ny], closed: false };
    x = sx = nx; y = sy = ny;
  };
  const lineTo = (nx, ny) => {
    if (!cur) start(x, y);
    const len = Math.hypot(nx - x, ny - y), n = Math.max(1, Math.ceil(len / LINE_STEP));
    for (let k = 1; k <= n; k++) cur.pts.push(x + ((nx - x) * k) / n, y + ((ny - y) * k) / n);
    x = nx; y = ny;
  };
  const cubic = (x1, y1, x2, y2, nx, ny) => {
    if (!cur) start(x, y);
    const len = Math.hypot(x1 - x, y1 - y) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(nx - x2, ny - y2);
    const n = Math.min(MAX_PIECES, Math.max(2, Math.ceil(len / STEP)));
    for (let k = 1; k <= n; k++) {
      const t = k / n, u = 1 - t;
      cur.pts.push(u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * nx,
        u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * ny);
    }
    lcx = x2; lcy = y2; x = nx; y = ny;
  };
  const quad = (x1, y1, nx, ny) => {
    if (!cur) start(x, y);
    const len = Math.hypot(x1 - x, y1 - y) + Math.hypot(nx - x1, ny - y1);
    const n = Math.min(MAX_PIECES, Math.max(2, Math.ceil(len / STEP)));
    for (let k = 1; k <= n; k++) {
      const t = k / n, u = 1 - t;
      cur.pts.push(u * u * x + 2 * u * t * x1 + t * t * nx, u * u * y + 2 * u * t * y1 + t * t * ny);
    }
    lcx = x1; lcy = y1; x = nx; y = ny;
  };
  while (i < tok.length) {
    const t = tok[i];
    if (typeof t === 'string') { cmd = t; i++; } else if (cmd === null) throw new Error(`svg path must start with a command: "${d.slice(0, 60)}"`);
    const C = cmd.toUpperCase(), rel = cmd !== C;
    if (C === 'A') throw new Error('svg path: arcs (A) are not supported; use "ellipse" / "circle" parts or curves');
    if (!(C in ARGS)) throw new Error(`svg path: unknown command ${cmd}`);
    const ox = rel ? x : 0, oy = rel ? y : 0;
    switch (C) {
      case 'M': { start(ox + num(), oy + num()); cmd = rel ? 'l' : 'L'; break; } // further pairs are lineTo
      case 'L': lineTo(ox + num(), oy + num()); break;
      case 'H': lineTo(ox + num(), y); break;
      case 'V': { const ny = (rel ? y : 0) + num(); lineTo(x, ny); break; }
      case 'C': cubic(ox + num(), oy + num(), ox + num(), oy + num(), ox + num(), oy + num()); break;
      case 'S': {
        const [rx, ry] = 'CS'.includes(lastCmd) ? [2 * x - lcx, 2 * y - lcy] : [x, y];
        cubic(rx, ry, ox + num(), oy + num(), ox + num(), oy + num());
        break;
      }
      case 'Q': quad(ox + num(), oy + num(), ox + num(), oy + num()); break;
      case 'T': {
        const [rx, ry] = 'QT'.includes(lastCmd) ? [2 * x - lcx, 2 * y - lcy] : [x, y];
        quad(rx, ry, ox + num(), oy + num());
        break;
      }
      case 'Z': {
        if (cur) {
          if (Math.hypot(x - sx, y - sy) > 0.01) lineTo(sx, sy);
          cur.pts.length -= 2; // the closing point repeats the first
          cur.closed = true;
          polys.push(cur);
          cur = null;
        }
        x = sx; y = sy;
        break;
      }
    }
    lastCmd = C;
    if (C === 'Z' && typeof tok[i] === 'number') throw new Error(`svg path: numbers after Z in "${d.slice(0, 60)}"`);
  }
  if (cur && cur.pts.length > 2) polys.push(cur);
  return polys;
}

/** Closed ellipse polyline centred at (cx, cy), radii rx, ry, rotated by rot degrees. */
export function ellipsePoly(cx, cy, rx, ry, rot = 0) {
  const n = Math.min(MAX_PIECES, Math.max(16, Math.ceil((Math.PI * (rx + ry)) / STEP)));
  const c = Math.cos((rot * Math.PI) / 180), s = Math.sin((rot * Math.PI) / 180), pts = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2, ex = Math.cos(a) * rx, ey = Math.sin(a) * ry;
    pts.push(cx + ex * c - ey * s, cy + ex * s + ey * c);
  }
  return { pts, closed: true };
}
