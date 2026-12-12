import { lowerMoverMotion } from '@wildshard/format/moverMotion';
import { parseMovers, type MoverData } from '@wildshard/format/movers';
import { expect, test } from 'vitest';
import { MoverScriptDriver } from '../src/server/game/movers/mover';
import type { ScriptQuery } from '@wildshard/engine/script/host';

// HOST-AUDIT HA13: a zone's switch writes each mover row's `view` (the drawn owner its client poses) in place of the plan's
// `world.movers` bindings. That is presentation, no part of a mover's saved role, so a room saved before the switch restores
// after it, and back; any other change to the row still refuses.
const steer = { kind: 'steer', speed: 8, turn: 1, boost: 1.5, accel: 40, ground: true } as const;
const trigger = { kind: 'interact', permission: 0 } as const;
const carry = {
  seat: 0.8, landings: [[2, 0, 0], [-2, 0, 0]], yaw: 0,
  surface: { level: 0, bankRamp: 0, bob: [0, 0], pitch: [0, 0], roll: [0, 0, 0] },
  prompts: [{ at: [0, 1, 0], radius: 3.8, label: 'Board' }, { at: [0, 2, 0], radius: 2, label: 'Leave' }],
};
function boat(extra: object = {}, at = { x: 4, y: 0, z: -6 }): MoverData {
  const euler = { x: 0, y: 0, z: 0 }, lowered = lowerMoverMotion({ trigger, driver: steer }, { at, euler });
  return parseMovers([{ id: 'isle.boat', entity: 7, module: lowered.module, execution: 'native', kind: 'channel', at, euler,
    enabled: true, boxes: [], trigger, driver: steer, carry, input: lowered.input, ...extra }]);
}
const query = (() => null) as unknown as ScriptQuery;
const viewed = { view: { kind: 'object', owner: 'boat', moor: { look: 'moor', water: 0, cleats: [-2.9, 2.9] } } };

test('a mover role saved before its row names a view restores after, and back', () => {
  const plain = new MoverScriptDriver(boat(), query), drawn = new MoverScriptDriver(boat(viewed), query);
  expect(() => { drawn.restore(plain.snapshot()); }).not.toThrow();
  expect(() => { plain.restore(drawn.snapshot()); }).not.toThrow();
  expect(drawn.snapshot()).toBe(plain.snapshot());
});

test('any other change to the row still refuses the role', () => {
  const plain = new MoverScriptDriver(boat(), query), moved = new MoverScriptDriver(boat(viewed, { x: 5, y: 0, z: -6 }), query);
  expect(() => { moved.restore(plain.snapshot()); }).toThrow('Incompatible mover role continuation');
});
