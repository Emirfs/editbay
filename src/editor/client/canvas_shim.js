// Browser stand-in for @napi-rs/canvas, so the render modules (src/belgesel) bundle unchanged for the editor.
// createCanvas -> OffscreenCanvas; GlobalFonts.registerFromPath -> FontFace from /fonts/<file>; Path2D -> the global.

export const createCanvas = (w, h) => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

export const Path2D = globalThis.Path2D;

const WEIGHTS = { Thin: 100, ExtraLight: 200, Light: 300, Regular: 400, Medium: 500, SemiBold: 600, Bold: 700, ExtraBold: 800, Black: 900 };
const registered = []; // [{ family, file }] in registration order (module top level, before fontsReady())
let ready = null;

export const GlobalFonts = {
  registerFromPath(path, family) {
    registered.push({ family, file: path.split(/[\\/]/).pop() });
    ready = null;
    return true;
  },
};

/**
 * Load every registered font into document.fonts. A family registered from several files gets each file's weight
 * (from its name); a family from a single file covers every weight, as the native backend does (nothing synthesised).
 * Resolves to the list of files that failed (drawn with a fallback face until a reload).
 */
export function fontsReady() {
  if (ready) return ready;
  const count = new Map();
  for (const r of registered) count.set(r.family, (count.get(r.family) ?? 0) + 1);
  ready = Promise.allSettled(registered.map(({ family, file }) => {
    const style = file.replace(/\.[^.]+$/, '').split('-').pop();
    const weight = count.get(family) > 1 ? String(WEIGHTS[style] ?? 400) : '100 900';
    const face = new FontFace(family, `url(/fonts/${encodeURIComponent(file)})`, { weight });
    document.fonts.add(face);
    return face.load();
  })).then((rs) => registered.filter((_, i) => rs[i].status === 'rejected').map((r) => r.file));
  return ready;
}

export function loadImage() {
  throw new Error('loadImage is not available in the browser editor (use fetch + createImageBitmap)');
}
