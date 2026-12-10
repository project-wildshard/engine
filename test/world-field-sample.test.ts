import { expect, test } from 'vitest';
import type { WorldField } from '@wildshard/format/lookStyle';
import { bakedWorldField } from '../src/shared/game/shardfile/worldFieldSample';

// HOST-AUDIT HA20/HA7: a baked world field read off format's byte layout (no header, rows from min z, channels together,
// little-endian), in each encoding.
const row = (encoding: WorldField['encoding'], channels = 2): WorldField => ({ id: 'f', channels, cell: 1, min: [10, 20], max: [12, 22],
  rest: Array.from({ length: channels }, () => 0.25), source: 'bake', file: 'a'.repeat(64), ...(encoding === undefined ? {} : { encoding }) });
// cells (i, j): (0,0) (1,0) (0,1) (1,1); channel 0 holds i + 2j over 4, channel 1 holds 1 minus it
const values = [0, 1, 2, 3].flatMap(cell => [cell / 4, 1 - cell / 4]);

test('each encoding reads the same cells, row by row from min z, channels together', () => {
  const view = (bytes: number, write: (data: DataView, at: number, value: number) => void): Uint8Array => {
    const data = new DataView(new ArrayBuffer(values.length * bytes));
    values.forEach((value, index) => { write(data, index * bytes, value); });
    return new Uint8Array(data.buffer);
  };
  const half = (value: number): number => value === 0 ? 0 : value === 1 ? 0x3c00 : value === 0.25 ? 0x3400 : value === 0.5 ? 0x3800 : 0x3a00;
  const files: [WorldField['encoding'], Uint8Array, number][] = [
    [undefined, view(1, (d, at, value) => { d.setUint8(at, Math.round(value * 255)); }), 1 / 255],
    ['u16', view(2, (d, at, value) => { d.setUint16(at, Math.round(value * 65535), true); }), 1 / 65535],
    ['f16', view(2, (d, at, value) => { d.setUint16(at, half(value), true); }), 1e-6],
    ['f32', view(4, (d, at, value) => { d.setFloat32(at, value, true); }), 1e-6],
  ];
  for (const [encoding, bytes, within] of files) {
    const field = bakedWorldField(row(encoding), bytes);
    const near = (got: number, want: number): void => { expect(Math.abs(got - want), `${encoding ?? 'u8'} ${String(got)} ~ ${String(want)}`).toBeLessThanOrEqual(within + 1e-9); };
    near(field.at(10.5, 20.5, 0), 0); near(field.at(11.5, 20.5, 0), 0.25); near(field.at(10.5, 21.5, 0), 0.5); near(field.at(11.5, 21.5, 0), 0.75);
    near(field.at(11.5, 21.5, 1), 0.25);
    near(field.at(11, 21, 0), 0.375); // bilinear between the four centres
    near(field.at(10.1, 20.1, 0), 0); // clamped at the edge
    near(field.at(9, 21, 0), 0.25); near(field.at(12, 21, 1), 0.25); // off the field: its rest
  }
});
test('a file not its layout\'s length, a cell that is not finite, or a channel past the field\'s, is refused', () => {
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
    const cells = new Float32Array(8); cells[3] = bad;
    expect(() => bakedWorldField(row('f32'), new Uint8Array(cells.buffer))).toThrow('cell value 3 is not finite');
  }
  expect(() => bakedWorldField(row('u8'), new Uint8Array(7))).toThrow('not the 8 its layout takes');
  expect(() => bakedWorldField(row('u8'), new Uint8Array(8)).at(10.5, 20.5, 2)).toThrow('has no channel 2');
});
