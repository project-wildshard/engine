// W17 (WASM-HOST H13): a world quest's clock that an older script contract saved restarts at its declared start instead of
// refusing the save. Pine's dawn director moved from the v0 stage director to a numeric v2 module, so a pre-port in-page save
// holds a stage contract the new lane refuses (ScriptStateMismatchError); the quest owner keeps its fresh lane and every
// other part restores its own bytes.
// oxlint-disable-next-line import/no-nodejs-modules -- A world runs the shipped product bytes and physics module.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { createNativeHeadlessResident } from '../src/server/host/headlessRuntime';
import { builtFolder } from '../src/test/game/builtFolder';

type Saved = Record<string, unknown>;

test('a quest clock saved under another contract restarts, and the other parts keep their bytes', { timeout: 120_000 }, async () => {
  const directory = builtFolder('pine-hollow'), product = await loadHeadlessFolder(directory), descriptor = outputDescriptor(product.shardfile);
  if (descriptor === undefined) throw new Error('Missing output');
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const live = await createNativeHeadlessResident({ product, shard: product.shardfile, assets, rapier: await loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm'))) });
  try {
    const owner = live.host.adapters.get('pine.quest');
    if (owner === undefined) throw new Error('Missing the quest owner');
    const fresh = owner.snapshot() as Saved, clock = fresh['dawn'];
    if (typeof clock !== 'string') throw new Error('Missing the quest clock');
    // an older build's clock: the same continuation under a stage contract this lane no longer declares
    const older = JSON.parse(clock) as { contract: { id: string } };
    older.contract = { ...older.contract, id: `${older.contract.id}.older` };
    expect(() => { owner.restore({ ...fresh, dawn: JSON.stringify(older) }); }).not.toThrow();
    expect(owner.snapshot()).toEqual(fresh);
    // any other refusal still refuses
    expect(() => { owner.restore({ ...fresh, dawn: '{"version":3}' }); }).toThrow();
  } finally { live.dispose(); }
});
