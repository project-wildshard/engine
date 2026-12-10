import { expect, test } from 'vitest';
import { Vector3 } from 'three';
import type { WorldField } from '@wildshard/format/lookStyle';
import { worldFieldUniforms } from '@wildshard/engine/render/graph/worldFields';
import { installWorldFields, worldFieldCommand } from './worldFieldsView';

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

// HOST-AUDIT HA7: a view script writes a `script` field through `view.worldField` (106): set, raise, lower, then relax to rest
test('a script field takes view.worldField writes and relaxes back to rest; other fields refuse them', () => {
  const runs: ((dt: number, t: number) => void)[] = [];
  const ctx = { system: (spec: { run: (dt: number, t: number) => void }) => { runs.push(spec.run); }, scope: { onDispose: () => undefined }, game: { runtime: { viewer: () => new Vector3(-50, 0, -50) } } };
  const trail: WorldField = { id: 'view.writes.trail', channels: 1, cell: 1, min: [0, 0], max: [8, 8], rest: [0], relax: 1, source: 'bodies', stamp: { channel: 0, value: 1, radius: 0.5 } };
  const wet: WorldField = { id: 'view.writes.wet', channels: 2, cell: 1, min: [0, 0], max: [8, 8], rest: [0, 0], relax: 1, source: 'script' };
  const writes = installWorldFields(ctx as never, [trail, wet], { each: () => undefined });
  if (writes === undefined) throw new Error('No writes');
  const data = (worldFieldUniforms('view.writes.wet').cells.value as unknown as { image: { data: Uint8Array } }).image.data;
  const at = (x: number, z: number, channel = 0): number => data[(z * 8 + x) * 4 + channel] ?? -1;
  const command = worldFieldCommand(writes), run = (op: number, field: number, ...operands: number[]): void => { command(0, op, field, Float64Array.from(operands)); };
  run(106, 1, 0, 4.5, 4.5, 1, 0.5, 0);
  expect(at(4, 4)).toBe(128); expect(at(0, 0)).toBe(0);
  run(106, 1, 0, 4.5, 4.5, 0, 0.25, 1);
  expect(at(4, 4), 'a raise keeps the higher').toBe(128);
  run(106, 1, 0, 4.5, 4.5, 0, 0.25, 2);
  expect(at(4, 4), 'a lower takes the lower').toBe(64);
  run(106, 1, 1, 1.5, 1.5, 0, 1, 0);
  expect(at(1, 1, 1), 'the second channel').toBe(255);
  expect(writes.write(0, 0, 4.5, 4.5, 1, 1, 0), 'a bodies field takes no script write').toBe(false);
  expect(writes.write(1, 2, 4.5, 4.5, 1, 1, 0), 'a channel the field lacks').toBe(false);
  expect(writes.write(1, 0, 4.5, 4.5, 1, 1, 3), 'a mode out of range').toBe(false);
  run(104, 1, 0, 6.5, 6.5, 1, 1, 0);
  expect(at(6, 6), 'an id with no adapter lands nothing').toBe(0);
  for (let i = 0; i < 70; i++) for (const step of runs) step(1 / 60, 0);
  expect(at(4, 4), 'relaxed back to rest').toBe(0);
});
