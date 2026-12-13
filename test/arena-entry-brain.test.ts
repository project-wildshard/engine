// oxlint-disable-next-line import/no-nodejs-modules -- The product and Rapier are shipped bytes.
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import * as v from 'valibot';
import { beforeAll, expect, test } from 'vitest';
import type { Floor } from '@wildshard/format/encounterBrain';
import { parseBossProfile } from '@wildshard/format/bossProfiles';
import type { SimHost } from '@wildshard/engine/sim';
import { loadRapier, type Rapier } from '../src/shared/engine/physics/rapier';
import { installPortableMath } from '../src/shared/engine/core/portableMath';
import { decodeSimSnapshot, serializeSimSnapshot, snapshotSimHostBytes } from '../src/shared/engine/sim/snapshot';
import { SaveStore } from '../src/shared/engine/saves/store';
import { openCellWorld } from '../src/server/host/standalone/cellWorld';
import { shardRows } from '../src/shared/engine/sim/shardRows';
import { arenaEntryBrain, arenaEntryOf, type ArenaEntryFight, type ArenaEntryRow } from '../src/server/game/boss/arenaRoomEntry';
import type { PhasedBossRow } from '../src/server/game/boss/bossPhase';
import { ArenaFightPageSchema, ArenaRoomSchema } from '../src/shared/game/boss/arenaRoomRows';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import { builtFolder } from '../src/test/game/builtFolder';
import { phasedLawBrain } from './helpers/phasedLawBrain';
import { folded } from './helpers/goldenKingModule';

// HOST-AUDIT HA18 step 5c: the King's room on Nalati's built products, a room's world as a server stands it, run by the
// room's own fight (the build with `king` off) and by the brain encounter (`king` on: his law folded into Nalati's
// admission module, the `golden-king` encounter row with his brain, floor and driven hazards, found by the room entry
// itself). The two worlds take the same players and blows and must stand the same every step: the boss, the King and
// his adds, every player, the `ai` stream and the room's wire, through the intro, the phases and deaths, and on through
// a save taken mid-fight and restored into a fresh world, both ways. Servers step on portable Math, as the module does.
// The products are a Nalati scratch build on sdk 0.10.11 with the 0.113 and Read.present patches, under
// `out/nalati-king-off` and `out/nalati-king` (lane king-full-6); main's pin carries neither until the switch ships.
installPortableMath();
const KING_ORIGIN = { x: -40, y: 140, z: -95 };
let rapier: Rapier;
beforeAll(async () => { rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm')); });

interface Built { readonly product: Awaited<ReturnType<typeof loadHeadlessFolder>>; readonly assets: Map<string, Uint8Array>; readonly row: ArenaEntryRow & { readonly file: string }; readonly input: unknown }
async function built(name: string): Promise<Built> {
  const directory = builtFolder(name), product = await loadHeadlessFolder(directory), descriptor = outputDescriptor(product.shardfile);
  if (descriptor === undefined) throw new Error('Missing output');
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const { hosts } = v.parse(v.object({ hosts: v.array(v.looseObject({ host: v.string() })) }), product.section('server/boss'));
  const row = hosts.find(entry => entry.host === 'boss.arena') as unknown as ArenaEntryRow & { readonly file: string };
  return { product, assets, row, input: await product.json(row.file) };
}
const off = await built('nalati-king-off'), on = await built('nalati-king'), { row, input } = on;
const entry = v.parse(v.object({ room: v.unknown(), encounter: v.object({ page: v.unknown() }) }), input);
const room = v.parse(ArenaRoomSchema, entry.room), page = v.parse(ArenaFightPageSchema, entry.encounter.page), profile = parseBossProfile(page.profile);
if (profile.pattern !== 'arena') throw new Error('The King is an arena fight');
// the engine's reference: his law's brain row, folded onto admission's frame, and the room's sand as its floor
const law0 = phasedLawBrain(profile.fight as PhasedBossRow), law = { ...law0, brain: folded(law0.brain) };
const { cover, pedestal } = room;
const FLOOR: Floor = { at: [room.origin.x, room.origin.y, room.origin.z], half: room.halfWidth, cells: room.sandCells, material: 'sand', publish: 15, raised: [
  { shape: 'box', at: [cover.x, cover.z], half: [cover.wid / 2 + 0.65, cover.len / 2 + 0.6], height: cover.plinthH },
  { shape: 'box', at: [pedestal.x, pedestal.z], half: [0.8, 0.7], height: 0.18 },
  ...room.beams.map(beam => ({ shape: 'log' as const, from: [beam.a.x, beam.a.z] as [number, number], to: [beam.b.x, beam.b.z] as [number, number], radius: beam.r, sink: 0.02 })),
] };

interface World { readonly live: NativeHeadlessResident; readonly fight: ArenaEntryFight }
async function world(brain: boolean, saved?: SimHost): Promise<World> {
  const { product, assets } = brain ? on : off;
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

test('HA18: Nalati\'s room brain is the engine\'s reference law, on admission\'s module', () => {
  const found = arenaEntryBrain(on.product, input);
  expect(found?.brain, 'the brain row Nalati writes').toEqual(law.brain);
  expect(found?.hazards).toEqual(law.hazards);
  expect(found?.floor).toEqual(FLOOR);
  expect(arenaEntryBrain(off.product, off.input), 'king off: the room runs its own fight').toBeUndefined();
});

/** Play one world alone, with the blows, until its fight is won. */
function win(side: World, from: number): number {
  let tick = from;
  for (; tick < from + 9000 && side.fight.boss.state !== 'victory'; tick++) { blows(side, tick); side.live.step([]); }
  return tick;
}
/** A world on `build` opened as a server opens one whose save it refused (HOST-AUDIT HA29): fresh, its progress carried. */
async function carried(build: Built, refused: SimHost): Promise<{ readonly fight: ArenaEntryFight; readonly host: SimHost; readonly dispose: () => void }> {
  const saved = decodeSimSnapshot(serializeSimSnapshot(snapshotSimHostBytes(refused)));
  const cell = await openCellWorld({ instance: build.product.shardfile.identity.slug }, { shard: build.product.shardfile, assets: build.assets, rapier, product: build.product }, undefined,
    { saves: new SaveStore({ local: null, session: null }), lone: true, wholeSolids: true }, saved);
  expect(cell.adopt(saved)).toBe(true);
  const fight = arenaEntryOf(cell.host); if (fight === undefined) throw new Error('No room fight');
  return { fight, host: cell.host, dispose: () => { cell.dispose(); } };
}

test('HA18: across the switch a room\'s save is refused by name, and its record carries as on its own build (HA29), both ways', async () => {
  const opened: { dispose: () => void }[] = [];
  /** What a carried room stands as: its boss, the beaten record, whether a King stands. */
  const record = ({ fight, host }: Awaited<ReturnType<typeof carried>>): unknown[] => [fight.boss.state, fight.boss.phase, fight.boss.attempts,
    host.flags.has(`boss.${row.id}.defeated`), host.flags.has(`boss.${row.id}.paid`), fight.fight.body() === null];
  try {
    for (const [from, to] of [[false, true], [true, false]] as const) {
      const before = await world(from); opened.push({ dispose: () => { before.live.dispose(); } });
      // one player, as a world refused at boot holds none but those who come back
      const lead = [...before.live.host.players.values()][0]; if (lead === undefined) throw new Error('No lead');
      lead.resetPose({ x: KING_ORIGIN.x, y: KING_ORIGIN.y + 0.2, z: KING_ORIGIN.z + 2 }, 0); win(before, 0);
      expect(before.fight.boss.state, 'beaten before the switch').toBe('victory');
      // the exact restore: the King's step was the room's own law on one side and the brain on the other
      await expect(world(to, before.live.host)).rejects.toThrow(from ? /Invalid key/u : /not this brain encounter's continuation/u);
      // opened fresh with its progress, the other build stands the room as the save's own build would
      const own = await carried(from ? on : off, before.live.host), other = await carried(to ? on : off, before.live.host); opened.push(own, other);
      expect(record(own)[3], 'the beaten record carries').toBe(true);
      expect(record(other)).toEqual(record(own));
      expect('lane' in other.fight.fight, 'run by its build\'s own fight').toBe(to);
    }
  } finally { for (const side of opened) side.dispose(); }
}, 600_000);
