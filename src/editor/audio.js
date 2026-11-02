// build/<id>/editor/preview.m4a: AAC 192k of build/<id>/audio.wav for the browser (seekable, small). Regenerated when
// audio.wav changes (sidecar preview.m4a.json remembers which audio.wav it was made from); the old preview keeps
// being served until the new one is complete.
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { run } from './ffmpeg.js';
import { renameRetry } from './files.js';

/** createPreview({ wav, out, busy: () => bool (a build is writing audio), onReady() }) -> { ensure(), refresh() } */
export function createPreview({ wav, out, busy, onReady }) {
  const side = `${out}.json`;
  const sigOf = (f) => { try { const s = statSync(f); return `${s.mtimeMs}|${s.size}`; } catch { return null; } };
  const madeFrom = () => { try { return JSON.parse(readFileSync(side, 'utf8')).wav; } catch { return null; } };
  let job = null;

  async function transcode() {
    // wait until audio.wav stops changing (a writer may still be busy)
    let sig = sigOf(wav);
    for (;;) {
      await Bun.sleep(300);
      const now = sigOf(wav);
      if (now === sig) break;
      sig = now;
    }
    if (!sig) return;
    mkdirSync(dirname(out), { recursive: true });
    const tmp = `${out}.${process.pid}.tmp`;
    // the "fast" coder is ~2.5x quicker than the default twoloop and transparent enough at 192k for a preview
    const { code, err } = await run(['ffmpeg', '-y', '-v', 'error', '-i', wav, '-c:a', 'aac', '-aac_coder', 'fast',
      '-b:a', '192k', '-movflags', '+faststart', '-f', 'mp4', tmp]);
    if (code) {
      try { unlinkSync(tmp); } catch { /* nothing written */ }
      throw new Error(`preview.m4a: ${err.trim()}`);
    }
    renameRetry(tmp, out);
    writeFileSync(side, JSON.stringify({ wav: sig }));
  }

  /** Start a transcode unless the preview is current; repeats while audio.wav keeps changing underneath. */
  function refresh() {
    if (job || busy()) return job;
    if (!sigOf(wav) || (existsSync(out) && madeFrom() === sigOf(wav))) return null;
    job = (async () => {
      try {
        do await transcode(); while (sigOf(wav) && madeFrom() !== sigOf(wav) && !busy());
        onReady();
      } catch (e) {
        console.error(e.message);
      } finally { job = null; }
    })();
    return job;
  }

  /** Path to serve: the current preview, else the stale one while a new one is made, else wait for the first. */
  async function ensure() {
    const j = refresh();
    if (existsSync(out)) return out;
    if (j) await j;
    return existsSync(out) ? out : null;
  }

  return { ensure, refresh };
}
