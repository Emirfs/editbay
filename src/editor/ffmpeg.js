// ffprobe / ffmpeg child processes for the editor server (media metadata, thumbnails, proxies, preview audio).

/** Live children (ffmpeg / ffprobe here, the build in build.js), killed when the server exits so no orphan keeps
 *  writing into build/<id>. */
export const children = new Set();
const killAll = () => { for (const p of children) { try { p.kill(); } catch { /* already gone */ } } };
process.on('exit', killAll);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { killAll(); process.exit(0); });

/** Run a command; resolves { code, out, err } (err = last ~4 KB of stderr). `onOut(line)` sees stdout lines live. */
export async function run(cmd, { cwd, onOut, env } = {}) {
  const p = Bun.spawn(cmd, { cwd, env, stdout: 'pipe', stderr: 'pipe' });
  children.add(p);
  p.exited.finally(() => children.delete(p));
  const readErr = (async () => {
    let tail = '';
    for await (const chunk of p.stderr.pipeThrough(new TextDecoderStream())) tail = (tail + chunk).slice(-4096);
    return tail;
  })();
  let out = '';
  let pending = '';
  for await (const chunk of p.stdout.pipeThrough(new TextDecoderStream())) {
    if (!onOut) { out += chunk; continue; }
    pending += chunk;
    const lines = pending.split(/\r?\n/);
    pending = lines.pop();
    lines.forEach(onOut);
  }
  if (onOut && pending) onOut(pending);
  const [err, code] = await Promise.all([readErr, p.exited]);
  return { code, out, err };
}

/** { duration, width, height, vdur, fps } of a video or image (duration null for stills; vdur = video stream duration;
 *  fps = r_frame_rate as a number, null for stills). */
export async function probe(file) {
  const { code, out, err } = await run(['ffprobe', '-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
  if (code) throw new Error(`ffprobe ${file}: ${err.trim()}`);
  const j = JSON.parse(out);
  const v = (j.streams ?? []).find((s) => s.codec_type === 'video');
  let width = v?.width ?? null, height = v?.height ?? null;
  const rotation = Number(v?.side_data_list?.find((d) => d.rotation != null)?.rotation ?? v?.tags?.rotate ?? 0);
  if (Math.abs(rotation) % 180 === 90) [width, height] = [height, width];
  const num = (x) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : null);
  const duration = num(j.format?.duration) ?? num(v?.duration);
  const [fn, fd] = String(v?.r_frame_rate ?? '').split('/').map(Number);
  const fps = v && duration && fn > 0 ? fn / (fd > 0 ? fd : 1) : null;
  return { duration, width, height, vdur: num(v?.duration) ?? duration, fps };
}

/** Limit concurrent async jobs: `const lim = limiter(3); await lim(() => work())`. */
export function limiter(n) {
  let active = 0;
  const waiting = [];
  const next = () => {
    if (active >= n || !waiting.length) return;
    active++;
    const { fn, resolve, reject } = waiting.shift();
    fn().then(resolve, reject).finally(() => { active--; next(); });
  };
  return (fn) => new Promise((resolve, reject) => { waiting.push({ fn, resolve, reject }); next(); });
}
