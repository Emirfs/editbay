// Offline audio/timeline build: `python -X utf8 <app>/tools/build_essay.py <episode.json> --offline` (cwd = workspace,
// EDITBAY_ROOT = workspace). The interpreter is EDITBAY_PYTHON (e.g. a venv's python), else `python`.
// --offline never spends ElevenLabs credits; if the script does not know the flag the build fails instead of running.
// Coalesced: one build runs, at most one more is queued.
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { APP } from '../lib/workspace.js';
import { children } from './ffmpeg.js';

const SCRIPT = join(APP, 'tools', 'build_essay.py');
const PYTHON = process.env.EDITBAY_PYTHON || 'python';
const LOG_MAX = 4096;

/** createBuilder({ root, episode (path), onState(state), onDone(ok) }) -> { state(), start() } */
export function createBuilder({ root, episode, onState, onDone }) {
  const st = { state: 'idle', log: '', started: null, finished: null, exit: null, queued: false };
  const snapshot = () => ({ ...st });
  let all = ''; // whole output of the current build (small), so the error line survives the 4 KB tail
  let logTimer = null;
  const append = (text) => {
    all += text;
    st.log = all.slice(-LOG_MAX);
    logTimer ??= setTimeout(() => { logTimer = null; onState(snapshot()); }, 500);
  };
  /** On failure: the Python exception line on top when the tail cut it off (e.g. a long --offline miss list). */
  const failureLog = () => {
    const err = [...all.matchAll(/^\w*(?:Error|Exception): .*$/gm)].pop();
    return err && err.index < all.length - LOG_MAX ? `${err[0].slice(0, 400)}\n…\n${all.slice(-LOG_MAX)}` : st.log;
  };

  async function run() {
    all = '';
    Object.assign(st, { state: 'running', log: '', started: Date.now(), finished: null, exit: null });
    onState(snapshot());
    let ok = false;
    try {
      const script = readFileSync(SCRIPT, 'utf8');
      if (!/["']--offline["']/.test(script)) { // the flag as a string literal in code, not just in the docstring
        throw new Error(`${SCRIPT} does not know the "--offline" flag; the build was not run so that no ElevenLabs credits are spent.`);
      }
      const ep = relative(root, episode).replaceAll('\\', '/');
      const cmd = [PYTHON, '-X', 'utf8', SCRIPT, ep, '--offline'];
      append(`$ ${cmd.join(' ')}\n`);
      const p = Bun.spawn(cmd, { cwd: root, stdout: 'pipe', stderr: 'pipe', env: { ...process.env, EDITBAY_ROOT: root, PYTHONUNBUFFERED: '1' } });
      children.add(p); // killed with the server
      p.exited.finally(() => children.delete(p));
      const pipe = async (s) => { for await (const chunk of s.pipeThrough(new TextDecoderStream())) append(chunk); };
      await Promise.all([pipe(p.stdout), pipe(p.stderr)]);
      st.exit = await p.exited;
      ok = st.exit === 0;
      if (!ok) append(`\nbuild failed (exit code ${st.exit})\n`);
    } catch (e) {
      append(`${e.message}\n`);
    }
    clearTimeout(logTimer);
    logTimer = null;
    Object.assign(st, { state: ok ? 'idle' : 'failed', finished: Date.now(), log: ok ? st.log : failureLog() });
    const again = st.queued;
    st.queued = false;
    onState(snapshot());
    onDone(ok);
    if (again) run();
  }

  return {
    state: snapshot,
    /** Start a build, or queue one behind the running build. */
    start() {
      if (st.state === 'running') { st.queued = true; onState(snapshot()); } else run();
      return snapshot();
    },
    running: () => st.state === 'running',
  };
}
