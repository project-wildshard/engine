import { expect, test } from 'vitest';
import { Vector3 } from 'three';
import type { WorldField } from '@wildshard/format/lookStyle';
import { worldFieldUniforms } from '@wildshard/engine/render/graph/worldFields';
import { installWorldFields } from './worldFieldsView';

// HOST-AUDIT HA7 (G30): the page lends each declared field, and the bodies near the player stamp a `bodies` field.
test('a page lends its fields; the player and the wire\'s bodies stamp a bodies field; leaving takes them back', () => {
  const runs: ((dt: number, t: number) => void)[] = [], disposers: (() => void)[] = [];
  const ctx = { system: (spec: { run: (dt: number, t: number) => void }) => { runs.push(spec.run); }, scope: { onDispose: (run: () => void) => { disposers.push(run); } },
    game: { runtime: { viewer: () => new Vector3(2.5, 0, 2.5) } } };
  const trail: WorldField = { id: 'view.trail', channels: 1, cell: 1, min: [0, 0], max: [8, 8], rest: [0], relax: 4, source: 'bodies', stamp: { channel: 0, value: 1, radius: 0.5 } };
  const baked: WorldField = { id: 'view.baked', channels: 1, cell: 2, min: [0, 0], max: [8, 8], rest: [0.5], source: 'script' };
  installWorldFields(ctx as never, [trail, baked], { each: visit => { visit(6.5, 6.5); } });
  const cells = worldFieldUniforms('view.trail').cells.value as unknown as { image: { data: Uint8Array; width: number } } | null;
  expect(cells).not.toBeNull();
  expect(worldFieldUniforms('view.baked').cells.value, 'a script field is lent at rest').not.toBeNull();
  for (const run of runs) run(1 / 60, 0);
  const at = (x: number, z: number): number => cells?.image.data[(z * (cells.image.width) + x) * 4] ?? -1;
  expect(at(2, 2), 'the player').toBe(255);
  expect(at(6, 6), 'a wire body').toBe(255);
  expect(at(4, 4), 'nobody').toBe(0);
  for (const dispose of disposers) dispose();
  expect(worldFieldUniforms('view.trail').cells.value).toBeNull();
});
