// Where the code lives (APP: this repository, with assets/ and araclar/) and where the projects live (ROOT: the
// workspace with videolar/<folder>/episode.json, build/<id>/, cache/, muzik/, out/).
// ROOT = `--root <dir>` on the command line, else the KURGU_ROOT environment variable, else this repository.
// `--root` is copied into KURGU_ROOT so child processes (the Python build) see the same workspace.
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const APP = resolve(import.meta.dir, '../..');

const at = process.argv.indexOf('--root');
if (at >= 0 && !process.argv[at + 1]) throw new Error('--root needs a folder');
export const ROOT = resolve(at >= 0 ? process.argv[at + 1] : process.env.KURGU_ROOT || APP);
process.env.KURGU_ROOT = ROOT;

/** process.argv after the script, without `--root <dir>`. */
export function cliArgs() {
  const a = process.argv.slice(2);
  const i = a.indexOf('--root');
  if (i >= 0) a.splice(i, 2);
  return a;
}

const EPISODES = () => join(ROOT, 'videolar');

/** [{ id, title, dir }] of every videolar/<folder>/episode.json (folders in name order); unreadable files are skipped. */
export function listEpisodes() {
  const root = EPISODES();
  if (!existsSync(root)) return [];
  const out = [];
  for (const name of readdirSync(root).sort()) {
    const f = join(root, name, 'episode.json');
    if (!existsSync(f)) continue;
    try {
      const ep = JSON.parse(readFileSync(f, 'utf8'));
      out.push({ id: ep.id, title: ep.title ?? '', dir: join(root, name) });
    } catch { /* invalid JSON: findEpisodeDir reports it when asked for */ }
  }
  return out;
}

/** videolar/<folder> whose episode.json has this "id". */
export function findEpisodeDir(id) {
  const root = EPISODES();
  mkdirSync(root, { recursive: true });
  for (const name of readdirSync(root)) {
    const f = join(root, name, 'episode.json');
    if (!existsSync(f)) continue;
    let epId;
    try { epId = JSON.parse(readFileSync(f, 'utf8')).id; } catch (e) { throw new Error(`invalid JSON in ${f}: ${e.message}`); }
    if (epId === id) return join(root, name);
  }
  throw new Error(`no ${root}/*/episode.json with id "${id}"`);
}
