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

// HOST-AUDIT HA7: a baked field's cells come from its file (u16 here, two channels); bytes that don't fit stay at rest
test('a baked field lends its file\'s cells; a file that does not fit its layout stays at rest', () => {
  const ctx = { system: () => undefined, scope: { onDispose: () => undefined }, game: { runtime: { viewer: () => new Vector3() } } };
  const row: WorldField = { id: 'view.depth', channels: 2, cell: 2, min: [0, 0], max: [4, 2], rest: [0, 0.5], source: 'bake', file: 'a'.repeat(64), encoding: 'u16' };
  const bytes = new Uint8Array(2 * 1 * 2 * 2), view = new DataView(bytes.buffer);
  // cell (0, 0): 1 and 0; cell (1, 0): 0.5 (32768 / 65535) and 1
  view.setUint16(0, 65535, true); view.setUint16(2, 0, true); view.setUint16(4, 32768, true); view.setUint16(6, 65535, true);
  installWorldFields(ctx as never, [row], { each: () => undefined }, hash => (hash === row.file ? bytes : undefined));
  const data = (worldFieldUniforms('view.depth').cells.value as unknown as { image: { data: Uint8Array } }).image.data;
  expect(Array.from(data.subarray(0, 8))).toEqual([255, 0, 0, 0, 128, 255, 0, 0]);
  installWorldFields(ctx as never, [{ ...row, id: 'view.short' }], { each: () => undefined }, () => bytes.slice(2));
  const rest = (worldFieldUniforms('view.short').cells.value as unknown as { image: { data: Uint8Array } }).image.data;
  expect(Array.from(rest.subarray(0, 4))).toEqual([0, 128, 0, 0]);
});
