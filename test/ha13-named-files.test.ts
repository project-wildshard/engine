import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

// HOST-AUDIT HA13 (lane ha13-2): Driftwood's baked plans, building life and streamed cover move to the format's folders
// (`world/baked-plans/<id>`, `world/building-lives/<id>`, `world/compositions/<id>`, format 0.118). The engine needs no new
// reader: each reader takes the bytes of the file its row names, so the drawn input is the same document from either
// name. This holds that: the readers read the row's field, and no engine source names a file of either family.
const ROOT = new URL('../', import.meta.url).pathname;
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sources(path));
    else if (/\.(?:ts|mts|mjs)$/u.test(entry.name) && !/\.test\./u.test(entry.name)) out.push(path);
  }
  return out;
}

test('each reader reads the file its row names', () => {
  const baked = read('src/client/game/shardfile/bakedTiles.ts');
  expect(baked).toMatch(/if \('file' in source\) return product\.file\(source\.file\);/u);
  expect(baked).toMatch(/const bytes = await bytesOf\(product, row\.source\)/u);
  expect(baked).toMatch(/planOf\(product, instances\.plan\[TIER\]/u);
  const assembly = read('src/client/game/shardfile/worldAssembly.ts');
  expect(assembly).toMatch(/const bytes = await product\.file\(stage\.file\);[^\n]*\n[^\n]*v\.parse\(CoverCompositionSchema/u);
  expect(assembly).toMatch(/const bytes = await lifePorts\.product\.file\(lifeRow\.file\);/u);
  expect(assembly).toMatch(/v\.parse\(BuildingLifeDocumentSchema, JSON\.parse\(new TextDecoder\('utf-8', \{ fatal: true \}\)\.decode\(bytes\)\)\)/u);
});

test('no engine source names an old fixed name or a new folder', () => {
  const named = /world\/(?:island\/plan-|building-life\.json|cover-composition\.json|baked-plans\/|building-lives\/|compositions\/)/u;
  const hits = sources('src').filter(file => named.test(read(file)));
  expect(hits).toEqual([]);
});
