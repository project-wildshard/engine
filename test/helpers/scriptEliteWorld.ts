// oxlint-disable-next-line import/no-nodejs-modules -- the physics module is the repository's own file
import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { loadRapier, type Rapier } from '../../src/shared/engine/physics/rapier';
import { snapshotSimHostBytes, serializeSimSnapshot } from '../../src/shared/engine/sim/snapshot';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../../src/server/host/headlessRuntime';
import { nativeEliteFeatureOf } from '../../src/server/game/quest/eliteFeature';
import { eliteFeatureOf, parseEliteFeature } from '@wildshard/format/eliteFeature';
import { lendScriptEliteBrain } from '../../src/server/game/elites/scriptEliteBrain';
import type { BrainProgram } from '../../src/server/engine/ai/encounterBrain';
import type { HeadlessCommand } from '../../src/shared/host/tickProtocol';
import type { SimHost } from '@wildshard/engine/sim';
import type { Brain } from '@wildshard/format/encounterBrain';
import { productAt, uncampedCreatures, zoneProduct, zoneRoom } from '../fixtures/campPort';
import { lawBrain, type LawRows } from './scriptEliteLaws';

/**
 * HOST-AUDIT HA18 (lane pine-elites): one of Pine Hollow's elite fights played in two rooms of the pinned product, its
 * own and a lent law's, tick for tick: the fight's calls (its state slots and staged commands), every body of the
 * fight, the lead's place and health, the blows. Saves are stood mid-fight under the law: the product room's and the
 * law's. Pine r39 (`elites` on) ships no per-elite guest: its own room runs the `pine.elites` fold, its elites home's
 * brains. The fold-product test still plays an old build's guest room against an on build's (`products`).
 */
type Product = Awaited<ReturnType<typeof zoneProduct>>;
let pinned: Product | undefined;
const pine = async (): Promise<Product> => { pinned ??= await zoneProduct('pine-hollow'); return pinned; };
/** Every Pine elite's numbers, from the pinned product. */
export async function pineEliteParams(): Promise<(id: string) => Readonly<Record<string, number>>> { const product = await pine(); return id => paramsOf(product, id); }

/** A room of the pin, its elite `id` fighting by `law` when one is given, stood from `snapshot` when one is given. */
async function room(id: string, law: EliteLaw | undefined,
  snapshot?: string, built?: Product): Promise<NativeHeadlessResident> {
  const product = built ?? await pine();
  if (law === undefined && snapshot === undefined) return zoneRoom(product);
  const unlend = law === undefined ? () => undefined : lendScriptEliteBrain(id, host => ({ brain: law.brain?.(id) ?? lawBrain(law.rows, `pine.elites.${id}`), program: law.program(paramsOf(product, id), host) }));
  try {
    if (snapshot === undefined) return await zoneRoom(product);
    rapier ??= await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
    return await createNativeHeadlessResident({ shard: product.product.shardfile, assets: product.assets, rapier, product: product.product }, snapshot, { room: true });
  } finally { unlend(); }
}
let rapier: Rapier | undefined;
/** A law lent to an elite: its rows, its program on the fight's host, and its brain row when it is not the rows' own (the
 *  AS fold's, which shares one module). */
export interface EliteLaw { readonly rows: LawRows; readonly program: (params: Readonly<Record<string, number>>, host: SimHost) => BrainProgram;
  readonly brain?: (id: string) => Brain }
/** The elite's numbers: its fight's program params in the shard's elites home (Pine r39, `elites` on, HA18), else (an
 *  older build) its guest's spawn-script row. */
export function paramsOf(product: Product, id: string): Readonly<Record<string, number>> {
  const home = eliteFeatureOf(product.product.shardfile), fight = home === undefined ? undefined : parseEliteFeature(home).fights.find(row => row.def.id === id);
  if (fight !== undefined) return fight.program.script.params;
  const rows = (product.product.has('actors/spawn-scripts') ? product.product.section('actors/spawn-scripts') : []) as readonly { readonly step: string; readonly script: { readonly params: Readonly<Record<string, number>> } }[];
  const row = rows.find(entry => entry.step === `pine.elite.${id}`);
  if (row === undefined) throw new Error(`No Pine elite ${id}`);
  return row.script.params;
}

/** What a tick leaves: the fight's call (slots, staged commands), its bodies, the lead, and what landed. */
function observe(live: NativeHeadlessResident, id: string, events: string[], bodies: readonly string[]): unknown {
  const { host } = live, script = nativeEliteFeatureOf(host)?.scripts.find(row => row.def.id === id);
  if (script === undefined) throw new Error(`No elite ${id}`);
  const decision = script.program.host.snapshot(), lead = [...host.players.values()][0];
  // every body of the fight (the Bull's rivals too): where it stands, its life and its health
  const others = bodies.slice(1).map(name => { const body = host.entities.get(name); return body === undefined ? null : [body.position.toArray(), body.alive, body.hp]; });
  return { tick: host.state.tick, slots: decision.bindings.map(row => row.slots), staged: decision.staged.map(row => row.commands), animal: script.animal?.snapshot(),
    others, brain: script.brainState, feet: lead?.position.toArray(), health: lead?.health.snapshot(), events: events.splice(0) };
}
function listen(live: NativeHeadlessResident): string[] {
  const events: string[] = [];
  live.host.events.on('damage.dealt', ({ req, killed }) => { events.push(`blow ${req.source === 'env' ? 'env' : String(req.source.id)} ${String(req.amount)}${killed ? ' killed' : ''}`); }, live.host.scope);
  return events;
}
/** Stand the lead `offset` metres east of the elite's body. */
function standBy(live: NativeHeadlessResident, body: string, offset: number): void {
  const at = live.host.entities.get(body), lead = [...live.host.players.values()][0];
  if (at === undefined || lead === undefined) throw new Error(`Missing ${body}`);
  lead.resetPose({ x: at.position.x + offset, y: live.host.groundHeightAt(at.position.x + offset, at.position.z) + 0.2, z: at.position.z }, 0);
}

/** A play: the lead stood `offset` off for `ticks` (each tick's commands from `tape`), saves taken at `saves`. */
export interface ElitePlay { readonly id: string; readonly offset: number; readonly ticks: number; readonly saves: readonly number[]; readonly stood: number;
  readonly tape?: (tick: number) => HeadlessCommand[]; readonly blows: number;
  /** every this many ticks the lead stands `offset` off the body again (a chase) */
  readonly chase?: number;
  /** the law's modes (its `mode` slot) the play must pass through */
  readonly modes?: readonly number[];
  /** the modes the fight's other bodies (the Bull's rivals) must pass through */
  readonly rivalModes?: readonly number[];
  /** what each room stands before the play (and each restored room): the day's clock, a step hook */
  readonly setup?: (live: NativeHeadlessResident, body: string) => void }

/** A built Pine folder as a room's product (the pin's own read, `zoneProduct`, over any folder). */
export async function folderProduct(directory: string): Promise<Product> { return productAt(directory); }
/** The play in the product's own room and the law's, tick for tick (with `products`, the old build's room and the new
 *  build's, `law` undefined: the product's own brain); each save (the product room's, then the law's) stood under the
 *  law and played `stood` ticks beside its source. */
export async function playBoth(play: ElitePlay, law: EliteLaw | undefined, products?: { readonly old: Product; readonly brain: Product }): Promise<void> {
  const product = products?.brain ?? await pine();
  const bodies = uncampedCreatures(product.product.shardfile).spawns.filter(row => row.group === `pine.elite.${play.id}`).map(row => row.id), [body] = bodies;
  if (body === undefined) throw new Error(`No body for ${play.id}`);
  const old = await room(play.id, undefined, undefined, products?.old), brain = await room(play.id, law, undefined, products?.brain);
  const heard = [listen(old), listen(brain)] as const;
  standBy(old, body, play.offset); standBy(brain, body, play.offset);
  play.setup?.(old, body); play.setup?.(brain, body);
  const modes = new Set<unknown>(), rivalModes = new Set<unknown>();
  let blows = 0, restored: { live: NativeHeadlessResident; source: NativeHeadlessResident; heard: string[]; until: number } | undefined;
  try {
    for (let tick = 0; tick < play.ticks; tick++) {
      const commands = play.tape?.(tick) ?? [];
      if (play.chase !== undefined && tick > 0 && tick % play.chase === 0) for (const live of [old, brain, ...(restored === undefined ? [] : [restored.live])]) standBy(live, body, play.offset);
      old.step([...commands]); brain.step([...commands]);
      const a = observe(old, play.id, heard[0], bodies), b = observe(brain, play.id, heard[1], bodies);
      const slots = (a as { slots: readonly (Readonly<Record<string, unknown>> | undefined)[] }).slots;
      blows += (a as { events: string[] }).events.length; modes.add(slots[0]?.['mode']);
      for (const rival of slots.slice(1)) rivalModes.add(rival?.['mode']);
      expect(b, `${play.id} tick ${String(tick)}`).toEqual(a);
      if (restored !== undefined) {
        restored.live.step([...commands]);
        expect(observe(restored.live, play.id, restored.heard, bodies), `${play.id} restored, tick ${String(tick)}`).toEqual(a);
        if (tick >= restored.until) { restored.live.dispose(); restored = undefined; }
      }
      const save = play.saves.indexOf(tick);
      if (save >= 0 && restored === undefined) {
        // the even saves are the product room's (with `products`, an old build's guest save), the odd ones the law's
        const source = save % 2 === 0 ? old : brain, live = await room(play.id, law, serializeSimSnapshot(snapshotSimHostBytes(source.host)), products?.brain);
        play.setup?.(live, body);
        restored = { live, source, heard: listen(live), until: tick + play.stood };
      }
    }
    expect(blows, `${play.id} fights`).toBeGreaterThanOrEqual(play.blows);
    for (const mode of play.modes ?? []) expect(modes.has(mode), `${play.id} passes mode ${String(mode)}`).toBe(true);
    for (const mode of play.rivalModes ?? []) expect(rivalModes.has(mode), `${play.id}'s rivals pass mode ${String(mode)}`).toBe(true);
  } finally { restored?.live.dispose(); old.dispose(); brain.dispose(); }
}
