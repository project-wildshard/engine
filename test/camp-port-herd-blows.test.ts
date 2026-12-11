// oxlint-disable-next-line import/no-nodejs-modules -- The proof tape is the shard's own.
import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import type { HeadlessCommand } from '../src/shared/host/tickProtocol';
import { rowsProduct, traceWorld, zoneProduct, zoneRoom } from './fixtures/campPort';
import { loadScaledMs } from './fixtures/loadBudget';

// HOST-AUDIT HA15 (Z for the island zone): its herd rows moved onto camps, one camp per herd with a point per body, play
// as its rows played. The island stands no population host of its own any more (its population is declared spawn rows
// since ONE-FORMAT OF23), so declaring camps switches nothing else off; the rows the camps can't say (a perch home, a
// held field) stay rows. From Driftwood r20 the shipped product is the camped side and the old rows are read back from
// its camps (`rowsProduct`: r16's rows, but one respawn fade a camp cannot say).

const ZONE = 'driftwood-isle', SHARD_PROOF = '../../../shard-driftwood/src/proof.json';

async function rooms(): Promise<{ old: NativeHeadlessResident; camped: NativeHeadlessResident; camps: number }> {
  const camped = await zoneProduct(ZONE);
  return { old: await zoneRoom(await rowsProduct(ZONE)), camped: await zoneRoom(camped), camps: camped.product.shardfile.creatures.camps?.length ?? 0 };
}

test('the island on camps stands the same bodies, walks its tape the same and fights a herd blow for blow', async () => {
  const { old, camped, camps } = await rooms();
  expect(camps).toBeGreaterThan(0);
  const proof = existsSync(SHARD_PROOF) ? (JSON.parse(readFileSync(SHARD_PROOF, 'utf8')) as { tape: HeadlessCommand[][] }).tape : [];
  const a = traceWorld(old, proof, 10), b = traceWorld(camped, proof, 10);
  expect(b.bodies).toEqual(a.bodies);
  // then the lead stands among the first herd and lets it fight
  const fight = (live: NativeHeadlessResident): ReturnType<typeof traceWorld> => {
    const lead = [...live.host.players.values()][0], herd = live.host.entities.get('creature:0'); if (lead === undefined || herd === undefined) throw new Error('No lead or herd');
    lead.resetPose({ x: herd.position.x + 3, y: live.host.groundHeightAt(herd.position.x + 3, herd.position.z) + .2, z: herd.position.z }, 0);
    return traceWorld(live, Array.from({ length: 1500 }, (): HeadlessCommand[] => []), 10);
  };
  const c = fight(old), d = fight(camped);
  expect(c.events.length, 'the herd fought').toBeGreaterThan(0);
  expect(d.events).toEqual(c.events);
  expect(d.bodies).toEqual(c.bodies);
  old.dispose(); camped.dispose();
}, loadScaledMs(240_000));
