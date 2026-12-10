import type { WorldField } from '@wildshard/format/lookStyle';
import { ENCODING_BYTES, worldFieldByteLength } from '@wildshard/format/worldFieldBytes';
import { ownedArray } from '@wildshard/engine/core/ownedBuffer';

/**
 * HOST-AUDIT HA20/HA7: a baked `look.fields` world field read off its bytes (format `world-field-bytes.ts`: no header,
 * rows from min z up, each row from min x up, a cell's channels together, little-endian, `encoding` u8 (default), u16,
 * f16 or f32). A sample is bilinear between cell centres, as the page's texture filters it, clamped at the field's edge;
 * outside the field it is the channel's `rest`. Renderer-free, so the server's senses and the page read one law.
 */
export interface WorldFieldSampler {
  /** One channel's value at a world x, z. */
  readonly at: (x: number, z: number, channel: number) => number;
}

/** An IEEE 754 half, read off its 16 bits. */
function half(bits: number): number {
  const sign = bits & 0x8000 ? -1 : 1, exponent = (bits >> 10) & 0x1f, fraction = bits & 0x3ff;
  if (exponent === 0) return sign * 2 ** -14 * (fraction / 1024);
  if (exponent === 0x1f) return fraction === 0 ? sign * Number.POSITIVE_INFINITY : Number.NaN;
  return sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
}

/** Decode a baked field's cells; refuses bytes that are not exactly its layout's length, or a cell that is not finite. */
export function bakedWorldField(row: Readonly<WorldField>, bytes: Uint8Array): WorldFieldSampler {
  const encoding = row.encoding ?? 'u8', size = ENCODING_BYTES[encoding], want = worldFieldByteLength(row);
  if (bytes.byteLength !== want) throw new Error(`look.fields ${row.id}: its baked file is ${String(bytes.byteLength)} bytes, not the ${String(want)} its layout takes`);
  const width = Math.ceil((row.max[0] - row.min[0]) / row.cell), depth = Math.ceil((row.max[1] - row.min[1]) / row.cell);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), channels = row.channels;
  // u8 and u16 keep their stored integers (exact in a float) and scale at the sample, so a cell meets an exact `min` as
  // the row wrote it (Codex HA20 r2: 1 / 65535 rounded in a float fell short of the same `min`)
  const values = ownedArray(Float32Array, width * depth * channels, { owner: 'game/world-fields', asset: row.id });
  const scale = encoding === 'u8' ? 255 : encoding === 'u16' ? 65535 : 1;
  for (let i = 0; i < values.length; i++) {
    const at = i * size;
    values[i] = encoding === 'u8' ? view.getUint8(at) : encoding === 'u16' ? view.getUint16(at, true)
      : encoding === 'f16' ? half(view.getUint16(at, true)) : view.getFloat32(at, true);
    // Codex HA20 r1: a NaN or infinite cell would sample as NaN, which no `< min` test refuses
    if (!Number.isFinite(values[i])) throw new Error(`look.fields ${row.id}: cell value ${String(i)} is not finite`);
  }
  const right = row.min[0] + width * row.cell, far = row.min[1] + depth * row.cell;
  const cell = (i: number, j: number, channel: number): number => values[(j * width + i) * channels + channel] ?? 0;
  return { at: (x, z, channel) => {
    if (!(channel >= 0 && channel < channels)) throw new Error(`look.fields ${row.id} has no channel ${String(channel)}`);
    if (x < row.min[0] || z < row.min[1] || x >= right || z >= far) return row.rest[channel] ?? 0;
    const u = Math.min(width - 1, Math.max(0, (x - row.min[0]) / row.cell - 0.5)), v = Math.min(depth - 1, Math.max(0, (z - row.min[1]) / row.cell - 0.5));
    const i = Math.floor(u), j = Math.floor(v), i1 = Math.min(width - 1, i + 1), j1 = Math.min(depth - 1, j + 1), fu = u - i, fv = v - j;
    const near = cell(i, j, channel) * (1 - fu) + cell(i1, j, channel) * fu, back = cell(i, j1, channel) * (1 - fu) + cell(i1, j1, channel) * fu;
    return (near * (1 - fv) + back * fv) / scale;
  } };
}
