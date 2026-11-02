// Bun-only image loading for the render (main.js): decode every photo/drawing file once and hand it to registerMedia.
import { loadImage } from '@napi-rs/canvas';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hasMedia, registerMedia } from './shots.js';

/** items: [{ kind: 'photo' | 'drawing', src, shot, grade? }]; throws with the shot id when a file is missing or unreadable. */
export async function loadMedia(dir, items) {
  for (const { kind, src, shot, grade } of items) {
    if (hasMedia(kind, src, grade)) continue;
    const file = join(dir, src);
    if (!existsSync(file)) throw new Error(`Missing media file for shot ${shot}: ${file}`);
    let img;
    try { img = await loadImage(readFileSync(file)); } catch (e) { throw new Error(`Cannot decode media file for shot ${shot}: ${file} (${e.message})`); }
    registerMedia(kind, src, grade, img);
  }
}
