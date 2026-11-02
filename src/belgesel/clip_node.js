// Bun-only clip decoding for the render (main.js): footage streamed from ffmpeg, one sequential decoder per shot.
// The decoded frame lands in clipFrames (clip_frames.js), where essay_shots.js clip() draws it from.
import { createCanvas } from '@napi-rs/canvas';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { clipFrames } from './clip_frames.js';
import { H, W } from './look.js';

const SINEMA_LUT = join(import.meta.dir, '../../assets/luts/sinema.cube');
/** A path as an ffmpeg filter option value (drive colon escaped, quoted for spaces). */
const ffPath = (p) => `'${p.replace(/\\/g, '/').replace(/:/g, '\\:')}'`;

/**
 * "sinema" film-print grade (render/stil_lab/hibrit/sinema.py), one filtergraph inside -vf, 16-bit throughout:
 *   1. sRGB -> linear light x 2^expo, stored halved (headroom for gains up to 1.6 plus glow)
 *   2. halation + bloom at half resolution: highlight mask from luma, clip((Y - 0.55) / 0.6) x picture, blurred at
 *      sigma 9 / 28 px (0.6 / 0.4, tinted 0.55 / 0.16 / 0.05: warm red fringe) and 60 px (x 0.12, neutral bloom),
 *      scaled back up and added in linear light
 *   3. sRGB-encode and the baked LUT (assets/luts/sinema.cube: filmic curve, print black/white points, saturation
 *      compression, split tone, warmth; its generator sinema_lut.py documents the input domain)
 * expo (EV stops, per clip, default 0) replaces the prototype's per-image key normalisation (sinema_expo.js suggests it).
 * Vignette and grain are the frame finish (episode "finish").
 */
function sinemaGraph(expo = 0) {
  const k = (2 ** expo / 2).toFixed(6);
  const x = 'val/maxval';
  const toLin = `'clip(maxval*${k}*if(lte(${x},0.04045),${x}/12.92,pow((${x}+0.055)/1.055,2.4)),0,maxval)'`;
  const mask = `'clip((2*${x}-0.55)/0.6,0,1)*maxval'`;
  const toSrgb = `'maxval*if(lte(${x},0.0031308),${x}*12.92,1.055*pow(${x},1/2.4)-0.055)'`;
  const luma = ['r', 'g', 'b'].map((c) => `${c}r=0.2126:${c}g=0.7152:${c}b=0.0722`).join(':');
  return [
    `format=gbrp16le,lutrgb=r=${toLin}:g=${toLin}:b=${toLin},split[m][h]`,
    `[h]scale=${W / 2}:${H / 2}:flags=bilinear,split[h1][h2]`,
    `[h1]colorchannelmixer=${luma},lutrgb=r=${mask}:g=${mask}:b=${mask}[mk]`,
    '[h2][mk]blend=all_mode=multiply,split=3[a][b][c]',
    '[a]gblur=sigma=4.5[a1]', '[b]gblur=sigma=14[b1]',
    '[c]gblur=sigma=30,colorchannelmixer=rr=0.12:gg=0.12:bb=0.12[c1]',
    '[a1][b1]blend=all_mode=normal:all_opacity=0.6,colorchannelmixer=rr=0.55:gg=0.16:bb=0.05[hal]',
    `[hal][c1]blend=all_mode=addition,scale=${W}:${H}:flags=bilinear[glow]`,
    `[m][glow]blend=all_mode=addition,lutrgb=r=${toSrgb}:g=${toSrgb}:b=${toSrgb},lut3d=file=${ffPath(SINEMA_LUT)}:interp=tetrahedral`,
  ].join(';');
}

/** ffmpeg filters per grade; a function takes the clip's expo (EV stops). */
export const GRADE_FILTERS = {
  // desaturate, lift blacks a touch, slight warm tint: matches the graded stills
  bw: 'hue=s=0,eq=contrast=1.12:brightness=-0.015:gamma=0.97,format=rgb24,colorchannelmixer=rr=1.04:gg=1.0:bb=0.9',
  color: 'eq=saturation=0.92:contrast=1.04,format=rgb24',
  // modern look: clean colour, a touch of contrast, natural saturation
  modern: 'eq=contrast=1.06:saturation=1.04:gamma=0.98,format=rgb24',
  sinema: sinemaGraph,
};

/** The -vf graph piece of a grade. */
export function gradeFilter(grade, expo = 0) {
  const f = GRADE_FILTERS[grade];
  if (!f) throw new Error(`unknown grade "${grade}" (known: ${Object.keys(GRADE_FILTERS).join(', ')})`);
  return typeof f === 'function' ? f(expo) : f;
}

/** Sequential rawvideo reader: frames k0, k0+1, ... of a clip, already scaled (cover), cropped to the current frame
 *  size (look.js W x H at construction) and graded. */
class ClipStream {
  constructor(file, start, rate, fps, grade, k0, expo = 0) {
    this.k = k0; // index of the next frame this stream yields
    this.bytes = W * H * 4; // one frame
    this.chunks = [];
    this.size = 0;
    this.ended = false;
    this.wake = null;
    const vf = [
      `setpts=(PTS-STARTPTS)/${rate}`, `fps=${fps}`,
      `scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos`, `crop=${W}:${H}`,
      gradeFilter(grade, expo), 'format=rgba',
    ].join(',');
    this.proc = spawn('ffmpeg', [
      '-v', 'error', '-ss', (start + (k0 / fps) * rate).toFixed(4), '-i', file,
      '-an', '-vf', vf, '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1',
    ], { stdio: ['ignore', 'pipe', 'inherit'] });
    this.proc.on('error', (e) => {
      throw new Error(`clip decoder could not start ffmpeg for ${file}: ${e.message} (is ffmpeg on PATH?)`);
    });
    this.proc.stdout.on('data', (b) => {
      this.chunks.push(b);
      this.size += b.length;
      if (this.size > this.bytes * 4) this.proc.stdout.pause();
      this.wake?.();
    });
    this.proc.stdout.on('end', () => { this.ended = true; this.wake?.(); });
  }

  /** Next frame as a Buffer, or null at the end of the file. */
  async next() {
    const n = this.bytes;
    while (this.size < n && !this.ended) {
      this.proc.stdout.resume();
      await new Promise((r) => { this.wake = r; });
      this.wake = null;
    }
    if (this.size < n) return null;
    const all = this.chunks.length === 1 ? this.chunks[0] : Buffer.concat(this.chunks);
    const frame = all.subarray(0, n);
    const rest = all.subarray(n);
    this.chunks = rest.length ? [Buffer.from(rest)] : [];
    this.size = rest.length;
    if (this.size <= n * 4) this.proc.stdout.resume();
    this.k++;
    return frame;
  }

  close() { this.proc.stdout.destroy(); this.proc.kill(); }
}

/**
 * Make the frame for local time t of a clip shot current, so clip() can draw synchronously.
 * Frames are read sequentially; a backwards jump or a jump > 2 s restarts the decoder at the new position.
 * Past the end of the file the last frame is held.
 */
export async function prepareClip(mediaDir, props, t, fps, shotId) {
  let c = clipFrames.get(props);
  if (!c) {
    const file = join(mediaDir, props.src);
    if (!existsSync(file)) throw new Error(`Missing clip file for shot ${shotId}: ${file}`);
    const canvas = createCanvas(W, H);
    const g = canvas.getContext('2d');
    c = { file, canvas, g, img: g.createImageData(W, H), stream: null, shown: -1, have: false };
    clipFrames.set(props, c);
  }
  const k = Math.max(0, Math.round(t * fps));
  if (k === c.shown) return;
  // at end of file, moving forward only holds the last frame: no point restarting the decoder past the end
  if (c.stream?.ended && c.stream.size < c.stream.bytes && k > c.stream.k && c.have) { c.shown = k; return; }
  if (c.stream && c.stream.k <= k && k - c.stream.k < 2 * fps) {
    // keep reading forward
  } else {
    c.stream?.close();
    c.stream = new ClipStream(c.file, props.in ?? 0, props.rate ?? 1, fps, props.grade ?? 'bw', k, props.expo ?? 0);
  }
  let frame = null;
  while (c.stream.k <= k) {
    const f = await c.stream.next();
    if (!f) break; // end of file: hold whatever we have
    frame = f;
  }
  if (frame) {
    c.img.data.set(frame);
    c.g.putImageData(c.img, 0, 0);
    c.have = true;
  } else if (!c.have) throw new Error(`clip ${shotId}: no frames decoded from ${c.file} at ${props.in ?? 0}s`);
  c.shown = k;
}

/** Stop the decoder of a clip shot that is no longer on screen. */
export function releaseClip(props) {
  const c = clipFrames.get(props);
  if (c?.stream) { c.stream.close(); c.stream = null; c.shown = -1; }
}
