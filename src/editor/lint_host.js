// Runs the optional lint rules in src/editor/lint.js (`lintEpisode({ ep, tl, comp, analysis })`) after every
// episode / timeline / analysis / code change. Missing lint.js -> []; a compose or lint exception -> one 'error' item.
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createComposition } from '../render/compose.js';

const LINT = join(import.meta.dir, 'lint.js');
const failure = (kind, e) => [{ id: `${kind}-error`, kind, severity: 'error', t0: null, t1: null, shot: null, msg: String(e?.message ?? e) }];

/** Lint items for the current files. */
export async function runLint({ ep, tl, analysis }) {
  if (!ep) return failure('episode', 'cannot read episode.json');
  if (!tl) return failure('timeline', 'timeline.json is missing or unreadable (a build is needed)');
  let comp;
  try { comp = createComposition(ep, tl, { warn: () => {} }); } catch (e) { return failure('compose', e); }
  if (!existsSync(LINT)) return [];
  try {
    // cache-busting query: edits to lint.js take effect without restarting the server
    const { lintEpisode } = await import(`${pathToFileURL(LINT).href}?v=${statSync(LINT).mtimeMs}`);
    const items = await lintEpisode({ ep, tl, comp, analysis });
    return Array.isArray(items) ? items : failure('lint', 'lintEpisode did not return an array');
  } catch (e) {
    return failure('lint', e);
  }
}
