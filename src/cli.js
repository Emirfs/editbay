// Command line of Kurgu Masası: projects, builds and the comment loop for the AI assistant.
// Usage: bun src/cli.js <command> ... [--root <workspace>]   (package.json scripts: bun run new / build / comments ...)
//   list                                      projects of the workspace
//   new <id> [--title "Title"] [--folder name]  new project: videos/<folder>/episode.json + media/
//   build <id> [--offline | --cost]           audio + timeline build (tools/build_essay.py)
//   analyze <id> [--only cuts,faces,dialogue] source cuts / faces / dialogue analysis (tools/analyze.py)
//   comments <id> [--all]                     open comments (all with --all) as JSON
//   save <id> <file.json>                     write an edited episode (backup in _history/, same number spelling)
//   reply <id> <comment-id> --text "..." [--status done|question|open] [--before <backup>]   AI reply to a comment
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createComposition } from './render/compose.js';
import { createComments, STATUSES } from './editor/comments.js';
import { projectPaths, readJson, timingChanged, writeEpisode } from './editor/project.js';
import { APP, cliArgs, listEpisodes, ROOT } from './lib/workspace.js';

const PYTHON = process.env.KURGU_PYTHON || 'python';
const ID_RE = /^[a-z0-9][a-z0-9._-]*$/i;

const args = cliArgs();
const flags = {}, pos = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (!a.startsWith('--')) { pos.push(a); continue; }
  const next = args[i + 1];
  if (next === undefined || next.startsWith('--')) flags[a.slice(2)] = true;
  else { flags[a.slice(2)] = next; i++; }
}
const [cmd, ...rest] = pos;

const die = (msg) => { console.error(msg); process.exit(1); };
const need = (v, usage) => v ?? die(`usage: bun src/cli.js ${usage}`);

/** Run a Python tool in the workspace; exits with its code. */
function python(script, epFile, extra) {
  const p = Bun.spawnSync([PYTHON, '-X', 'utf8', join(APP, 'tools', script), epFile, ...extra], {
    cwd: ROOT, stdio: ['inherit', 'inherit', 'inherit'], env: { ...process.env, KURGU_ROOT: ROOT },
  });
  process.exit(p.exitCode ?? 1);
}

const commands = {
  list() {
    const eps = listEpisodes();
    if (!eps.length) return console.log(`no projects in ${ROOT}/videos/. New project: bun run new <id>`);
    for (const e of eps) console.log(`${e.id}\t${e.title}\t${e.dir}`);
  },

  new() {
    const id = need(rest[0], 'new <id> [--title "Title"] [--folder name]');
    if (!ID_RE.test(id)) die('the id may only contain letters, digits, dots, underscores and hyphens');
    if (listEpisodes().some((e) => e.id === id)) die(`a project named "${id}" already exists`);
    const folder = typeof flags.folder === 'string' ? flags.folder : id;
    const dir = join(ROOT, 'videos', folder);
    if (existsSync(dir)) die(`${dir} already exists`);
    const title = typeof flags.title === 'string' ? flags.title : id;
    const ep = {
      id, title, fps: 30, width: 1920, height: 1080, media_dir: 'media', look: 'modern', transitions: 'cut',
      voice: { engine: 'kokoro', voice: 'af_heart', speed: 1.0 },
      shots: [
        { id: 's01', shot: { type: 'title', lines: [title], case: 'asis' }, min: 3.0, lead: 0.3, hold: 0.5 },
      ],
    };
    mkdirSync(join(dir, 'media'), { recursive: true });
    writeFileSync(join(dir, 'episode.json'), `${JSON.stringify(ep, null, 2)}\n`);
    console.log(`created: ${dir}\n  media folder: ${join(dir, 'media')}\n  editor: bun run editor ${id}`);
  },

  build() {
    const P = projectPaths(need(rest[0], 'build <id> [--offline | --cost]'));
    python('build_essay.py', P.episode, ['offline', 'cost'].filter((k) => flags[k]).map((k) => `--${k}`));
  },

  analyze() {
    const P = projectPaths(need(rest[0], 'analyze <id> [--only cuts,faces,dialogue] [--force]'));
    const extra = [];
    if (typeof flags.only === 'string') extra.push('--only', flags.only);
    if (flags.force) extra.push('--force');
    python('analyze.py', P.episode, extra);
  },

  comments() {
    const P = projectPaths(need(rest[0], 'comments <id> [--all]'));
    const all = createComments(P.comments, () => {}).list().comments;
    console.log(JSON.stringify(flags.all ? all : all.filter((c) => c.status === 'open'), null, 2));
  },

  save() {
    const usage = 'save <id> <file.json>';
    const id = need(rest[0], usage);
    const file = resolve(need(rest[1], usage));
    const P = projectPaths(id);
    let text, ep;
    try { text = readFileSync(file, 'utf8'); ep = JSON.parse(text); } catch (e) { die(`cannot read ${file}: ${e.message}`); }
    if (!ep || !Array.isArray(ep.shots)) die('the episode must be an object with a "shots" array');
    if (ep.id !== id) die(`episode "id" (${ep.id}) must equal the project id (${id})`);
    const seen = new Set();
    for (const s of ep.shots) {
      if (typeof s?.id !== 'string' || !s.id) die('every shot needs a string "id"');
      if (seen.has(s.id)) die(`shot id used twice: ${s.id}`);
      seen.add(s.id);
    }
    const timing = timingChanged(readJson(P.episode), ep);
    const tl = readJson(P.timeline);
    // a timing change needs a new build before the composition can be checked against the timeline
    if (!timing && tl) {
      try { createComposition(ep, tl, { warn: () => {} }); } catch (e) { die(`invalid shot edit: ${e.message}`); }
    }
    const backup = writeEpisode(P, ep);
    console.log(JSON.stringify({ backup, timingChanged: timing,
      next: timing ? `audio/timing changed: bun run build ${id} --offline` : null }, null, 2));
  },

  reply() {
    const usage = 'reply <id> <comment-id> --text "..." [--status done|question|open] [--before <backup>]';
    const P = projectPaths(need(rest[0], usage));
    const cid = need(rest[1], usage);
    if (typeof flags.text !== 'string') die(`usage: bun src/cli.js ${usage}`);
    const status = typeof flags.status === 'string' ? flags.status : 'done';
    if (!STATUSES.includes(status)) die(`--status: ${STATUSES.join(' | ')}`);
    const patch = { status, reply: { author: 'ai', text: flags.text } };
    if (typeof flags.before === 'string') patch.before = flags.before;
    console.log(JSON.stringify(createComments(P.comments, () => {}).update(cid, patch), null, 2));
  },
};

if (!Object.hasOwn(commands, cmd ?? '')) {
  die(`usage: bun src/cli.js <${Object.keys(commands).join(' | ')}> ... [--root <workspace>]\nworkspace: ${ROOT}`);
}
try {
  commands[cmd]();
} catch (e) {
  die(e.message);
}
