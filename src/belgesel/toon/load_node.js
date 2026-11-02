// Bun-only loading of toon assets for the render (main.js) and the lab: rig JSON files and background images from
// the episode's media_dir (which may sit outside the episode folder, e.g. "../series/medya").
import { loadImage } from '@napi-rs/canvas';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hasToonAsset, registerToonAsset, toonAssets } from './toon.js';

/** items: [{ shot, props }] (toon shot specs); loads every rig / image once; throws with the shot id on a bad file. */
export async function loadToonAssets(dir, items) {
  for (const { shot, props } of items) {
    for (const { src, kind } of toonAssets(props)) {
      if (hasToonAsset(src)) continue;
      const file = join(dir, src);
      if (!existsSync(file)) throw new Error(`Missing toon ${kind} for shot ${shot}: ${file}`);
      if (kind === 'rig') {
        let json;
        try { json = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new Error(`Bad rig JSON for shot ${shot}: ${file} (${e.message})`); }
        registerToonAsset(src, json);
      } else {
        let img;
        try { img = await loadImage(readFileSync(file)); } catch (e) { throw new Error(`Cannot decode toon image for shot ${shot}: ${file} (${e.message})`); }
        registerToonAsset(src, img);
      }
    }
  }
}
