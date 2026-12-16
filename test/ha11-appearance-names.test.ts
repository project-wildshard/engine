import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

// HOST-AUDIT HA11 (lane ha11-pine): the cover appearance book is read by the name its row gives
// (src/client/game/looks/appearance-folder.test.ts), so no engine source spells the old file or the new folder.
const ROOT = new URL('../', import.meta.url).pathname;

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sources(path));
    else if (/\.(?:ts|mts|mjs)$/u.test(entry.name) && !/\.test\./u.test(entry.name)) out.push(path);
  }
  return out;
}

test('no engine source names the appearance book by either file name', () => {
  const named = /look\/(?:cover-appearance\.json|appearances\/)/u;
  expect(sources('src').filter(file => named.test(readFileSync(join(ROOT, file), 'utf8')))).toEqual([]);
});
