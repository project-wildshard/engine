// E7.3d: a build's server book and parts, as an origin holds them, from built products, with the cook's own writer. `src/scripts/server-origin.mjs` runs it.
// GC15: and the grid pack the bake left in `--grid=<root>` (default this checkout), so a rig's road has its strips as staging's does.
// RETIRE-PACKS-BUCKET RP5 (J555): rooms read only the cooked store, so each shard's pack is also laid out as the cook publishes it, under
// the rig's cook (`src/scripts/rig-cook.mjs`): its pack and parts in `shards/<slug>/common/`, named by their bytes, and its index at
// `shards/<slug>/<shardVersion>/cooks/<cookVersion>/<cookHash>/index.json`. The road's book stays at `assets/spawn/server-<build>.json`.
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';
import { cookGridPack } from '../../../src/cook/game/gridCollision';
import { cookShardServerPack } from '../../../src/cook/game/shardCook';
import { createPartEncoder, type PartEncoder } from '../../../src/cook/game/spawnParts';
import { serverPackBookPath, type ServerPack } from '../../../src/shared/game/shardfile/serverPack';
import { cookedContentKey, cookedIndexKey } from '../../../src/shared/game/shardfile/cookedPackPaths';
import { rigRef } from '../../../src/scripts/rig-cook.mjs';
import { loadHeadlessFolder } from '../../../src/server/host/headlessFolder';

/** `--fast-encode`: Brotli quality 1 in this process, no shared cache. For a proof of what reads the packs, not of their
 *  wire size: the cook's q11 costs about 1 MB/s cold, and a CI test job holds no encode cache (C2: 33 MB, 83 s cold). */
function fastEncoder(): PartEncoder {
  let parts = 0, rawBytes = 0, wireBytes = 0;
  return { lanes: 1,
    encode: body => {
      const wire = brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 1, [constants.BROTLI_PARAM_SIZE_HINT]: body.length } });
      parts++; rawBytes += body.length; wireBytes += wire.length;
      return Promise.resolve(wire);
    },
    stats: () => ({ parts, rawBytes, wireBytes, encoded: parts }),
    close: () => Promise.resolve() };
}
const args = process.argv.slice(2), gridRoot = args.find(arg => arg.startsWith('--grid='))?.slice(7) ?? process.cwd();
const fast = args.includes('--fast-encode'), encoder = fast ? fastEncoder() : createPartEncoder(), packs: Record<string, ServerPack> = {};
const sha256 = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');
/** RP5: one shard's pack in the cooked layout, under the rig's cook. Returns its index key. */
function publishRigCook(slug: string, pack: ServerPack, header: Uint8Array): string {
  const ref = rigRef(slug), objects: Record<string, string> = {};
  const store = (path: string, at: string, suffix: string): void => {
    const key = cookedContentKey(ref.slug, sha256(readFileSync(at)), suffix);
    mkdirSync(dirname(join(out, key)), { recursive: true }); copyFileSync(at, join(out, key));
    objects[path] = key;
  };
  for (const part of [pack, ...pack.more ?? []]) store(part.url.slice(1), join(out, part.url), '.pack.br');
  const text = JSON.stringify(pack), index = `assets/spawn/server-${ref.slug}-${sha256(text).slice(0, 16)}.json`;
  mkdirSync(dirname(join(out, index)), { recursive: true }); writeFileSync(join(out, index), text);
  store(index, join(out, index), '.json');
  const key = cookedIndexKey(ref);
  mkdirSync(dirname(join(out, key)), { recursive: true });
  writeFileSync(join(out, key), JSON.stringify({ version: 2, build, ...ref, hash: sha256(header), objects, serverPack: { index: `/${index}` } }));
  return key;
}
const [out = 'tmp/origin', build = 'dev', ...shards] = args.filter(arg => !arg.startsWith('--grid=') && arg !== '--fast-encode');
const cooked: Record<string, string> = {};
for (const row of shards) {
  const [slug = '', folder = ''] = row.split('='), product = await loadHeadlessFolder(folder), header = readFileSync(join(folder, 'shard.json'));
  const index: unknown = JSON.parse(header.toString('utf8'));
  const pack = await cookShardServerPack({ slug, index, source: product.shardfile, sections: new Map(), cook: undefined, header, read: (path: string) => new Uint8Array(readFileSync(join(folder, path))) } as never, out, encoder);
  packs[slug] = pack;
  cooked[slug] = publishRigCook(slug, pack, header);
}
const grid = await cookGridPack(gridRoot, out, encoder);
await encoder.close(); // its workers would hold this process open
const book = join(out, serverPackBookPath(build));
mkdirSync(dirname(book), { recursive: true });
writeFileSync(book, JSON.stringify({ book: 'server', build, shards: packs, ...(grid === undefined ? {} : { grid }) }));
console.log(JSON.stringify({ book, shards: Object.keys(packs), grid: grid !== undefined, cooked }));
