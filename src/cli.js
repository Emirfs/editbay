// Command line of Kurgu Masası: projects, builds and the comment loop for the AI assistant.
// Usage: bun src/cli.js <command> ... [--root <workspace>]   (package.json scripts: bun run yeni / kur / ai ...)
//   liste                                     projects of the workspace
//   yeni <id> [--baslik "Başlık"] [--klasor ad]  new project: videolar/<klasor>/episode.json + medya/
//   kur <id> [--offline | --cost]             audio + timeline build (araclar/build_essay.py; --cost: credits per voice)
//   sfx <id> "<istem>" <ad.wav> [--sure s] [--onay]   ElevenLabs effect into <media_dir>/sfx/ (credits: only with --onay)
//   analiz <id> [--only cuts,faces,dialogue]  source cuts / faces / dialogue analysis (araclar/analiz.py)
//   yorumlar <id> [--hepsi]                   open comments (all with --hepsi) as JSON
//   kaydet <id> <dosya.json>                  write an edited episode (backup in _gecmis/, same number spelling)
//   yanitla <id> <yorum-id> --metin "..." [--durum yapildi|soru|acik] [--once <yedek>]   AI reply to a comment
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createComposition } from './belgesel/compose.js';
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
const need = (v, usage) => v ?? die(`kullanım: bun src/cli.js ${usage}`);

/** Run a Python tool in the workspace; exits with its code. */
function python(script, epFile, extra) {
  const p = Bun.spawnSync([PYTHON, '-X', 'utf8', join(APP, 'araclar', script), epFile, ...extra], {
    cwd: ROOT, stdio: ['inherit', 'inherit', 'inherit'], env: { ...process.env, KURGU_ROOT: ROOT },
  });
  process.exit(p.exitCode ?? 1);
}

const commands = {
  liste() {
    const eps = listEpisodes();
    if (!eps.length) return console.log(`${ROOT}/videolar/ içinde proje yok. Yeni proje: bun run yeni <id>`);
    for (const e of eps) console.log(`${e.id}\t${e.title}\t${e.dir}`);
  },

  yeni() {
    const id = need(rest[0], 'yeni <id> [--baslik "Başlık"] [--klasor ad]');
    if (!ID_RE.test(id)) die('id yalnızca harf, rakam, nokta, alt çizgi ve tire içerebilir');
    if (listEpisodes().some((e) => e.id === id)) die(`"${id}" adlı proje zaten var`);
    const folder = typeof flags.klasor === 'string' ? flags.klasor : id;
    const dir = join(ROOT, 'videolar', folder);
    if (existsSync(dir)) die(`${dir} zaten var`);
    const title = typeof flags.baslik === 'string' ? flags.baslik : id;
    const ep = {
      id, title, fps: 30, width: 1920, height: 1080, media_dir: 'medya', look: 'modern', transitions: 'cut',
      voice: { engine: 'kokoro', voice: 'af_heart', speed: 1.0 },
      shots: [
        { id: 's01', shot: { type: 'title', lines: [title], case: 'asis' }, min: 3.0, lead: 0.3, hold: 0.5 },
      ],
    };
    mkdirSync(join(dir, 'medya'), { recursive: true });
    writeFileSync(join(dir, 'episode.json'), `${JSON.stringify(ep, null, 2)}\n`);
    console.log(`oluşturuldu: ${dir}\n  medya klasörü: ${join(dir, 'medya')}\n  editör: bun run editor ${id}`);
  },

  kur() {
    const P = projectPaths(need(rest[0], 'kur <id> [--offline | --cost]'));
    python('build_essay.py', P.episode, ['offline', 'cost'].filter((k) => flags[k]).map((k) => `--${k}`));
  },

  sfx() {
    const usage = 'sfx <id> "<istem>" <ad.wav> [--sure s] [--onay]';
    const P = projectPaths(need(rest[0], usage));
    const extra = [need(rest[1], usage), need(rest[2], usage)];
    if (flags.sure !== undefined) extra.push('--sure', String(flags.sure));
    if (flags.onay) extra.push('--onay');
    python('sfx_uret.py', P.episode, extra);
  },

  analiz() {
    const P = projectPaths(need(rest[0], 'analiz <id> [--only cuts,faces,dialogue] [--force]'));
    const extra = [];
    if (typeof flags.only === 'string') extra.push('--only', flags.only);
    if (flags.force) extra.push('--force');
    python('analiz.py', P.episode, extra);
  },

  yorumlar() {
    const P = projectPaths(need(rest[0], 'yorumlar <id> [--hepsi]'));
    const all = createComments(P.comments, () => {}).list().comments;
    console.log(JSON.stringify(flags.hepsi ? all : all.filter((c) => c.status === 'acik'), null, 2));
  },

  kaydet() {
    const usage = 'kaydet <id> <dosya.json>';
    const id = need(rest[0], usage);
    const file = resolve(need(rest[1], usage));
    const P = projectPaths(id);
    let text, ep;
    try { text = readFileSync(file, 'utf8'); ep = JSON.parse(text); } catch (e) { die(`${file} okunamadı: ${e.message}`); }
    if (!ep || !Array.isArray(ep.shots)) die('episode bir nesne olmalı ve "shots" dizisi içermeli');
    if (ep.id !== id) die(`episode "id" (${ep.id}) proje id'si (${id}) ile aynı olmalı`);
    const seen = new Set();
    for (const s of ep.shots) {
      if (typeof s?.id !== 'string' || !s.id) die('her çekimin metin bir "id"si olmalı');
      if (seen.has(s.id)) die(`çekim id'si iki kez geçiyor: ${s.id}`);
      seen.add(s.id);
    }
    const timing = timingChanged(readJson(P.episode), ep);
    const tl = readJson(P.timeline);
    // a timing change needs a new build before the composition can be checked against the timeline
    if (!timing && tl) {
      try { createComposition(ep, tl, { warn: () => {} }); } catch (e) { die(`çekim kurgusu geçersiz: ${e.message}`); }
    }
    const backup = writeEpisode(P, ep);
    console.log(JSON.stringify({ backup, timingChanged: timing,
      next: timing ? `ses/zamanlama değişti: bun run kur ${id} --offline` : null }, null, 2));
  },

  yanitla() {
    const usage = 'yanitla <id> <yorum-id> --metin "..." [--durum yapildi|soru|acik] [--once <yedek>]';
    const P = projectPaths(need(rest[0], usage));
    const cid = need(rest[1], usage);
    if (typeof flags.metin !== 'string') die(`kullanım: bun src/cli.js ${usage}`);
    const status = typeof flags.durum === 'string' ? flags.durum : 'yapildi';
    if (!STATUSES.includes(status)) die(`--durum: ${STATUSES.join(' | ')}`);
    const patch = { status, reply: { author: 'ai', text: flags.metin } };
    if (typeof flags.once === 'string') patch.before = flags.once;
    console.log(JSON.stringify(createComments(P.comments, () => {}).update(cid, patch), null, 2));
  },
};

if (!commands[cmd]) {
  die(`kullanım: bun src/cli.js <${Object.keys(commands).join(' | ')}> ... [--root <çalışma-alanı>]\nçalışma alanı: ${ROOT}`);
}
try {
  commands[cmd]();
} catch (e) {
  die(e.message);
}
