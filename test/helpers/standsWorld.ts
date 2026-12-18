// oxlint-disable-next-line import/no-nodejs-modules -- The product and Rapier are shipped bytes.
import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { loadRapier, type Rapier } from '../../src/shared/engine/physics/rapier';
import { snapshotSimHostBytes, serializeSimSnapshot } from '../../src/shared/engine/sim/snapshot';
import { leadPlayer } from '@wildshard/engine/sim/leadPlayer';
import type { SimHost } from '@wildshard/engine/sim';
import { outputDescriptor } from '../../src/shared/game/shardfile/outputDescriptor';
import { loadHeadlessFolder } from '../../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../../src/server/host/headlessRuntime';
import { builtFolder } from '../../src/test/game/builtFolder';
import { expectSame } from './sameWorld';
import { NALATI_STANDS, PINE_STANDS, standsMoved } from './standsMoved';

// HOST-AUDIT HA18 (lane enc-home, format 0.120): the pinned Nalati beside itself with its boss and patrol rows moved onto
// its encounters' stands (helpers/standsMoved.ts), in a room, tick for tick: every body, the streams and the player each
// tick, the whole save at the end. Mid-play the sections' world is saved and stood again from the stands (an old save
// under the new shape; `back`: the stands' world saved and stood from the sections), and plays on alike. J295: one stood
// world a play, so each file stays under 6 s. The long plays (the ride, the elite, the walk) run on built zones.
let rapier: Rapier | undefined;
const TICKS = 30, SAVED = 15;
/** The pinned product and its bytes, read once a file: each world stands from the same admitted folder. */
const reads = new Map<string, Promise<{ readonly loaded: Awaited<ReturnType<typeof loadHeadlessFolder>>; readonly assets: ReadonlyMap<string, Uint8Array> }>>();
const STANDS: Readonly<Record<string, Readonly<Record<string, string>>>> = { 'nalati-grasslands': NALATI_STANDS, 'pine-hollow': PINE_STANDS };
async function pinned(slug: string) {
  const directory = builtFolder(slug), loaded = await loadHeadlessFolder(directory), descriptor = outputDescriptor(loaded.shardfile);
  if (descriptor === undefined) throw new Error('Missing output');
  return { loaded, assets: new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))])) };
}
type Move = (product: Awaited<ReturnType<typeof loadHeadlessFolder>>) => Awaited<ReturnType<typeof loadHeadlessFolder>>;
async function world(slug: string, moved: boolean, snapshot?: string, move?: Move): Promise<NativeHeadlessResident> {
  rapier ??= await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  const read = reads.get(slug) ?? pinned(slug); reads.set(slug, read);
  const { loaded, assets } = await read;
  const product = !moved ? loaded : move === undefined ? standsMoved(loaded, STANDS[slug] ?? {}) : move(loaded);
  return createNativeHeadlessResident({ shard: product.shardfile, assets, rapier, product }, snapshot, { room: true });
}
const save = (host: SimHost): string => serializeSimSnapshot(snapshotSimHostBytes(host));
const observe = ({ host }: NativeHeadlessResident) => ({ tick: host.state.tick, bodies: [...host.entities].map(([id, body]) => [id, body.snapshot()]),
  rng: host.rng.snapshot(), feet: leadPlayer(host).position.toArray() });

/** `move`: the shape the second world stands from (HOST-AUDIT HA18, lane nalati-r4: the patrol's page), else the stands'.
 *  The play, two worlds a file (J295, each file under 6 s): `beside`, the stands' world beside the sections' each tick
 *  and the whole save at the end; `forward`, the sections' world saved at SAVED and stood from the stands; `back`, the
 *  stands' world saved and stood from the sections. A stood world plays on beside its source; the ticks compared. */
export async function standsPlay(mode: 'beside' | 'forward' | 'back', slug = 'nalati-grasslands', move?: Move): Promise<number> {
  const first = await world(slug, mode === 'back', undefined, move);
  let second = mode === 'beside' ? await world(slug, true, undefined, move) : undefined, compared = 0;
  try {
    for (let tick = 1; tick <= TICKS; tick++) {
      for (const { host } of [first, ...second === undefined ? [] : [second]]) host.step();
      if (second !== undefined) { expectSame(observe(second), observe(first), `tick ${String(tick)}`); compared++; }
      if (mode !== 'beside' && tick === SAVED) {
        const saved = save(first.host);
        second = await world(slug, mode === 'forward', saved, move);
        expect(save(second.host), mode === 'back' ? 'the stands\' save stands under the sections' : 'the sections\' save stands under the stands').toBe(saved);
      }
    }
    // a stood world was compared whole when it stood, and each tick since
    if (mode === 'beside') expect(save(need(second).host), `save at ${String(TICKS)}`).toBe(save(first.host));
    return compared;
  } finally { second?.dispose(); first.dispose(); }
}
function need<T>(value: T | undefined): T { if (value === undefined) throw new Error('No second world'); return value; }
