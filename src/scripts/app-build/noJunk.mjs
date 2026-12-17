/** QA 11-26 row 14 (Jake, 11-26: "Let's remove the junk lol."): a page build ships no video. The two trailers
 * (`public/trailer-15.mp4`, `trailer-30.mp4`, 10 MB) were named by no page. The build refuses one. */
import { existsSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const VIDEO = /\.mp4$/iu;

/** Every `.mp4` under `outDir`, as `/`-separated paths, sorted. @param {string} outDir @returns {string[]} */
export function junkIn(outDir) {
  if (!existsSync(outDir)) return [];
  const found = [];
  for (const entry of readdirSync(outDir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile() && VIDEO.test(entry.name)) found.push(relative(outDir, join(entry.parentPath, entry.name)).split(sep).join('/'));
  }
  return found.sort();
}

/** Throws when a page build holds a video. @param {string} outDir */
export function checkNoJunk(outDir) {
  const found = junkIn(outDir);
  if (found.length > 0) throw new Error(`The page build holds junk (QA 11-26 row 14): ${found.join(', ')}. No page reads a video; keep videos out of public/.`);
}
