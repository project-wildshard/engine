/**
 * HOST-AUDIT HA18 (format 0.113): an encounter's deformable floor, renderer-free. A square heightfield centred on the
 * row's `at`, `half` metres each way in `cells` × `cells` cells (row j = z, column i = x), that a fight piles, drains and
 * clears, raised by fixed shapes lying on it (a box, a log, which may lie sunk), with the clock that publishes a changed
 * floor at most `publish` times a second. The walkable height it answers is the heightfield (bilinear over cell centres)
 * or the highest raised shape over it; off the square it answers nothing and the host's own ground stands.
 *
 *   const floor = new DeformableFloor(row.floor);   floor.pile(1, 2, 1.5, .3, 1);   floor.floorAt(x, z);   floor.snapshot();
 */
import type { Floor } from '@wildshard/format/encounterBrain';
import { ownedArray } from '../core/ownedBuffer';

/** The floor's continuation as data: every cell, whether a write is pending, and the publishing clock. */
export interface DeformableFloorSnapshot { readonly heights: readonly number[]; readonly dirty: boolean; readonly clock: number }
/** One strip of cells on the wire. */
export interface FloorRow { readonly name: string; readonly value: number }

/** A state row is an f32, whose whole numbers are exact to 24 bits: three cells of a byte each. */
const ROW_CELLS = 3;
const cellByte = (height: number): number => Math.round(Math.min(1, Math.max(0, height)) * 255);

export class DeformableFloor {
  /** The heightfield: cells × cells, row j = z, column i = x, metres over the floor's own height. */
  readonly heights: Float32Array;
  private dirty = false;
  private clock = 0;
  private readonly floor: Floor;
  constructor(floor: Floor) {
    if (!Number.isInteger(floor.cells) || floor.cells < 2 || floor.cells > 256 || !(floor.half > 0) || !(floor.publish > 0)) throw new Error('Invalid deformable floor');
    this.floor = floor; this.heights = ownedArray(Float32Array, floor.cells * floor.cells, { owner: 'encounter-floor' });
  }

  /** The walkable height at a world point, undefined off the square. */
  floorAt(x: number, z: number): number | undefined {
    const { at, half } = this.floor, lx = x - at[0], lz = z - at[2];
    if (Math.abs(lx) > half || Math.abs(lz) > half) return undefined;
    let y = this.heightAt(lx, lz);
    for (const shape of this.floor.raised ?? []) {
      if (shape.shape === 'box') {
        if (Math.abs(lx - shape.at[0]) < shape.half[0] && Math.abs(lz - shape.at[1]) < shape.half[1]) y = Math.max(y, shape.height);
        continue;
      }
      // a log lies along from → to: its round top over the nearest point of its axis
      const ax = shape.from[0], az = shape.from[1], dx = shape.to[0] - ax, dz = shape.to[1] - az, L2 = dx * dx + dz * dz, r = shape.radius;
      const u = Math.max(0, Math.min(1, ((lx - ax) * dx + (lz - az) * dz) / L2));
      const d = Math.hypot(lx - (ax + dx * u), lz - (az + dz * u));
      if (d < r) y = Math.max(y, r + Math.sqrt(r * r - d * d) - (shape.sink ?? 0));
    }
    return at[1] + y;
  }

  /** The heightfield alone at a floor-local point (bilinear over cell centres; zero past the edge). */
  heightAt(lx: number, lz: number): number {
    const { half, cells } = this.floor, heights = this.heights;
    const fx = (lx + half) / (half * 2) * cells - 0.5, fz = (lz + half) / (half * 2) * cells - 0.5;
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    const h = (i: number, j: number): number => (i < 0 || j < 0 || i >= cells || j >= cells ? 0 : heights[j * cells + i] ?? 0);
    return (h(ix, iz) * (1 - tx) + h(ix + 1, iz) * tx) * (1 - tz) + (h(ix, iz + 1) * (1 - tx) + h(ix + 1, iz + 1) * tx) * tz;
  }
  /** Pile a mound (floor-local): radius r, rising by dh at its centre, each cell capped at `cap`. */
  pile(lx: number, lz: number, r: number, dh: number, cap = 1): void {
    const { half, cells } = this.floor, heights = this.heights, cell = (half * 2) / cells;
    const i0 = Math.max(0, Math.floor((lx - r + half) / cell)), i1 = Math.min(cells - 1, Math.ceil((lx + r + half) / cell));
    const j0 = Math.max(0, Math.floor((lz - r + half) / cell)), j1 = Math.min(cells - 1, Math.ceil((lz + r + half) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const cx = -half + (i + 0.5) * cell, cz = -half + (j + 0.5) * cell, d = Math.hypot(cx - lx, cz - lz) / r;
      if (d >= 1) continue;
      const k = j * cells + i;
      heights[k] = Math.min(cap, (heights[k] ?? 0) + dh * (1 - d * d) * (1 - d * d));
    }
    this.dirty = true;
  }
  clear(): void { this.heights.fill(0); this.dirty = true; }
  /** Lower every raised cell by `rate` metres a second. */
  drain(dt: number, rate = 0.25): void {
    const heights = this.heights;
    let any = false;
    for (let k = 0; k < heights.length; k++) { const h = heights[k] ?? 0; if (h > 0) { heights[k] = Math.max(0, h - rate * dt); any = true; } }
    if (any) this.dirty = true;
  }
  /** The publishing clock: true when a changed floor is due to be written (at most `publish` times a second). */
  pace(dt: number): boolean {
    this.clock += dt;
    if (this.dirty && this.clock > 1 / this.floor.publish) { this.clock = 0; this.dirty = false; return true; }
    return false;
  }

  /** The cells as wire rows: three cells to a row, a byte each, over a metre. Flat strips send nothing. */
  rows(prefix: string): FloorRow[] {
    const out: FloorRow[] = [], heights = this.heights;
    for (let strip = 0; strip * ROW_CELLS < heights.length; strip++) {
      let value = 0;
      for (let cell = 0; cell < ROW_CELLS; cell++) value = value * 256 + cellByte(heights[strip * ROW_CELLS + cell] ?? 0);
      if (value !== 0) out.push({ name: `${prefix}.${String(strip)}`, value });
    }
    return out;
  }
  /** A page's floor, as the server's rows say: `row` reads a strip, undefined where it is flat. */
  mirror(row: (strip: number) => number | undefined): void {
    const heights = this.heights;
    for (let strip = 0; strip * ROW_CELLS < heights.length; strip++) {
      let value = row(strip) ?? 0;
      for (let cell = ROW_CELLS - 1; cell >= 0; cell--) {
        const at = strip * ROW_CELLS + cell;
        if (at < heights.length) { const height = (value % 256) / 255; if (heights[at] !== height) { heights[at] = height; this.dirty = true; } }
        value = Math.floor(value / 256);
      }
    }
  }
  snapshot(): DeformableFloorSnapshot { return { heights: Array.from(this.heights), dirty: this.dirty, clock: this.clock }; }
  restore(saved: DeformableFloorSnapshot): void {
    if (saved.heights.length !== this.heights.length || !saved.heights.every(Number.isFinite) || !Number.isFinite(saved.clock)) throw new Error('Invalid deformable floor snapshot');
    this.heights.set(saved.heights); this.dirty = saved.dirty; this.clock = saved.clock;
  }
}
