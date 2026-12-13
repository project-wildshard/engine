// oxlint-disable-next-line import/no-nodejs-modules -- Rapier is a shipped binary.
import { readFileSync } from 'node:fs';
import { ArenaKingRowsSchema } from '@wildshard/format/arenaRoomDocument';
import { parseBossProfile } from '@wildshard/format/bossProfiles';
import type { Floor } from '@wildshard/format/encounterBrain';
import { Vector3 } from 'three';
import * as v from 'valibot';
import { beforeAll, expect, test } from 'vitest';
import { createSimHost, type SimCommand, type SimHost } from '../src/server/engine/sim';
import { restoreSimHost } from '../src/server/engine/sim/restore';
import { snapshotSimHost } from '../src/shared/engine/sim/snapshot';
import { shardRows } from '../src/shared/engine/sim/shardRows';
import { installBrainEncounter, type BrainEncounterBody } from '../src/server/engine/ai/brainEncounter';
import { installArenaRoom, type ArenaRoomBody } from '../src/server/game/boss/arenaRoomNative';
import type { PhasedBossRow } from '../src/server/game/boss/bossPhase';
import { loadRapier, type Rapier } from '../src/shared/engine/physics/rapier';
import { ArenaRoomGround } from '../src/shared/game/boss/arenaGround';
import { ArenaFightPageSchema, ArenaRoomSchema } from '../src/shared/game/boss/arenaRoomRows';
import { SIM_CREATURE_RECIPE } from '../src/test/game/creatureRecipe';
import room from './fixtures/engine-lift/boss-room.json' with { type: 'json' };
import view from './fixtures/engine-lift/kurgan-view.json' with { type: 'json' };
import { nalatiPin, titanPrograms } from './fixtures/engine-lift/pins';
import { floorRoomDoors } from '../src/server/game/boss/arenaRoomDoors';
import type { ArenaRoomDoorRows } from '../src/server/game/boss/arenaRoomNative';
import { ReturnProgram } from '../src/shared/game/population/returnProgram';
import { SIM_LEVEL } from './fixtures/sim-level/level';
import { phasedLawBrain } from './helpers/phasedLawBrain';
import { folded, goldenKingModule } from './helpers/goldenKingModule';
import { installPortableMath } from '../src/shared/engine/core/portableMath';

// HOST-AUDIT HA18 steps 4-5: the King's live room (`installArenaRoom` over `installBossRow`) and the engine's brain
// encounter, on one room and one level, each on its own host. The brain encounter's row has the King's brain (his law
// as Nalati's AssemblyScript module) and the room's floor as a `floor`; every step the two hosts take the same commands
// and blows and must stand the same: the boss's state, every body, every player, the `ai` stream, the floor and the door,
// through the intro, the phases, deaths and a save restored mid-fight on both. The realm steps on the sim's portable
// Math, as a server's does (the module's sin, cos, atan2 and hypot are its twins).
installPortableMath();
const king = v.parse(ArenaKingRowsSchema, (await nalatiPin.product.json<{ king: unknown }>('combat/titan-fight.json')).king);
let rapier: Rapier;
beforeAll(async () => { rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm')); });

const ORIGIN = { x: 0, y: 0, z: 0 }, CENTRE = { x: 0, y: 0, z: -3 };
const page = v.parse(ArenaFightPageSchema, king.page), admitted = v.parse(ArenaRoomSchema, { ...room, view });
// the sim level is flat at y = 0, so the room comes down to it (as arena-room-native.test.ts moves it)
const DX = 40, DY = -140, DZ = 95;
const fightRows = { ...page, profile: { ...king.profile, fight: { ...king.profile.fight, origin: ORIGIN } },
  maxZ: page.maxZ + DZ, respawn: [page.respawn[0] + DX, page.respawn[1] + DY, page.respawn[2] + DZ] satisfies [number, number, number],
  reward: [page.reward[0] + DX, page.reward[1] + DY, page.reward[2] + DZ] satisfies [number, number, number] };
const roomRows = { ...admitted, origin: ORIGIN };
const definition = { ...king.encounter, intro: 0.2, introShort: 0.1, reward: {} };
const profile = parseBossProfile(fightRows.profile);
if (profile.pattern !== 'arena') throw new Error('The King is an arena fight');
const law0 = phasedLawBrain(profile.fight as PhasedBossRow), law = { ...law0, brain: folded(law0.brain) };
// HA18 step 5: the brain's program is the King's module in AssemblyScript (Nalati's `behaviour/goldenKing.as`)
const kingModule = await goldenKingModule(law.brain, ORIGIN);
const ground = new ArenaRoomGround(roomRows), { cover, pedestal } = roomRows;
const FLOOR: Floor = { at: [ORIGIN.x, ORIGIN.y, ORIGIN.z], half: roomRows.halfWidth, cells: roomRows.sandCells, material: 'sand', publish: 15, raised: [
  { shape: 'box', at: [cover.x, cover.z], half: [cover.wid / 2 + 0.65, cover.len / 2 + 0.6], height: cover.plinthH },
  { shape: 'box', at: [pedestal.x, pedestal.z], half: [0.8, 0.7], height: 0.18 },
  ...roomRows.beams.map(beam => ({ shape: 'log' as const, from: [beam.a.x, beam.a.z] as [number, number], to: [beam.b.x, beam.b.z] as [number, number], radius: beam.r, sink: 0.02 })),
] };
const ADDS = 8, KING = 'king', UNPAID = { defeated: false, rewardTaken: false, kills: 0 };
const LEVEL = { ...SIM_LEVEL, entities: [KING, ...Array.from({ length: ADDS }, (_, i) => `add.${String(i)}`)].map((id, i) => Object.assign(structuredClone(SIM_CREATURE_RECIPE), { id, at: { x: 30 + i, y: 0, z: 30 } })) };

/** Whether a roster body is out of the fight (the room's bodies carry `hidden`). */
const hidden = (actor: object): boolean => 'hidden' in actor && actor.hidden === true;
interface Room { readonly host: SimHost; readonly seal: boolean[]; readonly read: () => string }
type Body = ArenaRoomBody & BrainEncounterBody;
function lend(host: SimHost) {
  let adds = 0; const seal: boolean[] = [];
  const body = (id: string): Body => { const actor = host.entities.get(id); if (actor === undefined) throw new Error('No body'); return Object.assign(actor, { hidden: false }) as Body; };
  return { seal, ports: {
    spawnAdd: (_i: number, x: number, z: number, yaw: number) => { const actor = body(`add.${String(adds++ % ADDS)}`); actor.place(x, z, yaw); return actor; },
    retire: (actor: Body) => { actor.hidden = true; }, find: (id: string) => host.entities.get(id) === undefined ? null : body(id),
    seal: (on: boolean) => { seal.push(on); }, saved: { ...UNPAID }, persist: () => undefined, ledger: (player: string) => `loot:${player}:boss:room.king`,
    spawnBody: () => { const actor = body(KING); actor.place(0, -5, 0); return actor; } } };
}
/** The state a step leaves, the same words on either host. */
function read(host: SimHost, boss: { state: string; phase: number; attempts: number; checkpoint: number }, heights: ArrayLike<number>, seal: readonly boolean[]): string {
  const bodies = [...host.entities.values()].map(a => {
    const mem = Object.keys(a.mem).sort().map(key => `${key}=${String(a.mem[key])}`).join(',');
    return `${a.entityId} ${a.position.toArray().join(',')} y${String(a.yaw)} hp${String(a.hp)} h${String(hidden(a))} ${mem}`;
  }).join(' | ');
  const players = [...host.players.values()].map(p => `${p.id} ${p.position.toArray().join(',')} hp${String(p.health.attributes.health)}`).join(' | ');
  // the views the fight told this step (taken, so the bounded list never fills) and the floor's wire as published
  const book = shardRows(host), views = book.calls.splice(0).map(call => `${call.name}(${call.args.join(',')})`).join(' ');
  const wire = JSON.stringify([...book.world.values()].map(rows => rows()));
  return `${boss.state} p${String(boss.phase)} a${String(boss.attempts)} c${String(boss.checkpoint)} seal${seal.join('')} rng${JSON.stringify(host.rng.stream('ai').snapshot())} sand${Array.from(heights).join(',')} || ${players} || ${bodies} views ${views} wire ${wire}`;
}
/** The way in from the surface, each player's own, by the King's row and its program; the door stands outside the room. */
const ENTRANCE = { x: 14, y: 0, z: 14, facing: 0 };
const portalOf = (host: SimHost): ArenaRoomDoorRows => ({ rows: king.portal, program: ReturnProgram.native(host, titanPrograms.rules), entrance: ENTRANCE });
function oldRoom(host: SimHost, portal: boolean): Room {
  const { seal, ports } = lend(host);
  const fight = installArenaRoom<Body>(host, { step: 'room.king', room: roomRows, definition, fight: fightRows, ...(portal ? { portal: portalOf(host) } : {}) }, ports);
  return { host, seal, read: () => read(host, fight.boss, fight.ground.sand, seal) };
}
function brainRoom(host: SimHost, portal: boolean): Room {
  const { seal, ports } = lend(host), live: { fight: ReturnType<typeof installBrainEncounter<Body>> | null } = { fight: null };
  const doors = portal ? floorRoomDoors(host, 'room.king', portalOf(host), roomRows, () => live.fight?.floor?.floor.heights ?? new Float32Array(), () => live.fight?.boss.engaged === true) : undefined;
  const fight = installBrainEncounter<Body>(host, { step: 'room.king', row: definition.id, definition, brain: law.brain, hazards: law.hazards, program: kingModule.program(host),
    floor: FLOOR, material: 'sand', wire: `sand.${roomRows.id}`, strikes: { cuts: fightRows.cuts, hazards: fightRows.hazards }, damageTag: fightRows.damageTag,
    inArena: p => ground.inChamber(p) && p.z < fightRows.maxZ, reward: fightRows.reward, respawn: fightRows.respawn, yaw: fightRows.yaw },
  { ...ports, waiting: p => ground.inDromos(p), ...(doors === undefined ? {} : { doors: { advance: doors.advance, snapshot: doors.snapshot, restore: doors.restoreSaved } }) });
  live.fight = fight;
  return { host, seal, read: () => read(host, fight.boss, fight.floor?.floor.heights ?? [], seal) };
}
function players(host: SimHost): void {
  const lead = [...host.players.values()][0]; if (lead === undefined) throw new Error('No lead');
  lead.position.set(CENTRE.x - 2, 0, CENTRE.z); lead.motor.resetAt(lead.position);
  host.addPlayer('bot:1', { x: CENTRE.x + 2, y: 0, z: CENTRE.z });
}
/** The pilot: walks each player in and out of reach and lands blows on whatever stands, the same on either host. */
function pilot(host: SimHost, tick: number, portal: boolean): void {
  const commands = new Map<string, SimCommand>();
  [...host.players.values()].forEach((player, i) => {
    commands.set(player.id, { moveX: 0, moveZ: 0, yaw: 0 });
    // every half second a new spot on a ring round the chamber's middle, in and out of his reach
    if (portal && tick < 300) { player.position.set(ENTRANCE.x + i, 0, ENTRANCE.z + 1.5); player.motor.resetAt(player.position); return; }
    if (tick % 30 !== 0 || !player.health.alive) return;
    const a = tick * 0.011 + i * 2.1, r = 1.5 + 3 * (0.5 + 0.5 * Math.sin(tick * 0.0037 + i));
    player.position.set(CENTRE.x + r * Math.cos(a), 0, CENTRE.z + 1 + r * Math.sin(a)); player.motor.resetAt(player.position);
  });
  for (const actor of host.entities.values()) {
    if (hidden(actor) || !actor.alive) continue;
    const big = actor.entityId === KING, every = big ? 45 : 240;
    if (tick % every !== 3) continue;
    host.combat.hit({ source: 'env', sourceTags: ['actor.player'], target: actor.combatActor(), amount: big ? 3 : 1000,
      point: actor.position.clone().setY(actor.position.y + 1.2), dir: new Vector3(), cause: { kind: 'test', label: 'test' } });
  }
  // a bot falls (it goes back alone and waits by the door), then everyone does (a wipe: the fight resets to its checkpoint)
  const fall = tick === 1200 ? ['bot:1'] : tick === 2100 ? [...host.players.keys()] : [];
  for (const id of fall) {
    const player = host.players.get(id);
    if (player !== undefined) host.combat.hit({ source: 'env', sourceTags: ['creature.boar'], target: player.health, amount: 100000, point: player.position.clone(), dir: new Vector3(), cause: { kind: 'test', label: 'test' } });
  }
  host.step(commands);
}

function compare(steps: number, { saveAt, portal = false }: { saveAt?: number; portal?: boolean } = {}): string[] {
  const make = (install: (host: SimHost, portal: boolean) => Room): Room => { const host = createSimHost(LEVEL, { rapier }); players(host); return install(host, portal); };
  let rooms = [make(oldRoom), make(brainRoom)];
  const seen: string[] = [];
  try {
    for (let tick = 0; tick < steps; tick++) {
      for (const r of rooms) pilot(r.host, tick, portal);
      const [a, b] = rooms.map(r => r.read());
      if (a !== b) { let at = 0; while (at < (a?.length ?? 0) && a?.[at] === b?.[at]) at++; const from = Math.max(0, at - 300); expect({ tick, at, brain: b?.slice(from, at + 300) }).toEqual({ tick, at, brain: a?.slice(from, at + 300) }); }
      if (a !== undefined) {
        seen.push(a.split(' ', 2).join(' '), a.split(' ')[2] ?? '');
        // what the pilot reached: a piled floor, a hurt player, an add standing, the door both ways
        if (/ sand[^ ]*[1-9]/u.test(a)) seen.push('sand');
        if (/ seal(true)+false/u.test(a)) seen.push('reopened');
        for (const view of a.match(/ views (.*?) wire /u)?.[1]?.match(/[a-z.]+\(/gu) ?? []) seen.push(view);
        const host = rooms[0]?.host;
        if (host !== undefined && [...host.players.values()].some(p => p.health.attributes.health < p.health.attributes.maxHealth)) seen.push('hurt');
        // a player stood at the door and the portal walked them into the chamber
        if (host !== undefined && tick < 300 && [...host.players.values()].some(p => ground.inVolume(p.position))) seen.push('down');
        if (host !== undefined && [...host.entities.values()].some(e => e.entityId.startsWith('add.') && !hidden(e) && e.position.x < 20)) seen.push('add');
      }
      if (tick === saveAt) rooms = rooms.map((r, i) => {
        const saved = snapshotSimHost(r.host); let next: Room | undefined;
        const restored = restoreSimHost(LEVEL, { rapier }, saved, target => { next = (i === 0 ? oldRoom : brainRoom)(target, portal); });
        r.host.dispose(); if (next === undefined) throw new Error('No room restored');
        next.seal.push(...r.seal); return { ...next, host: restored };
      });
    }
  } finally { for (const r of rooms) r.host.dispose(); }
  return [...new Set(seen)];
}

test('HA18: the brain encounter plays the King\'s room tick for tick', () => {
  const states = compare(36000);
  expect(states).toEqual(expect.arrayContaining(['fight p2', 'victory p2', 'armed p0', 'reopened', 'sand', 'hurt', 'add', 'hazard.ring(', 'hazard.pour.fall(', 'hazard.sweep(', 'arena.shield(']));
}, 600_000);

test('HA18: a brain encounter saved mid-fight plays on as the room does', () => {
  compare(3000, { saveAt: 1500 });
}, 600_000);

test('HA18: with the portal on, the doors take each player down and the fight plays as the room\'s', () => {
  const states = compare(9000, { portal: true, saveAt: 1500 });
  expect(states).toEqual(expect.arrayContaining(['down', 'fight p2', 'reopened', 'sand', 'hurt', 'add']));
}, 600_000);
