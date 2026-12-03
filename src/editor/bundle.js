// GET /app.js: client/main.js bundled for the browser with Bun.build. The render core (render/*.js) imports
// @napi-rs/canvas and node:path; those resolve to small browser shims in client/. Cached until src/ changes.
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** createBundler(clientDir) -> { get(): Promise<string> (JS), invalidate() } */
export function createBundler(clientDir) {
  const shims = { '^@napi-rs/canvas$': 'canvas_shim.js', '^node:path$': 'path_shim.js' };
  const plugin = {
    name: 'kurgu-shims',
    setup(build) {
      for (const [filter, file] of Object.entries(shims)) {
        build.onResolve({ filter: new RegExp(filter) }, () => ({ path: join(clientDir, file) }));
      }
    },
  };
  let cached = null;

  /** JS that puts the build error on screen instead of the editor. */
  const errorScript = (text) => `const msg = ${JSON.stringify(text)};
const pre = document.createElement('pre');
pre.style.cssText = 'position:fixed;inset:0;margin:0;padding:24px;background:#1b0d0d;color:#ffb4a8;font:13px/1.5 monospace;white-space:pre-wrap;overflow:auto;z-index:99999';
pre.textContent = 'Kurgu Masası failed to bundle (app.js):\\n\\n' + msg;
document.body.append(pre);
console.error(msg);
`;

  async function build() {
    const entry = join(clientDir, 'main.js');
    if (!existsSync(entry)) return errorScript(`${entry} is missing`);
    try {
      const r = await Bun.build({
        entrypoints: [entry], target: 'browser', format: 'esm', sourcemap: 'inline',
        define: { 'import.meta.dir': '"/src/render"' }, plugins: [plugin],
      });
      if (!r.success) return errorScript(r.logs.map(String).join('\n'));
      return await r.outputs[0].text();
    } catch (e) {
      const logs = e?.errors ?? e?.logs;
      return errorScript(Array.isArray(logs) ? logs.map(String).join('\n') : String(e?.stack ?? e));
    }
  }

  return {
    get: () => (cached ??= build()),
    invalidate: () => { cached = null; },
  };
}
