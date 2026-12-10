// oxlint-disable-next-line import/no-nodejs-modules -- Runs the shipped physics.
import { readFileSync } from 'node:fs';
import { lowerMoverMotion } from '@wildshard/format/moverMotion';
import { parseMovers, type MoverData } from '@wildshard/format/movers';
import { expect, test } from 'vitest';
import { createSimHost, type SimCommand, type SimHost } from '../src/server/engine/sim';
import { MoverScriptDriver, type MoverRuntime } from '../src/server/game/movers/mover';
import type { MoverBodyPose } from '../src/shared/engine/sim/moverMotion';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { emptyShardfile } from '../src/shared/host/author';
import { SIM_LEVEL } from './fixtures/sim-level/level';

// HOST-AUDIT HA17 (format 0.99): a huge mount's deck is a `follow` platform. A rider standing on it rides it (the motor's
// carry); `clearance` is the headroom over it in which a rider off its floor (a jump) still rides with it, and `carry` says
// whether a rider who leaves it keeps its motion.
const trigger = { kind: 'always' } as const;
const at = { x: 0, y: 0, z: 0 }, euler = { x: 0, y: 0, z: 0 };
function deckRow(carry: boolean, clearance: number): MoverData[number] {
  const follow = { kind: 'follow', body: 'mount', offset: [0, 2, 0], carry, clearance } as const;
  const lowered = lowerMoverMotion({ trigger, driver: follow }, { at, euler });
  const [row] = parseMovers([{ id: 'deck', entity: 9, module: lowered.module, execution: 'native', kind: 'platform', at, euler,
    enabled: true, boxes: [{ x: 0, y: 0, z: 0, hx: 3, hy: 0.2, hz: 3, rot: { x: 0, y: 0, z: 0, w: 1 } }], trigger, driver: follow, input: lowered.input }]);
  if (row === undefined) throw new Error('Missing deck'); return row;
}
function install(host: SimHost, row: MoverData[number], body: () => MoverBodyPose | undefined): MoverRuntime {
  const source = emptyShardfile({ slug: 'deck-test', name: 'Deck', author: 'Test', revision: 1, seed: 3 });
  return new MoverScriptDriver([row], host).install(host, { content: source, assets: new Map(),
    rules: { fields: {}, archetypes: [], events: [], maxEntities: 32 } }, { id: 'deck-test', drive: true, activation: { body: name => (name === 'mount' ? body() : undefined) } });
}
const rapier = loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm')));
/** A rider stands on a deck whose body walks +x at `speed` m/s; after `settle` steps they jump, and the run goes on `after` steps. */
async function ride(carry: boolean, clearance: number, speed: number, after: number) {
  const host = createSimHost({ ...SIM_LEVEL, entities: [] }, { rapier: await rapier });
  let x = 0; const body = (): MoverBodyPose => ({ x, y: 0, z: 0, yaw: 0 });
  install(host, deckRow(carry, clearance), body);
  const lead = [...host.players.values()][0]; if (lead === undefined) throw new Error('No lead');
  const still: SimCommand = { moveX: 0, moveZ: 0, yaw: 0 }, jump: SimCommand = { ...still, jump: true };
  const step = (command: SimCommand): void => { x += speed / 60; host.step(new Map([[lead.id, command]])); };
  step(still); lead.position.set(0, 2.3, 0); lead.motor.resetAt(lead.position);
  for (let i = 0; i < 60; i++) step(still);
  const before = { x: lead.position.x, deck: x };
  step(jump);
  for (let i = 0; i < after; i++) step(still);
  const out = { rider: lead.position.x - before.x, deck: x - before.deck, y: lead.position.y, deckX: x, riderX: lead.position.x };
  host.dispose();
  return out;
}

test('HA17: a rider standing on a follow deck rides it', async () => {
  const run = await ride(false, 0.5, 2, 0);
  expect(run.riderX).toBeCloseTo(run.deckX, 0);
});

test('HA17: within its headroom a jumping rider rides with the deck and lands where they left', async () => {
  const run = await ride(false, 3, 2, 50);
  expect(run.rider, 'carried through the jump').toBeCloseTo(run.deck, 1);
  expect(run.y, 'back on the deck').toBeLessThan(2.6);
});

test('HA17: past its headroom a rider leaves the deck; with carry they keep its motion, without they stop', async () => {
  // a deck running at 6 m/s, a headroom of half a metre: the jump clears it in a few steps
  const kept = await ride(true, 0.5, 6, 20), dropped = await ride(false, 0.5, 6, 20);
  expect(kept.rider, 'keeps the deck\'s motion').toBeGreaterThan(dropped.rider + 1);
  expect(dropped.rider, 'no motion kept past the headroom').toBeLessThan(1.2);
});
