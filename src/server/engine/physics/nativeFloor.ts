/**
 * HOST-AUDIT HA18 (format 0.113): a deformable floor made walkable and published by a native host. Each step the floor's
 * clock says whether a changed floor is due; when it is, the wire rows are rebuilt and the floor's vertex means (each
 * vertex the mean of the cells around it) go into one `HeightPatch` heightfield the host owns under `owner`. A save
 * carries the floor, the grid last published and the collider holding it; a quiet restore borrows the restored collider
 * and the next publication replaces it, in the patch's own remove/create order.
 *
 *   const floor = new NativeFloor(host, row.floor, 'sand', 'king.floor', 'floor.king');   floor.advance(dt);
 */
import * as v from 'valibot';
import type { Floor } from '@wildshard/format/encounterBrain';
import type { SimHost } from '../sim';
import { HeightPatch } from '../../../shared/engine/physics/heightPatch';
import { tagOf, untagCollider, type Material } from '../../../shared/engine/physics/surface';
import { toColumnMajor } from '../../../shared/engine/physics/terrain';
import { groups } from '../../../shared/engine/physics/groups';
import { ownedArray } from '../../../shared/engine/core/ownedBuffer';
import { DeformableFloor, type FloorRow } from '../../../shared/engine/world/deformableFloor';

const finite: v.GenericSchema<number> = v.pipe(v.number(), v.finite());
/** The floor's continuation: its recipe, the floor and the grid and collider last published. */
interface FloorSaved {
  version: 1; recipe: string; floor: { heights: number[]; dirty: boolean; clock: number }; grid: number[] | null; collider: number | null;
}
const Saved: v.GenericSchema<FloorSaved> = v.strictObject({ version: v.literal(1), recipe: v.pipe(v.string(), v.maxLength(100_000)),
  floor: v.strictObject({ heights: v.pipe(v.array(finite), v.maxLength(256 * 256)), dirty: v.boolean(), clock: finite }),
  grid: v.nullable(v.pipe(v.array(finite), v.maxLength(257 * 257))), collider: v.nullable(v.pipe(finite, v.minValue(0))) });
const LABEL = { owner: 'encounter-floor' } as const;

/** The published vertex means over `cells` × `cells` cells: f32, row j = z, in the j/i/di/dj order the page's mesh uses. */
export function floorVertices(heights: Float32Array, cells: number): Float32Array {
  const size = cells + 1, grid = ownedArray(Float32Array, size * size, LABEL);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    let sum = 0, count = 0;
    for (const [di, dj] of [[-1, -1], [0, -1], [-1, 0], [0, 0]] as const) {
      const x = i + di, z = j + dj;
      if (x >= 0 && z >= 0 && x < cells && z < cells) { sum += heights[z * cells + x] ?? 0; count++; }
    }
    grid[j * size + i] = count > 0 ? sum / count : 0;
  }
  return grid;
}

export class NativeFloor {
  readonly floor: DeformableFloor;
  /** The floor as a page reads it, as last published. */
  wire: readonly FloorRow[] = [];
  private patch: HeightPatch | undefined;
  private grid: Float32Array | null = null;
  private retained: number | null = null;
  private readonly options: { x: number; y: number; z: number; size: number; res: number; material: Material; owner: string };
  private readonly recipe: string;
  private readonly host: SimHost;
  private readonly cells: number;
  private readonly wireName: string;
  constructor(host: SimHost, row: Floor, material: Material, owner: string, wireName: string) {
    if (owner.length === 0) throw new Error('Missing floor owner');
    this.host = host; this.cells = row.cells; this.wireName = wireName; this.floor = new DeformableFloor(row);
    this.options = { x: row.at[0], y: row.at[1], z: row.at[2], size: row.half * 2, res: row.cells + 1, material, owner };
    this.recipe = JSON.stringify({ row, material, owner }, (_key, value: unknown): unknown => typeof value === 'number' && Object.is(value, -0) ? { 'floor.number': '-0' } : value);
  }
  private live(): void { if (this.host.scope.disposed || this.host.scope.disposing) throw new Error('Floor owner retired'); }
  /** The one collider this floor owns, checked against what it last published. */
  private collider(): number | null {
    this.live();
    const handles: number[] = [], { world, R } = this.host.physics, o = this.options;
    world.forEachCollider(collider => { if (tagOf(collider)?.owner === o.owner) handles.push(collider.handle); });
    if (handles.length > 1) throw new Error('Floor ownership is not unique');
    const handle = handles[0] ?? null, active = this.grid?.some(value => value > .01) === true;
    if (active !== (handle !== null)) throw new Error('Floor publication and physical owner differ');
    if (handle === null) return null;
    const collider = world.getCollider(handle), grid = this.grid;
    if (collider === null || grid === null || collider.shapeType() !== R.ShapeType.HeightField) throw new Error('Missing floor heightfield');
    const at = collider.translation(), scale = collider.heightfieldScale(), rotation = collider.rotation(), heights = collider.heightfieldHeights(), expected = toColumnMajor(grid, o.res);
    if (scale === null || tagOf(collider)?.material !== o.material || collider.parent() !== null || !collider.isEnabled()
      || collider.collisionGroups() !== groups('WORLD') || collider.heightfieldNRows() !== o.res - 1 || collider.heightfieldNCols() !== o.res - 1
      || ![at.x, at.y, at.z].every((value, index) => Object.is(value, Math.fround([o.x, o.y, o.z][index] ?? Number.NaN)))
      || ![scale.x, scale.y, scale.z].every((value, index) => Object.is(value, Math.fround([o.size, 1, o.size][index] ?? Number.NaN)))
      || ![rotation.x, rotation.y, rotation.z, rotation.w].every((value, index) => Object.is(value, [0, 0, 0, 1][index]))
      || heights.length !== expected.length || heights.some((value, index) => !Object.is(value, expected[index]))) throw new Error('Floor collider lost its geometry');
    return handle;
  }
  /** One step: publish when the floor's clock says a changed floor is due. */
  advance(dt: number): void {
    this.live(); if (!this.floor.pace(dt)) return;
    this.wire = this.floor.rows(this.wireName);
    if (this.retained !== null) {
      if (this.collider() !== this.retained) throw new Error('Restored floor owner was replaced');
      const collider = this.host.physics.world.getCollider(this.retained); if (collider === null) throw new Error('Missing restored floor collider');
      untagCollider(collider); this.host.physics.world.removeCollider(collider, false); this.retained = null;
    }
    this.patch ??= new HeightPatch(this.host.physics, this.options);
    this.grid = floorVertices(this.floor.heights, this.cells); this.patch.set(this.grid);
  }
  snapshot(): FloorSaved {
    const floor = this.floor.snapshot();
    return { version: 1, recipe: this.recipe, floor: { ...floor, heights: [...floor.heights] }, grid: this.grid === null ? null : Array.from(this.grid), collider: this.collider() };
  }
  restore(input: unknown): void {
    this.live(); const saved = v.parse(Saved, input), count = this.options.res * this.options.res;
    if (saved.recipe !== this.recipe || saved.floor.heights.some(value => !Object.is(value, Math.fround(value)))
      || saved.grid !== null && (saved.grid.length !== count || saved.grid.some(value => !Object.is(value, Math.fround(value))))
      || (saved.grid?.some(value => value > .01) === true) !== (saved.collider !== null)) throw new Error('Invalid published floor continuation');
    this.floor.restore(saved.floor);
    if (saved.grid === null) this.grid = null; else { const grid = ownedArray(Float32Array, saved.grid.length, LABEL); grid.set(saved.grid); this.grid = grid; }
    this.retained = saved.collider; this.patch = undefined;
  }
  /** What a restored floor says on the wire. */
  republish(): void { this.wire = this.floor.rows(this.wireName); }
  physicsRestored(): void { if (this.collider() !== this.retained) throw new Error('Restored floor handle differs'); }
}
