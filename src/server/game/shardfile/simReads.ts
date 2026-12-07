/**
 * WASM-HOST H18 (Jake's W18, the rope bridge): whatever the sim reads runs on the server, never in a view module. A sim
 * read is a stateless ABI v2 project module the server runs at the sim rate over one target (shard-format
 * `sim-reads-v2.ts`, section `sim/reads`):
 *
 * - a species: one request per live body of it, nearest the cap by id; its fields are the body's (`dt`, `alive`,
 *   `ground`, `x`, `y`, `z`, `yaw`, `seed`, `scale`, `attackPhase`, `mem:<key>`, `has:<key>`) and its one output
 *   `yOffset` is the body's height over its ground, which the sim reads (AnimalSim's y, weak points, snapshots);
 * - a slot a native owner lends by name (`lendSimReadSlot`): its fields are `dt` and `source:<name>`, its outputs
 *   `cell:<name>`, the cells the owner reads back.
 *
 * A `carry` name is a field and a channel `carry:<name>`: the server keeps it per body (or for the slot) and saves it as
 * a named column, never guest memory (H7). A body that leaves drops its carries; another seed starts its own at zero.
 * Generic on purpose (HOST-AUDIT asked: keyed by body or slot, named for no boss or room), so HA18's generic boss and
 * arena host keeps it. A refusal is the module's strike; three disable it (H24), and the sim then keeps its last values.
 */
import * as v from 'valibot';
import type { SimHost } from '@wildshard/engine/sim';
import { SCRIPT_STRIKES } from '@wildshard/engine/script/scriptFault';
import { scriptOrdinalV2 } from '@wildshard/engine/script/scriptStagger';
import { ReturnProjectionV2 } from '@wildshard/engine/game/population/returnProjectionV2';

/** One sim read row. The engine reads the section itself until it takes shard-format's `SimReadsV2Schema` with the H13
 *  cutover's format release; `simReadRows` checks the same names. */
export interface SimReadRow {
  readonly id: string;
  readonly target: { readonly kind: 'species'; readonly species: string; readonly count: number } | { readonly kind: 'slot'; readonly slot: string };
  readonly tick: 10 | 30;
  readonly tickReason?: string;
  readonly carry: readonly string[];
  readonly projection: { readonly fields: readonly string[]; readonly channels: readonly string[] } & Readonly<Record<string, unknown>>;
}
/** What a native owner lends a slot read: the values it reads and the cells it writes. */
export interface SimReadSlot {
  readonly source: (name: string) => number;
  readonly cell: (name: string) => { value: number };
}

const BODY_FIELDS = new Set(['dt', 'alive', 'ground', 'x', 'y', 'z', 'yaw', 'seed', 'scale', 'attackPhase']);
const MEMORY = /^(?:mem|has):[\w.-]+$/u;
const SIM_HZ = 60;
const SIGNAL = 'step';

function rowProblems(row: SimReadRow): string[] {
  const problems: string[] = [], { fields, channels } = row.projection, slot = row.target.kind === 'slot';
  const carried = (name: string): boolean => name.startsWith('carry:') && row.carry.includes(name.slice('carry:'.length));
  for (const field of fields) if (!carried(field) && !(slot ? field === 'dt' || /^source:.+/u.test(field) : BODY_FIELDS.has(field) || MEMORY.test(field))) problems.push(`${row.id} reads no field ${field}`);
  for (const channel of channels) if (!carried(channel) && !(slot ? /^cell:.+/u.test(channel) : channel === 'yOffset')) problems.push(`${row.id} writes no output ${channel}`);
  for (const carry of row.carry) if (!fields.includes(`carry:${carry}`) || !channels.includes(`carry:${carry}`)) problems.push(`${row.id} carries ${carry} without its field and channel`);
  if ((row.tick === 30) !== (row.tickReason !== undefined)) problems.push(`${row.id} needs a written reason exactly when it runs at 30 Hz`);
  return problems;
}
/** The `sim/reads` section's rows, refused whole when any row reads or writes a name its target has not. */
export function simReadRows(input: unknown): readonly SimReadRow[] {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > 16) throw new Error('Invalid sim reads');
  const rows = input as SimReadRow[], keys = new Set<string>(), ids = new Set<string>();
  for (const row of rows) {
    const problems = rowProblems(row), key = row.target.kind === 'slot' ? `slot:${row.target.slot}` : `species:${row.target.species}`;
    if (problems.length > 0) throw new Error(problems.join('; '));
    if (ids.has(row.id) || keys.has(key)) throw new Error(`Sim read ${row.id} repeats an id or a target`);
    ids.add(row.id); keys.add(key);
  }
  return rows;
}

const slots = new WeakMap<SimHost, Map<string, SimReadSlot>>();
/** Lend `slot` under `name` to this host's sim reads while the owner holds it; the returned call takes it back. */
export function lendSimReadSlot(host: SimHost, name: string, slot: SimReadSlot): () => void {
  const lent = slots.get(host) ?? new Map<string, SimReadSlot>(); slots.set(host, lent);
  if (lent.has(name)) throw new Error(`Sim read slot ${name} is lent twice`);
  lent.set(name, slot);
  return () => { if (lent.get(name) === slot) lent.delete(name); };
}
/** Whether this product's sim reads cover a species or a slot, so the owner that ran its view module on the server
 *  stops (H18): `covers(rows, 'species', kind)`. */
export function simReadCovers(rows: readonly SimReadRow[], kind: 'species' | 'slot', name: string): boolean {
  return rows.some(row => row.target.kind === kind && (row.target.kind === 'species' ? row.target.species : row.target.slot) === name);
}

interface Carried { seed: number; readonly values: Record<string, number> }
const SavedSchema = v.strictObject({ version: v.literal(1), strikes: v.number(),
  carries: v.array(v.strictObject({ id: v.string(), seed: v.number(), values: v.record(v.string(), v.number()) })) });
type Saved = v.InferOutput<typeof SavedSchema>;

/** One sim read on one host: steps on its own staggered ticks of the sim clock and saves its carries. */
export class SimRead {
  private readonly row: SimReadRow;
  private readonly host: SimHost;
  private readonly program: ReturnProjectionV2;
  private readonly divisor: number;
  private readonly phase: number;
  private readonly carries = new Map<string, Carried>();
  private strikes = 0;
  constructor(row: SimReadRow, host: SimHost) {
    this.row = row; this.host = host;
    this.program = new ReturnProjectionV2(row.projection, host.scope);
    this.divisor = SIM_HZ / row.tick; this.phase = scriptOrdinalV2(row.id) % this.divisor;
  }
  get disabled(): boolean { return this.strikes >= SCRIPT_STRIKES; }
  /** Run if `tick` is one of this read's. */
  step(tick: number): void {
    if (this.disabled || tick % this.divisor !== this.phase) return;
    const dt = this.divisor / SIM_HZ, { target } = this.row;
    if (target.kind === 'slot') { const slot = slots.get(this.host)?.get(target.slot); if (slot !== undefined) this.slot(slot, dt); return; }
    // a declared body names its species; a native one (a slot's statue) has none, and its kind is the species it reads as
    const bodies = [...this.host.entities.values()].filter(body => (body.species === '' ? body.kind : body.species) === target.species)
      .sort((a, b) => a.entityId < b.entityId ? -1 : a.entityId > b.entityId ? 1 : 0).slice(0, target.count);
    const present = new Set(bodies.map(body => body.entityId));
    for (const id of this.carries.keys()) if (!present.has(id)) this.carries.delete(id);
    for (const body of bodies) {
      const carried = this.carried(body.entityId, body.seed), at = body.position;
      const observed: Record<string, number> = { dt, alive: Number(body.alive), x: at.x, y: at.y, z: at.z, yaw: body.yaw, seed: body.seed, scale: body.scale, attackPhase: body.attackPhase };
      for (const field of this.row.projection.fields) {
        if (field === 'ground') observed[field] = this.host.groundHeightAt(at.x, at.z);
        else if (field.startsWith('mem:')) { const value = body.mem[field.slice(4)]; if (value !== undefined && Number.isFinite(value)) observed[field] = value; }
        else if (field.startsWith('has:')) observed[field] = Number(Number.isFinite(body.mem[field.slice(4)]));
        else if (field.startsWith('carry:')) observed[field] = carried.values[field.slice(6)] ?? 0;
      }
      const out = this.project(observed); if (out === null) return;
      const lift = out['yOffset']; if (lift !== undefined && Number.isFinite(lift)) body.yOffset = lift;
      this.keep(carried, out);
    }
  }
  private slot(slot: SimReadSlot, dt: number): void {
    const carried = this.carried('slot', 0), observed: Record<string, number> = { dt };
    for (const field of this.row.projection.fields) {
      if (field.startsWith('source:')) observed[field] = slot.source(field.slice('source:'.length));
      else if (field.startsWith('carry:')) observed[field] = carried.values[field.slice(6)] ?? 0;
    }
    const out = this.project(observed); if (out === null) return;
    for (const channel of this.row.projection.channels) {
      const value = out[channel];
      if (channel.startsWith('cell:') && value !== undefined && Number.isFinite(value)) slot.cell(channel.slice('cell:'.length)).value = value;
    }
    this.keep(carried, out);
  }
  private carried(id: string, seed: number): Carried {
    let carried = this.carries.get(id);
    if (carried === undefined || carried.seed !== seed) { carried = { seed, values: Object.fromEntries(this.row.carry.map(name => [name, 0])) }; this.carries.set(id, carried); }
    return carried;
  }
  private keep(carried: Carried, out: Readonly<Record<string, number>>): void {
    for (const name of this.row.carry) { const value = out[`carry:${name}`]; if (value !== undefined && Number.isFinite(value)) carried.values[name] = value; }
  }
  /** One request; a refusal is a strike and the sim keeps what it had. */
  private project(observed: Readonly<Record<string, number>>): Readonly<Record<string, number>> | null {
    try { return this.program.project(SIGNAL, observed); } catch { this.strikes++; return null; }
  }
  snapshot(): string {
    const saved: Saved = { version: 1, strikes: this.strikes, carries: [...this.carries].map(([id, carried]) => ({ id, seed: carried.seed, values: { ...carried.values } })) };
    return JSON.stringify(saved);
  }
  restore(value: unknown): void {
    if (typeof value !== 'string') throw new Error('A sim read continuation is a string');
    const saved: Saved = v.parse(SavedSchema, JSON.parse(value));
    this.carries.clear(); this.strikes = Math.min(SCRIPT_STRIKES, Math.max(0, Math.trunc(saved.strikes)));
    for (const row of saved.carries) {
      const values = Object.fromEntries(this.row.carry.map(name => [name, Number.isFinite(row.values[name]) ? row.values[name] ?? 0 : 0]));
      this.carries.set(row.id, { seed: row.seed, values });
    }
  }
}

const installed = new WeakMap<SimHost, readonly SimReadRow[]>();
/** Whether `host` runs a sim read over this species or slot: the native owner that ran a view module on the server for it
 *  then runs none (H18). */
export function simReadsCover(host: SimHost, kind: 'species' | 'slot', name: string): boolean { return simReadCovers(installed.get(host) ?? [], kind, name); }

/** A world's `sim/reads` rows: its sections' (a worker's transport), else its product's if it lists them. Engine reads the
 *  section by name until it takes the format release that lists it among the headless sections. */
export function simReadsSection(sections: ReadonlyMap<string, unknown> | undefined, product?: { readonly has: (name: never) => boolean; readonly section: (name: never) => unknown }): unknown {
  const carried = sections?.get('sim/reads');
  if (carried !== undefined || product === undefined) return carried;
  return product.has('sim/reads' as never) ? product.section('sim/reads' as never) : undefined;
}

/** Install every sim read of a product's `sim/reads` section on `host`, each a saved step after the bodies move. */
export function installSimReads(host: SimHost, section: unknown): readonly SimRead[] {
  const rows = simReadRows(section);
  if (rows.length > 0) installed.set(host, rows);
  return rows.map(row => {
    const read = new SimRead(row, host);
    // joined: a save from before its world installed this read (a released save, before H18) still restores; the read starts empty
    host.onStep(`sim-read.${row.id}`, () => { read.step(host.state.tick); }, { snapshot: () => read.snapshot(), restore: value => { read.restore(value); }, joined: true }, 'afterBodies');
    return read;
  });
}
