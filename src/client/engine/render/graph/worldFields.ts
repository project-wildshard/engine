import * as THREE from 'three';
import type { WorldField } from '@wildshard/format/lookStyle';
import { ownedArray } from '../../../../shared/engine/core/ownedBuffer';

/**
 * HOST-AUDIT HA7 (G30): the world fields a material graph samples with `worldField` (`look.fields`). Every program that
 * reads a field shares one pair of uniforms by reference (its cells and its world rectangle), as the wind's are shared, so
 * the field's owner lends its texture once and every material sees it. Until an owner lends one, the cells are unbound
 * and the rectangle is the unit square.
 *
 * `WorldFieldCells` is the field's RGBA8 cells: each channel starts at `rest`, a write keeps the larger of the cell's
 * distance from rest and the new one, and a written cell relaxes back to rest over `relax` seconds (0: never). Only the
 * written cells are walked; the texture uploads at most ten times a second, and only while a cell is off rest.
 */

/** The shared uniforms of one field. */
export interface WorldFieldUniforms { readonly cells: { value: THREE.Texture | null }; readonly bounds: { value: THREE.Vector4 } }
const shared = new Map<string, WorldFieldUniforms>();

/** The uniforms every graph reading `field` binds to. */
export function worldFieldUniforms(field: string): WorldFieldUniforms {
  let row = shared.get(field);
  if (row === undefined) { row = { cells: { value: null }, bounds: { value: new THREE.Vector4(0, 0, 1, 1) } }; shared.set(field, row); }
  return row;
}

/** Seconds between uploads of a field that is moving. */
const UPLOAD_EVERY = 0.1;

/** One field's cells over its world rectangle. */
export class WorldFieldCells {
  readonly texture: THREE.DataTexture;
  readonly width: number;
  readonly depth: number;
  private readonly row: Readonly<WorldField>;
  private readonly data: Uint8Array;
  private readonly rest: Uint8Array;
  /** Cells off rest, by index; a cell is listed once. */
  private readonly written = new Set<number>();
  private sinceUpload = 0;
  private dirty = false;
  constructor(row: Readonly<WorldField>) {
    this.row = row;
    this.width = Math.max(1, Math.ceil((row.max[0] - row.min[0]) / row.cell));
    this.depth = Math.max(1, Math.ceil((row.max[1] - row.min[1]) / row.cell));
    this.rest = Uint8Array.from([0, 1, 2, 3].map(channel => Math.round((row.rest[channel] ?? 0) * 255)));
    this.data = ownedArray(Uint8Array, this.width * this.depth * 4, { owner: 'render/world-fields', asset: row.id });
    for (let i = 0; i < this.data.length; i += 4) this.data.set(this.rest, i);
    this.texture = new THREE.DataTexture(this.data, this.width, this.depth, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.wrapS = this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
  }
  /** One channel's value (0 to 1) at a world x, z; rest outside the field. */
  at(x: number, z: number, channel: number): number {
    const index = this.cellAt(x, z);
    return (index === undefined ? this.rest[channel] ?? 0 : this.data[index * 4 + channel] ?? 0) / 255;
  }
  /** Write `value` (0 to 1) to a channel in a disc: each cell keeps whichever of its own and the new value is further from rest. */
  stamp(x: number, z: number, radius: number, channel: number, value: number): void {
    const { row } = this, rest = this.rest[channel] ?? 0, next = Math.round(Math.min(1, Math.max(0, value)) * 255);
    const reach = Math.max(0, Math.ceil(radius / row.cell));
    const cx = Math.floor((x - row.min[0]) / row.cell), cz = Math.floor((z - row.min[1]) / row.cell);
    for (let dz = -reach; dz <= reach; dz++) for (let dx = -reach; dx <= reach; dx++) {
      const ix = cx + dx, iz = cz + dz;
      if (ix < 0 || iz < 0 || ix >= this.width || iz >= this.depth) continue;
      const wx = row.min[0] + (ix + 0.5) * row.cell - x, wz = row.min[1] + (iz + 0.5) * row.cell - z;
      if (wx * wx + wz * wz > radius * radius && !(dx === 0 && dz === 0)) continue;
      const cell = iz * this.width + ix, at = cell * 4 + channel, now = this.data[at] ?? rest;
      if (Math.abs(next - rest) <= Math.abs(now - rest)) continue;
      this.data[at] = next; this.written.add(cell); this.dirty = true;
    }
  }
  /** HOST-AUDIT HA7: a script's write (`view.worldField`, 106) to a channel in a disc: `mode` 0 sets the cells to
   *  `value` (0 to 1), 1 raises them to at least it, 2 lowers them to at most it. Each written cell then relaxes back to
   *  rest over `relax`, as a stamp does. A cell left where it was isn't counted as written. */
  write(x: number, z: number, radius: number, channel: number, value: number, mode: 0 | 1 | 2): void {
    const { row } = this, next = Math.round(Math.min(1, Math.max(0, value)) * 255), rest = this.rest[channel] ?? 0;
    const reach = Math.max(0, Math.ceil(radius / row.cell));
    const cx = Math.floor((x - row.min[0]) / row.cell), cz = Math.floor((z - row.min[1]) / row.cell);
    for (let dz = -reach; dz <= reach; dz++) for (let dx = -reach; dx <= reach; dx++) {
      const ix = cx + dx, iz = cz + dz;
      if (ix < 0 || iz < 0 || ix >= this.width || iz >= this.depth) continue;
      const wx = row.min[0] + (ix + 0.5) * row.cell - x, wz = row.min[1] + (iz + 0.5) * row.cell - z;
      if (wx * wx + wz * wz > radius * radius && !(dx === 0 && dz === 0)) continue;
      const cell = iz * this.width + ix, at = cell * 4 + channel, now = this.data[at] ?? rest;
      const set = mode === 0 ? next : mode === 1 ? Math.max(now, next) : Math.min(now, next);
      if (set === now) continue;
      this.data[at] = set; this.written.add(cell); this.dirty = true;
    }
  }
  /** Relax the written cells toward rest by `dt` seconds, and upload when due. */
  update(dt: number): void {
    const relax = this.row.relax ?? 0;
    if (relax > 0 && this.written.size > 0) {
      const step = Math.max(1, Math.round((255 * dt) / relax));
      for (const cell of this.written) {
        let off = false;
        for (let channel = 0; channel < 4; channel++) {
          const at = cell * 4 + channel, rest = this.rest[channel] ?? 0, now = this.data[at] ?? rest;
          const next = now > rest ? Math.max(rest, now - step) : Math.min(rest, now + step);
          this.data[at] = next; if (next !== rest) off = true;
        }
        if (!off) this.written.delete(cell);
      }
      this.dirty = true;
    }
    this.sinceUpload += dt;
    if (this.dirty && this.sinceUpload >= UPLOAD_EVERY) { this.texture.needsUpdate = true; this.dirty = false; this.sinceUpload = 0; }
  }
  /** HOST-AUDIT HA7: a baked field's cells, from its decoded file (`at` samples a cell's centre exactly), as the cells'
   *  base: what a stamp marks off and relaxes back to is still the row's `rest`. Channels past the file's keep their rest. */
  bake(at: (x: number, z: number, channel: number) => number, channels: number): void {
    const { row } = this;
    for (let iz = 0; iz < this.depth; iz++) for (let ix = 0; ix < this.width; ix++) {
      const x = row.min[0] + (ix + 0.5) * row.cell, z = row.min[1] + (iz + 0.5) * row.cell, cell = iz * this.width + ix;
      for (let channel = 0; channel < Math.min(4, channels); channel++) this.data[cell * 4 + channel] = Math.round(Math.min(1, Math.max(0, at(x, z, channel))) * 255);
    }
    this.texture.needsUpdate = true;
  }
  /** Lend the cells to every graph reading this field; the returned call takes them back. */
  lend(): () => void {
    const uniforms = worldFieldUniforms(this.row.id), { row } = this;
    uniforms.cells.value = this.texture;
    uniforms.bounds.value.set(row.min[0], row.min[1], row.min[0] + this.width * row.cell, row.min[1] + this.depth * row.cell);
    return () => { if (uniforms.cells.value === this.texture) { uniforms.cells.value = null; uniforms.bounds.value.set(0, 0, 1, 1); } };
  }
  dispose(): void { this.texture.dispose(); }
  private cellAt(x: number, z: number): number | undefined {
    const ix = Math.floor((x - this.row.min[0]) / this.row.cell), iz = Math.floor((z - this.row.min[1]) / this.row.cell);
    return ix < 0 || iz < 0 || ix >= this.width || iz >= this.depth ? undefined : iz * this.width + ix;
  }
}
