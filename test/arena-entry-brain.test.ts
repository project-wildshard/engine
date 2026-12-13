// oxlint-disable-next-line import/no-nodejs-modules -- The product and Rapier are shipped bytes.
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import * as v from 'valibot';
import { beforeAll, expect, test, vi } from 'vitest';
import type { Floor } from '@wildshard/format/encounterBrain';
import { parseBossProfile } from '@wildshard/format/bossProfiles';
import type { SimHost } from '@wildshard/engine/sim';
import { loadRapier, type Rapier } from '../src/shared/engine/physics/rapier';
import { installPortableMath } from '../src/shared/engine/core/portableMath';
import { serializeSimSnapshot, snapshotSimHostBytes } from '../src/shared/engine/sim/snapshot';
import { shardRows } from '../src/shared/engine/sim/shardRows';
import { arenaEntryBrain, arenaEntryOf, type ArenaEntryBrain, type ArenaEntryFight, type ArenaEntryRow } from '../src/server/game/boss/arenaRoomEntry';
import type { PhasedBossRow } from '../src/server/game/boss/bossPhase';
import { ArenaFightPageSchema, ArenaRoomSchema } from '../src/shared/game/boss/arenaRoomRows';
import { ReturnProgram } from '../src/shared/game/population/returnProgram';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import { builtFolder } from '../src/test/game/builtFolder';
import { phasedLawBrain } from './helpers/phasedLawBrain';
import { folded, goldenKingModule } from './helpers/goldenKingModule';

// HOST-AUDIT HA18 step 5c: the King's room on Nalati's built product, a room's world as a server stands it, run by the
// room's own fight and by the brain encounter (his law as Nalati's AssemblyScript module, the room's sand as the brain's
// floor). Nalati ships no brain row yet (behind its `king` switch), so the product's row lookup (`arenaEntryBrain`) is
// the one thing faked: it hands the room entry the brain the switch will ship. The two worlds take the same players and
// blows and must stand the same every step: the boss, the King and his adds, every player, the `ai` stream and the
// room's wire, through the intro, the phases and deaths, and on through a save taken mid-fight and restored into a fresh
// world, both ways. Servers step on portable Math, as the module does.
const lookup = vi.hoisted(() => ({ brain: undefined as ArenaEntryBrain | undefined }));
vi.mock('../src/server/game/boss/arenaRoomEntry', async importOriginal => ({ ...await importOriginal<object>(), arenaEntryBrain: () => lookup.brain }));
installPortableMath();
const KING_ORIGIN = { x: -40, y: 140, z: -95 };
let rapier: Rapier;
beforeAll(async () => { rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm')); });

const directory = builtFolder('nalati-grasslands'), product = await loadHeadlessFolder(directory), descriptor = outputDescriptor(product.shardfile);
if (descriptor === undefined) throw new Error('Missing output');
const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
const { hosts } = v.parse(v.object({ hosts: v.array(v.looseObject({ host: v.string() })) }), product.section('server/boss'));
const row = hosts.find(entry => entry.host === 'boss.arena') as unknown as ArenaEntryRow & { readonly file: string };
const input: unknown = await product.json(row.file);
const entry = v.parse(v.object({ room: v.unknown(), encounter: v.object({ page: v.unknown() }) }), input);
const room = v.parse(ArenaRoomSchema, entry.room), page = v.parse(ArenaFightPageSchema, entry.encounter.page), profile = parseBossProfile(page.profile);
if (profile.pattern !== 'arena') throw new Error('The King is an arena fight');
const law0 = phasedLawBrain(profile.fight as PhasedBossRow), law = { ...law0, brain: folded(law0.brain) }, kingModule = await goldenKingModule(law.brain, room.origin);
// the module's bytes ride the product's own asset map, as a product's return-scripts module would
assets.set(kingModule.hash, Uint8Array.from(kingModule.binary));
const { cover, pedestal } = room;
const FLOOR: Floor = { at: [room.origin.x, room.origin.y, room.origin.z], half: room.halfWidth, cells: room.sandCells, material: 'sand', publish: 15, raised: [
  { shape: 'box', at: [cover.x, cover.z], half: [cover.wid / 2 + 0.65, cover.len / 2 + 0.6], height: cover.plinthH },
  { shape: 'box', at: [pedestal.x, pedestal.z], half: [0.8, 0.7], height: 0.18 },
  ...room.beams.map(beam => ({ shape: 'log' as const, from: [beam.a.x, beam.a.z] as [number, number], to: [beam.b.x, beam.b.z] as [number, number], radius: beam.r, sink: 0.02 })),
] };
const BRAIN: ArenaEntryBrain = { brain: law.brain, hazards: law.hazards, floor: FLOOR, program: (host: SimHost): ReturnProgram => {
  ReturnProgram.lendModules(host.scope, assets, [kingModule.moduleRow]); return ReturnProgram.native(host, kingModule.row);
} };

interface World { readonly live: NativeHeadlessResident; readonly fight: ArenaEntryFight }
async function world(brain: boolean, saved?: SimHost): Promise<World> {
  lookup.brain = brain ? BRAIN : undefined;
  const live = await createNativeHeadlessResident({ shard: product.shardfile, assets, rapier, product }, saved === undefined ? undefined : serializeSimSnapshot(snapshotSimHostBytes(saved)), { room: true });
  const fight = arenaEntryOf(live.host); if (fight === undefined) throw new Error('No room fight');
  return { live, fight };
}
/** The state a step leaves, the same words in either world. */
function read({ live: { host }, fight }: World): string {
  const bodies = [fight.fight.body(), ...fight.fight.adds()].flatMap(a => a === null ? [] : [
    `${a.entityId} ${a.position.toArray().join(',')} y${String(a.yaw)} hp${String(a.hp)} h${String(a.hidden)} ${Object.keys(a.mem).sort().map(key => `${key}=${String(a.mem[key])}`).join(',')}`]).join(' | ');
  const players = [...host.players.values()].map(p => `${p.id} ${p.position.toArray().join(',')} hp${String(p.health.attributes.health)}`).join(' | ');
  const book = shardRows(host), views = book.calls.splice(0).map(call => `${call.name}(${call.args.join(',')})`).join(' ');
  const wire = JSON.stringify([...book.world].filter(([name]) => name.startsWith(row.id)).map(([, rows]) => rows()));
  const { boss } = fight;
  return `${boss.state} p${String(boss.phase)} a${String(boss.attempts)} c${String(boss.checkpoint)} rng${JSON.stringify(host.rng.stream('ai').snapshot())} || ${players} || ${bodies} views ${views} wire ${wire}`;
}
/** The same players in both worlds: the lead and a second, walked into the chamber. */
function enter({ live: { host } }: World): void {
  const lead = [...host.players.values()][0]; if (lead === undefined) throw new Error('No lead');
  const bot = host.addPlayer('bot:1', { x: lead.position.x + 2, y: lead.position.y, z: lead.position.z }), { x, y, z } = KING_ORIGIN;
  for (const [i, player] of [lead, bot].entries()) player.resetPose({ x: x + i, y: y + 0.2, z: z + 2 }, 0);
}
/** One step's blows, by the tick: the adds go down, the King takes a cut when his shield is down. */
function blows({ live: { host }, fight }: World, tick: number): void {
  if (tick % 15 !== 0 || fight.boss.state !== 'fight') return;
  const lead = [...host.players.values()][0]; if (lead === undefined) return;
  const down = new Vector3(0, 0, -1);
  for (const add of fight.fight.adds().filter(actor => actor.alive)) host.combat.hit({ source: lead.health, sourceTags: ['actor.player'], target: add.combatActor(), amount: 1000, point: add.position.clone(), dir: down });
  const body = fight.fight.body();
  if (body !== null && body.alive && !fight.fight.script.shielded) host.combat.hit({ source: lead.health, sourceTags: ['actor.player'], target: body.combatActor(), amount: 90, point: body.position.clone(), dir: down });
}
/** Step both worlds from `from` to `to`, every step the same; the first step they differ at. */
function play(pair: readonly [World, World], from: number, to: number): string[] {
  for (let tick = from; tick < to; tick++) {
    for (const side of pair) { blows(side, tick); side.live.step([]); }
    const [a, b] = pair.map(read);
    if (a !== b) {
      const at = [...a ?? ''].findIndex((char, i) => char !== b?.[i]);
      return [`tick ${String(tick)} at ${String(at)}`, (a ?? '').slice(Math.max(0, at - 300), at + 300), (b ?? '').slice(Math.max(0, at - 300), at + 300)];
    }
  }
  return [];
}

test('HA18: the room entry plays the King\'s room as its brain encounter, tick for tick, on Nalati\'s product', async () => {
  const pair = [await world(false), await world(true)] as const;
  try {
    for (const side of pair) enter(side);
    expect(play(pair, 0, 9000)).toEqual([]);
    expect(pair[0].fight.boss.state, 'through every phase to the win').toBe('victory');
    expect(pair[1].fight.boss.phase).toBe(pair[0].fight.boss.phase);
    expect(['lane' in pair[0].fight.fight, 'lane' in pair[1].fight.fight], 'the room\'s own fight, then the brain').toEqual([false, true]);
  } finally { for (const side of pair) side.live.dispose(); }
}, 600_000);

test('HA18: a room saved mid-fight plays on the same, its own way and the brain\'s', async () => {
  const pair = [await world(false), await world(true)] as const;
  const resumed: World[] = [];
  try {
    for (const side of pair) enter(side);
    // saved in the second phase's fight, with the floor piled and the adds up
    let at = 0;
    while (at < 6000 && !(pair[0].fight.boss.state === 'fight' && pair[0].fight.boss.phase === 1)) { expect(play(pair, at, at + 30)).toEqual([]); at += 30; }
    expect(play(pair, at, at + 120)).toEqual([]); at += 120;
    expect([pair[0].fight.boss.state, pair[0].fight.boss.phase]).toEqual(['fight', 1]);
    resumed.push(await world(false, pair[0].live.host), await world(true, pair[1].live.host));
    const [own, brain] = resumed; if (own === undefined || brain === undefined) throw new Error('No resumed worlds');
    expect(read(own), 'a restored room stands as it was saved').toBe(read(brain));
    expect(play([own, brain], at, at + 3000)).toEqual([]);
    expect(play(pair, at, at + 3000), 'and as the worlds that never stopped').toEqual([]);
    expect(own.fight.boss.state, 'on to the win').toBe('victory');
    expect(read(own)).toBe(read(pair[0]));
  } finally { for (const side of [...pair, ...resumed]) side.live.dispose(); }
}, 600_000);

test('HA18: a room\'s brain is its definition\'s encounter row and the module its brain names', async () => {
  const { arenaEntryBrain: real } = await vi.importActual<{ arenaEntryBrain: typeof arenaEntryBrain }>('../src/server/game/boss/arenaRoomEntry');
  const kingRow = { id: 'golden-king', brain: law.brain, floor: FLOOR, hazards: law.hazards };
  const shipped = (encounters: readonly object[], modules: readonly object[]): Parameters<typeof arenaEntryBrain>[0] =>
    ({ shardfile: { ...product.shardfile, encounters }, has: () => true, section: () => modules }) as unknown as Parameters<typeof arenaEntryBrain>[0];
  expect(real(shipped([], [kingModule.moduleRow]), input), 'no row: the room runs its own fight').toBeUndefined();
  const found = real(shipped([kingRow], [{ ...kingModule.moduleRow, id: law.brain.program }]), input);
  expect(found?.brain).toBe(law.brain);
  expect(found?.floor).toBe(FLOOR);
  expect(() => real(shipped([kingRow], [{ ...kingModule.moduleRow, id: 'nalati.other.projection' }]), input)).toThrow(/names no project module/u);
});
