// oxlint-disable-next-line import/no-nodejs-modules -- Read only the admitted native product and shipped physics module.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
import { builtFolder } from '../src/test/game/builtFolder';
import { createNativeProofResident, prepareFolderPlan } from '../src/test/game/headlessNative';
import { simReadRows, simReadsCover } from '../src/server/game/shardfile/simReads';

// H18: a proof resident installs its product's sim reads before its plan, as the tick worker's resident does (`first`), so a
// shard proof with an open arena or slots finds the reads its owners ask for.
test('a native proof resident stands its product\'s sim reads', async () => {
  const directory = builtFolder('nalati-grasslands'), product = await loadHeadlessFolder(directory), shard = product.shardfile;
  const descriptor = outputDescriptor(shard); if (descriptor === undefined) throw new Error('Missing admitted native files');
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  const rows = simReadRows(product.has('sim/reads' as never) ? product.section('sim/reads' as never) : undefined);
  expect(rows.length, 'the fixture declares sim reads').toBeGreaterThan(0);
  const resident = await createNativeProofResident({ product, shard, assets, rapier }, prepareFolderPlan);
  try {
    const row = rows[0]; if (row === undefined) throw new Error('Missing read');
    const target = row.target;
    expect(target.kind === 'species' ? simReadsCover(resident.host, 'species', target.species) : simReadsCover(resident.host, 'slot', target.slot)).toBe(true);
  } finally { resident.dispose(); }
});
