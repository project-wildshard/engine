/**
 * G600 L7: a declared view program (client plan `view.program`, format/viewProgram) on its entered world. It admits the
 * module's v2 view contract, lends the program its world (player, camera, registry floors), the entered objects its rows
 * name (entry-owner `object` loans) and the lent looks its channels write, and runs it in its rows' update system, or
 * inline in its owner's update where the owner calls the frame slot it lends (rows `slot`).
 */
import {isJsonData} from '@wildshard/format/json';
import { Color, Vector3, type InstancedMesh, type Object3D } from 'three';
import { DomePuffs } from '@wildshard/engine/fx/groundFx';
import { admitScriptV2 } from '@wildshard/format/scriptAdmissionV2';
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import { viewProgram, type ViewProgram, type ViewSlots, type ViewTell } from '@wildshard/engine/script/viewProgram';
import { prepareViewMemory } from '@wildshard/engine/script/viewLane';
import { terrainHeight } from '@wildshard/engine/world/terrainHeight';
import { speciesViewSlots } from '../population/speciesViewSlots';
import type { Scope } from '@wildshard/engine/app/scope';
import { pageViewArray, pageViewValues } from './viewPageValues';
import type { ShardContext } from '../shard/context';
import { entryOwner, presentEntryOwner } from '../../../shared/game/shardfile/entryOwners';
import { setLentParam } from './lentLooks';
import { TIMED_HARVEST_SYSTEM } from '../population/timedHarvestBook';
import { attachedScenePart } from './worldScenes';

const lentSlots = new WeakMap<Scope, Map<string, ViewSlots>>(), lentValues = new WeakMap<Scope, Map<string, (field: string) => number>>();
const lentCells = new WeakMap<Scope, Map<string, { value: number }>>(), lentTells = new WeakMap<Scope, Map<string, ViewTell>>();
const lentArrays = new WeakMap<Scope, Map<string, () => ArrayLike<number>>>(), lentDraws = new WeakMap<Scope, Map<string, InstancedMesh>>();
/** an owner's inline frame slot: the program its rows install there (built once the owner lends it) */
interface FrameSlot { build: (() => ViewProgram | null) | null; program: ViewProgram | null }
const lentFrames = new WeakMap<Scope, Map<string, FrameSlot>>(), installedFrames = new WeakMap<Scope, Map<string, () => ViewProgram | null>>();
/** One lender book a scope: lend `value` as `id` for the scope's life (refused twice or once the scope is leaving). */
function lend<T>(books: WeakMap<Scope, Map<string, T>>, scope: Scope, id: string, value: T, what: string): void {
  let book = books.get(scope); if (book === undefined) { book = new Map(); books.set(scope, book); }
  if (book.has(id) || scope.disposed || scope.disposing) throw new Error(`View ${what} cannot be lent: ${id}`);
  const held = book; held.set(id, value); scope.onDispose(() => { held.delete(id); });
}
/** Check an owner's complete values/draw/frame inventory before lending any
 * resources. This neither allocates a program nor reserves a loan. */
export function preflightViewLends(scope:Scope,rows:{readonly values?:readonly string[];readonly draws?:readonly string[];readonly frames?:readonly string[]}):void{
  if(!isJsonData(rows)||Object.keys(rows).some(key=>key!=='values'&&key!=='draws'&&key!=='frames'))throw new Error('View inventory requires plain JSON rows');
  if(scope.disposed||scope.disposing)throw new Error('View lender scope has ended');
  for(const [kind,book]of [['values',lentValues],['draws',lentDraws],['frames',lentFrames]] as const){
    const ids=rows[kind]??[];
    if(new Set(ids).size!==ids.length||ids.some(id=>!/^[A-Za-z][A-Za-z0-9_.:-]{0,255}$/u.test(id)||book.get(scope)?.has(id)===true))throw new Error(`Conflicting view ${kind} loans`);
  }
}
/** An owner lends a numeric snapshot (named finite fields, read once a frame and never written back) to its scope's view programs. */
export function lendViewValues(scope: Scope, source: string, read: (field: string) => number): void { lend(lentValues, scope, source, read, 'values'); }
/** An owner lends its inline frame slot, after the values, cells and tells the slot's program samples and writes: the
 * program builds now (or when it installs, if later) and runs only where the owner calls `frame` in its own update;
 * `frame` says whether the module ran (false before it builds, or on a frame its lane's rate skips). */
export function lendViewFrame(scope: Scope, id: string): { frame: (dt: number, time: number) => boolean } {
  const slot: FrameSlot = { build: installedFrames.get(scope)?.get(id) ?? null, program: null };
  lend(lentFrames, scope, id, slot, 'frame'); slot.program = slot.build?.() ?? null;
  return { frame: (dt, time) => scope.disposed||scope.disposing?false:slot.program?.frame(dt, time) ?? false };
}
/** An owner lends a numeric array its scope's view programs read whole once a frame (`arrays` rows), never written back. */
export function lendViewArray(scope: Scope, id: string, read: () => ArrayLike<number>): void { lend(lentArrays, scope, id, read, 'array'); }
/** An owner lends an instanced draw its scope's view programs write in bulk (`batches` rows: its count, matrices, attribute). */
export function lendViewDraw(scope: Scope, id: string, draw: InstancedMesh): void { lend(lentDraws, scope, id, draw, 'draw'); }
/** The instanced draw a view program's `batches` row names: one an owner lent (`lendViewDraw`), else the posed draw of an
 *  ambient flock the scope's world assembly published (its `ambient-flock` stage id), so a shard's own view module moves
 *  the flock's copies and poses (HOST-AUDIT HA16). */
export function viewDraw(scope: Scope, id: string): InstancedMesh {
  const draw = lentDraws.get(scope)?.get(id) ?? presentEntryOwner(scope, 'ambient-draw', id)?.mesh;
  if (draw === undefined) throw new Error(`View draw ${id} is not lent`);
  return draw;
}
/** An owner lends a numeric cell its scope's view programs write (`cell` channels); it reads the cell after their frame. */
export function lendViewCell(scope: Scope, id: string, cell: { value: number }): void { lend(lentCells, scope, id, cell, 'cell'); }
/** An owner lends a ground tell its scope's view programs draw (`tell` channels). */
export function lendViewTell(scope: Scope, id: string, tell: ViewTell): void { lend(lentTells, scope, id, tell, 'tell'); }

/** HOST-AUDIT HA16 (format 0.105): a program's own posed draws (`draws`: a posed library's instanced draw of `capacity`
 *  copies, none drawn until a frame writes them), loaded, added to the scene and lent to the scope's view programs under
 *  their ids before the program builds; a draw leaves the scene with the scope. Read off the rows, so it reads on either pin. */
export async function installViewDraws(ctx: ShardContext, rows: object): Promise<void> {
  const draws: unknown = Reflect.get(rows, 'draws');
  if (draws === undefined) return;
  if (!Array.isArray(draws) || draws.length > 8) throw new Error('Invalid view draws');
  const world = ctx.game.runtime?.world;
  if (world === undefined || world === null) throw new Error('View draws require their entered world');
  const live = (): void => { if (ctx.scope.disposed || ctx.scope.disposing) throw new Error('View draw owner has ended'); };
  const rowsOf = draws.map((entry: unknown) => {
    const id: unknown = typeof entry === 'object' && entry !== null ? Reflect.get(entry, 'id') : undefined;
    const library: unknown = typeof entry === 'object' && entry !== null ? Reflect.get(entry, 'library') : undefined;
    const capacity: unknown = typeof entry === 'object' && entry !== null ? Reflect.get(entry, 'capacity') : undefined;
    if (typeof id !== 'string' || typeof library !== 'string' || typeof capacity !== 'number' || !Number.isInteger(capacity) || capacity < 1 || capacity > 4096) throw new Error('Invalid view draw');
    return { id, library, capacity };
  });
  preflightViewLends(ctx.scope, { draws: rowsOf.map(row => row.id) });
  const { PosedDraw } = await import('../looks/posedInstances'); live();
  for (const row of rowsOf) {
    const posed = await PosedDraw.library(ctx.product, row.library); live();
    await posed.preload(); live();
    const draw = posed.draw(row.capacity), mesh = draw.mesh;
    mesh.count = 0; world.game.scene.add(mesh);
    ctx.scope.onDispose(() => { mesh.removeFromParent(); });
    lendViewDraw(ctx.scope, row.id, mesh);
  }
}

/** HOST-AUDIT HA19 (Wave 2, format 0.110): a program's own puff pools (`puffs`: each `count` dome spheres in `color`, the
 *  engine's dome effect, hidden), added to the scene for the scope's life and lent to the program's channels and
 *  transforms as objects `<id>.<n>` (n from 0): its module moves and scales each (an `object` transform), shows it
 *  (`visible`) and writes its `uAlpha` and `uTime` uniforms, as the engine's own puff pool does. Read off the rows. */
export function installViewPuffs(ctx: ShardContext, rows: object, parent: Object3D): ReadonlyMap<string, Object3D> {
  const puffs: unknown = Reflect.get(rows, 'puffs'), objects = new Map<string, Object3D>();
  if (puffs === undefined) return objects;
  if (!Array.isArray(puffs) || puffs.length > 8) throw new Error('Invalid view puffs');
  for (const entry of puffs) {
    const id: unknown = typeof entry === 'object' && entry !== null ? Reflect.get(entry, 'id') : undefined;
    const color: unknown = typeof entry === 'object' && entry !== null ? Reflect.get(entry, 'color') : undefined;
    const count: unknown = typeof entry === 'object' && entry !== null ? Reflect.get(entry, 'count') : undefined;
    if (typeof id !== 'string' || typeof count !== 'number' || !Array.isArray(color) || color.length !== 3
      || !color.every((value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0)) throw new Error('Invalid view puff pool');
    const [r, g, b] = color as [number, number, number], pool = ctx.scope.own(new DomePuffs(parent, new Color(r, g, b), count));
    for (const [n, mesh] of pool.meshes.entries()) {
      const name = `${id}.${String(n)}`;
      if (objects.has(name)) throw new Error(`View puff ${name} named twice`);
      objects.set(name, mesh);
    }
  }
  return objects;
}

export function installViewProgram(ctx: ShardContext, row: Extract<ClientFeatureRow, { kind: 'view.program' }>, module: Uint8Array): void {
  const world = ctx.game.runtime?.world;
  if (world === undefined || world === null) throw new Error('View program requires its entered world');
  const puffs = installViewPuffs(ctx, row.rows, world.game.scene);
  const bytes = Uint8Array.from(module);
  admitScriptV2(bytes, { lane: 'view', ioBytes: row.rows.budget.ioBytes });
  const { system, slot } = row.rows;
  if (slot !== undefined && (ctx.scope.disposed || ctx.scope.disposing || installedFrames.get(ctx.scope)?.has(slot) === true))
    throw new Error(`View frame program cannot be lent: ${slot}`);
  // Feature admission already yields between rows. Reserve a slot's fresh
  // memory here instead of allocating several when its native owner binds.
  const preparedMemory = slot !== undefined && !lentFrames.get(ctx.scope)?.has(slot)
    ? prepareViewMemory(bytes, row.rows.budget.pages, ctx.scope) : undefined;
  // a pool group `species:<kind>` is every live actor of that kind (game/population/speciesViewSlots), one lender per group
  const species = new Map<string, ViewSlots>();
  const speciesPool = (group: string): ViewSlots | null => {
    if (!group.startsWith('species:')) return null;
    let slots = species.get(group);
    if (slots === undefined) {
      const count = row.rows.pools.find(pool => pool.group === group)?.count ?? 64;
      slots = speciesViewSlots(() => ctx.game.runtime?.play?.animals.animals ?? null, group.slice('species:'.length), count, terrainHeight);
      species.set(group, slots);
    }
    return slots;
  };
  const soundAt = new Vector3();
  const build = (): ViewProgram | null => viewProgram(bytes, row.rows, { scope: ctx.scope, player: world.player, camera: world.game.camera,
    ...(preparedMemory === undefined ? {} : { preparedMemory }),
    floor: piece => { const found = world.registry.get(piece); return found === undefined ? null : (x, z) => found.floor?.(x, z); },
    slots: group => lentSlots.get(ctx.scope)?.get(group) ?? speciesPool(group), values: source => lentValues.get(ctx.scope)?.get(source) ?? pageViewValues(ctx, source), object: id => puffs.get(id) ?? presentEntryOwner(ctx.scope, 'object', id) ?? attachedScenePart(ctx.product, id) ?? entryOwner(ctx.scope, 'object', id),
    cell: id => { const cell = lentCells.get(ctx.scope)?.get(id); if (cell === undefined) throw new Error(`View cell ${id} is not lent`); return cell; },
    tell: id => { const tell = lentTells.get(ctx.scope)?.get(id); if (tell === undefined) throw new Error(`View tell ${id} is not lent`); return tell; },
    array: id => { const read = lentArrays.get(ctx.scope)?.get(id) ?? pageViewArray(ctx.scope, id, row.rows.arrays?.find(entry => entry.id === id)?.length ?? 0); if (read === undefined || read === null) throw new Error(`View array ${id} is not lent`); return read; },
    draw: id => viewDraw(ctx.scope, id), look: (look, param, value) => { setLentParam(look, param, value); },
    // HOST-AUDIT HA16: a view sound plays its cue as every cue row does, through the shard's audio cues (one the page
    // cannot play is silent)
    sound: (cue, x, y, z, gain, placed) => { ctx.app.audio?.cue(cue, placed ? { point: soundAt.set(x, y, z), gain } : { gain }); } });
  if (slot !== undefined) {
    lend(installedFrames, ctx.scope, slot, build, 'frame program');
    const lent = lentFrames.get(ctx.scope)?.get(slot); if (lent !== undefined) { lent.build = build; lent.program = build(); }
    return;
  }
  const program = build();
  if (program === null || system === undefined) return;
  // HOST-AUDIT HA16: a program samples the page's timed harvest after the hold has stepped this frame
  ctx.system({ id: system, phase: 'update', after: [TIMED_HARVEST_SYSTEM], before: [...row.rows.before], run: (dt, time) => { program.frame(dt, time); } });
}
