// oxlint-disable-next-line import/no-nodejs-modules -- Runs the shipped physics.
import { readFileSync } from 'node:fs';
import { lowerMoverMotion } from '@wildshard/format/moverMotion';
import { parseMovers, type MoverData } from '@wildshard/format/movers';
import { expect, test } from 'vitest';
import { createSimHost, type SimHost } from '../src/server/engine/sim';
import { MoverScriptDriver, type MoverRuntime } from '../src/server/game/movers/mover';
import type { MoverBodyPose } from '../src/shared/engine/sim/moverMotion';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { emptyShardfile } from '../src/shared/host/author';
import { SIM_LEVEL } from './fixtures/sim-level/level';

// HOST-AUDIT HA17 (format 0.99): a `follow` platform is posed each tick from its body: `offset` in the body's frame,
// facing the body's yaw plus its own. With no body it holds where it was; it keeps no state of its own.
const follow = { kind: 'follow', body: 'mount', offset: [2, 3, 0], yaw: 0.5, carry: true, clearance: 2 } as const;
const trigger = { kind: 'always' } as const;
const at = { x: 0, y: 0, z: 0 }, euler = { x: 0, y: 0, z: 0 };
function deckRow(): MoverData[number] {
  const lowered = lowerMoverMotion({ trigger, driver: follow }, { at, euler });
  const [row] = parseMovers([{ id: 'deck', entity: 9, module: lowered.module, execution: 'native', kind: 'platform', at, euler,
    enabled: true, boxes: [{ x: 0, y: 0, z: 0, hx: 2, hy: 0.2, hz: 2, rot: { x: 0, y: 0, z: 0, w: 1 } }], trigger, driver: follow, input: lowered.input }]);
  if (row === undefined) throw new Error('Missing deck'); return row;
}
function install(host: SimHost, body: () => MoverBodyPose | undefined): MoverRuntime {
  const source = emptyShardfile({ slug: 'follow-test', name: 'Follow', author: 'Test', revision: 1, seed: 3 });
  return new MoverScriptDriver([deckRow()], host).install(host, { content: source, assets: new Map(),
    rules: { fields: {}, archetypes: [], events: [], maxEntities: 32 } }, { id: 'follow-test', drive: true, activation: { body: name => (name === 'mount' ? body() : undefined) } });
}

test('HA17: a follow deck rides its body\'s pose, turned with it, and holds while the body is gone', async () => {
  const rapier = await loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm')));
  const host = createSimHost({ ...SIM_LEVEL, entities: [] }, { rapier });
  let body: MoverBodyPose | undefined = { x: 10, y: 0, z: 5, yaw: Math.PI / 2 };
  const motion = install(host, () => body);
  try {
    host.step(); host.step();
    // (2, 3, 0) turned a quarter left: x' = 2 cos, z' = -2 sin
    const first = motion.pose('deck');
    expect(first.position.x).toBeCloseTo(10, 6); expect(first.position.y).toBeCloseTo(3, 6); expect(first.position.z).toBeCloseTo(3, 6);
    expect(first.euler.y).toBeCloseTo(Math.PI / 2 + 0.5, 6);
    body = { x: -4, y: 1, z: 0, yaw: 0 };
    host.step(); host.step();
    const moved = motion.pose('deck');
    expect([moved.position.x, moved.position.y, moved.position.z].map(n => Number(n.toFixed(6)))).toEqual([-2, 4, 0]);
    expect(moved.euler.y).toBeCloseTo(0.5, 6);
    body = undefined;
    host.step(); host.step();
    expect(motion.pose('deck').position).toEqual(moved.position);
  } finally { host.dispose(); }
});
