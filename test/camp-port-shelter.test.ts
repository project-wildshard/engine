import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import { leadPlayer } from '@wildshard/engine/sim/leadPlayer';
import { actRoutes } from '@wildshard/engine/sim/actRoutes';
import type { Camp } from '@wildshard/format/population';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { declaresCamps } from '../src/shared/game/shardfile/creatureCamps';
import type { SimHost } from '../src/server/engine/sim';
import { readAssemblyInput } from '../src/server/game/shardfile/nativeAssemblyInput';
import { campShelterGoal } from '../src/server/game/shardfile/campShelter';
import { campGoal } from '../src/server/game/shardfile/campGoals';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
import type { NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import { campedCreatures, zoneProduct, zoneRoom, type ScriptSpecies } from './fixtures/campPort';
import { loadScaledMs } from './fixtures/loadBudget';

// HOST-AUDIT HA15 (Z for the first camp zone): the zone's rain shelter on camps, against its old herd shelter
// (`population.shelter`, the shard's WASM program over herds). Both give a herd's brains a wander goal and never steer:
// through the rain the herd walks in under a big tree, a sheltering body's brain still answers a blow, and after the
// rain the herd walks home. The port declares, per deer, elk and boar camp, the old rows as camp fields: the rain band
// (`wet`), the reach, the spread (`spotR`), and a `world/tags` point on every big tree (`bigTree` and up). What stays
// the old program's own tuning (which tree, when to let go, the home hold) is not a camp field: see the journal.
// Once the pinned product is the port itself (it declares camps), the camped room plays its own shardfile as shipped,
// never this file's conversion, so the test cannot drift from the real port; there is then no old product to stand, and
// the bars are the old program's own numbers (2026-12-10: 1.8 to 4.2 m off a trunk, a struck deer 6.4 m in 3 s).

const ZONE = 'pine-hollow';
/** the herd the old proof watched (mid-forest, its big pines in reach), and where the player waits, out of its sight */
const HERD = 'pine.herd.29', PLAYER = [12, 57] as const;
interface ShelterLook { readonly kinds: readonly string[]; readonly bigTree: number; readonly reach: number; readonly spotR: number; readonly wet: number }
type Tree = readonly [x: number, z: number, radius: number, height: number, cover: number];
type Room = NativeHeadlessResident;
interface World { readonly old: Room | undefined; readonly camped: Room; readonly trees: readonly Tree[]; readonly herd: readonly string[]; readonly home: { x: number; z: number }; readonly shard: Pick<Shardfile, 'creatures'> }

/** The herd's places: its rows in the old product, its camp's points in the port. */
function herdPlaces(shard: Shardfile): { id: string; at: readonly number[] }[] {
  const camp = shard.creatures.camps?.find(row => row.id === HERD);
  if (camp !== undefined) return (camp.points ?? []).map((point, index) => ({ id: point.id ?? `${HERD}.${String(index + 1)}`, at: point.at }));
  return shard.creatures.spawns.filter(row => row.group === HERD).map(row => ({ id: row.id, at: row.at }));
}

async function rooms(): Promise<World> {
  const shipped = await zoneProduct(ZONE), product = shipped.product;
  const rows = herdPlaces(product.shardfile);
  const home = { x: rows.reduce((sum, row) => sum + (row.at[0] ?? 0), 0) / rows.length, z: rows.reduce((sum, row) => sum + (row.at[2] ?? 0), 0) / rows.length };
  // the real port, once pinned (Pine r25): its own camps, shelters and tagged trees, as shipped; its big trees are the
  // `world/tags` points its shelter names (the old shelter file is gone with the old host)
  if (declaresCamps(product.shardfile)) {
    const tags = (product as unknown as { section: (name: string) => unknown }).section('world/tags') as { points: { at: readonly number[]; tags: readonly string[] }[] };
    const trees = tags.points.filter(point => point.tags.includes('crown')).map((point): Tree => [point.at[0] ?? 0, point.at[2] ?? 0, 0, 0, 0]);
    expect(trees.length, 'the port tags its big trees').toBeGreaterThan(0);
    return { old: undefined, camped: await zoneRoom(shipped), trees, herd: rows.map(row => row.id), home, shard: product.shardfile };
  }
  const { look } = await product.json('actors/shelter.json') as { look: ShelterLook };
  const world = (product as unknown as { section: (name: string) => unknown }).section('server/world') as { bake: { owners: Parameters<typeof readAssemblyInput>[1] } };
  const trees = (await readAssemblyInput<{ shelterTrees: readonly Tree[] }>(product, world.bake.owners)).shelterTrees.filter(tree => tree[3] >= look.bigTree);
  const kinds = new Map(product.shardfile.rows.species.map(row => [row.id, row.kind]));
  const scripts = (product.has('actors/spawn-scripts') ? product.section('actors/spawn-scripts') : []) as readonly ScriptSpecies[];
  const ported = await zoneProduct(ZONE, shard => {
    const creatures = campedCreatures(shard, new Set(), scripts);
    // the shard lane's port: each sheltering kind's camp takes the old rows as its shelter
    const camps = (creatures.camps ?? []).map((camp): Camp => look.kinds.includes(kinds.get(camp.species) ?? '')
      ? { ...camp, shelter: { weather: [{ channel: 'rain', min: look.wet }], tags: ['crown'], reach: look.reach, spread: look.spotR } } : camp);
    return { ...creatures, camps };
  });
  // and a `world/tags` point on each big tree (the old program's `bigTree` filter, as the lane writes it)
  const sections = outputDescriptor(ported.product.shardfile)?.sections as Map<string, unknown> | undefined;
  if (sections === undefined) throw new Error('Missing ported sections');
  const own = sections.get('world/tags') as { tags?: unknown[]; points?: unknown[] } | undefined;
  sections.set('world/tags', { ...own, tags: [...own?.tags ?? [], { id: 'crown', meaning: 'under a big tree, out of the rain' }],
    points: [...own?.points ?? [], ...trees.map(([x, z], index) => ({ id: `tree.${String(index)}`, at: [x, 0, z], tags: ['crown'] }))] });
  return { old: await zoneRoom(shipped), camped: await zoneRoom(ported), trees, herd: rows.map(row => row.id), home, shard: ported.product.shardfile };
}

/** The wander goal the camped room gives a body, as its brains read it (`layerHunts`): a decision row's camp goal (Pine
 *  r25's rain shelter is its `camp.goal` script) or the declared camp shelter's. */
const goalOf = (w: World, id: string) => campGoal(w.camped.host, w.shard, id) ?? campShelterGoal(w.camped.host, id);

function weather(host: SimHost, mode: 'rain' | 'clear'): void {
  const climate = actRoutes(host).climate; if (climate === undefined || climate === null) throw new Error('No climate route');
  climate({ op: 'mode', name: mode, at: -1 });
}
function hold(host: SimHost): void {
  const player = leadPlayer(host), [x, z] = PLAYER;
  player.position.set(x, host.groundHeightAt(x, z), z); player.velocity.set(0, 0, 0); player.impulse.set(0, 0, 0);
  player.health.attributes.health = player.health.attributes.maxHealth;
}
const step = (room: Room, n: number): void => { for (let i = 0; i < n; i++) { hold(room.host); room.step([]); } };
const at = (room: Room, id: string): { x: number; z: number; state: string } => {
  const body = room.host.entities.get(id); if (body === undefined) throw new Error(`Missing ${id}`);
  return { x: body.position.x, z: body.position.z, state: body.state };
};
const nearestTree = (trees: readonly Tree[], p: { x: number; z: number }): number => Math.min(...trees.map(([x, z]) => Math.hypot(x - p.x, z - p.z)));
/** each member's distance to its nearest big tree, and to the herd's home (the centre of its places) */
function herdAt(w: World, room: Room): { trees: number[]; home: number[] } {
  const bodies = w.herd.map(id => at(room, id));
  return { trees: bodies.map(p => nearestTree(w.trees, p)), home: bodies.map(p => Math.hypot(p.x - w.home.x, p.z - w.home.z)) };
}

test('the camp shelter plays as the old herd shelter: in under a tree through the rain, a blow still heard, home after', async () => {
  const w = await rooms(), both = w.old === undefined ? [w.camped] : [w.old, w.camped];
  const name = (room: Room): string => room === w.old ? 'old' : 'camp';
  try {
    if (w.old !== undefined) expect(w.old.host.adapters.has('pine.rain-shelter'), 'the old room shelters on its program').toBe(true);
    expect(w.camped.host.adapters.has('pine.rain-shelter'), 'a shard of camps stands no herd shelter').toBe(false);
    for (const room of both) weather(room.host, 'rain');
    for (const room of both) step(room, 120 * 60);
    // through the rain every member stands in under a big tree, in both: within the old spot's reach of a trunk
    // (its 2.2 m clearance plus its 3.5 m wander)
    for (const room of both) { const seen = herdAt(w, room).trees; expect(Math.max(...seen), `${name(room)} ${seen.join(' ')}`).toBeLessThan(2.2 + 3.5); }
    expect(goalOf(w, w.herd[0] ?? '')?.r, 'the camp gives the brains a goal of the old spot\'s wander').toBe(3.5);
    // a blow on a sheltering body: its brain answers it in both (it bolts, and the shelter holds no one there)
    for (const room of both) {
      const body = room.host.entities.get(w.herd[0] ?? ''), lead = leadPlayer(room.host); if (body === undefined) throw new Error('Missing member');
      room.host.combat.hit({ source: lead.health, sourceTags: ['actor.player'], target: body.combatActor(), amount: 1, point: body.position.clone(), dir: new Vector3(0, 0, 1) });
      const from = { x: body.position.x, z: body.position.z }, states = new Set<string>();
      for (let i = 0; i < 3 * 60; i++) { step(room, 1); states.add(body.state); }
      expect([...states], name(room)).toContain('flee');
      expect(Math.hypot(body.position.x - from.x, body.position.z - from.z), name(room)).toBeGreaterThan(4);
    }
    // after the rain the herd walks home in both: within the minute every member comes inside the old program's home
    // hold (10 m of home). Where each then wanders is its brain's (the old held it there 90 s: the zone's own rule)
    for (const room of both) weather(room.host, 'clear');
    const nearest = new Map(both.map(room => [room, w.herd.map(() => Infinity)]));
    for (let second = 0; second < 60; second++) {
      for (const room of both) step(room, 60);
      for (const room of both) { const row = nearest.get(room) ?? []; herdAt(w, room).home.forEach((gap, index) => { row[index] = Math.min(row[index] ?? Infinity, gap); }); }
    }
    for (const [room, gaps] of nearest) expect(Math.max(...gaps), `${name(room)} ${gaps.map(gap => gap.toFixed(1)).join(' ')}`).toBeLessThan(10);
    // the camp's goals now are home or none: no body is sent to the tree in the dry
    for (const id of w.herd) {
      const goal = goalOf(w, id);
      expect(goal === null || Math.hypot(goal.x - w.home.x, goal.z - w.home.z) < 1, id).toBe(true);
    }
  } finally { w.old?.dispose(); w.camped.dispose(); }
}, loadScaledMs(240_000));
