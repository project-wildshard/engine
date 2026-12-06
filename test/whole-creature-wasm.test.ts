import { readFileSync } from 'node:fs';
import { parse } from 'valibot';
import { expect, test } from 'vitest';
import { CreaturesSchema } from '@wildshard/format/creatures';
import { createShardfileSim } from '../src/server/game/plugin/simulation';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { hashImmutableBytes } from '../src/shared/host/immutable';
import { groundFixture } from './fixtures/plain-ground';
import { numericGuest } from './fixtures/sdk-built/scriptGuests';

// ONE-FORMAT CC60 (C-Q2): a whole-creature WASM brain from any upload, on the engine's data port and the shared fuel
// caps. The guest reads the nearest player's offset (input slots 10 and 11) and turns and walks toward it.
const rapier = loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
// WASM-HOST H13: the brain is an ABI v2 numeric guest; its three effects are the turn, the walk and the speed.
const BRAIN = `import * as n from './sdk/as/wsNumeric';
export function onTick(): void {
  GREED
  const dx = n.input(10), dz = n.input(11);
  n.effect(1, 1, Math.atan2(dx, dz), 0, 0);
  n.effect(1, 2, n.input(13) > 0 ? 1.0 : 0.0, 0, 0);
  n.effect(1, 4, 6, 0, 0);
}
`;
const chaser = BRAIN.replace('GREED', '');
const greedy = BRAIN.replace('GREED', 'let k: i32 = 0; while (k >= 0) { k++; }');

async function upload(source: string) {
  const wasm = await numericGuest('brain', { 'brain.ts': source }), hash = hashImmutableBytes(wasm);
  const shard = groundFixture();
  shard.spawn.z = 20;
  shard.creatures = parse(CreaturesSchema, { ...shard.creatures, brains: [{ id: 'fixture.brain', kind: 'script', module: hash, thinkDivisor: 3,
    maxSpeed: 1, maxStrafe: 0, maxTurnRate: 6, parameters: [], strikes: [] }] });
  shard.sim.scripts = [hash];
  // an upload is plain JSON bytes: nothing of the test's objects survives
  return { shard: JSON.parse(JSON.stringify(shard)) as typeof shard, assets: new Map([[hash, wasm]]) };
}

test('a plain-JSON upload runs its whole-creature WASM brain on the server', async () => {
  const { shard, assets } = await upload(chaser);
  const sim = createShardfileSim(shard, assets, { rapier: await rapier });
  try {
    const actor = sim.host.entities.get('fixture.actor'); if (actor === undefined) throw new Error('Missing brain body');
    const player = sim.host.nearestPlayer(actor.position);
    const before = Math.hypot(player.position.x - actor.position.x, player.position.z - actor.position.z);
    for (let tick = 0; tick < 120; tick++) sim.host.step();
    const after = Math.hypot(player.position.x - actor.position.x, player.position.z - actor.position.z);
    expect(sim.host.hasStep('script.declared')).toBe(true);
    expect(before - after).toBeGreaterThan(1);
  } finally { sim.dispose(); }
});

// WASM-HOST H13: an ABI v2 guest runs no code at admission (v0 ran its init there), so the over-fuel brain is refused on
// every call it overruns instead: its body never takes a step, while the chaser above closes in.
test('the same upload with an over-fuel script is refused at admission', async () => {
  const { shard, assets } = await upload(greedy);
  const sim = createShardfileSim(shard, assets, { rapier: await rapier });
  try {
    const actor = sim.host.entities.get('fixture.actor'); if (actor === undefined) throw new Error('Missing brain body');
    const start = actor.position.clone();
    for (let tick = 0; tick < 120; tick++) sim.host.step();
    expect(Math.hypot(actor.position.x - start.x, actor.position.z - start.z)).toBeLessThan(0.05);
  } finally { sim.dispose(); }
});
