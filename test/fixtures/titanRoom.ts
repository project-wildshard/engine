// HOST-AUDIT HA18 (lane f114): the Titan room's helpers, shared by four files of one fight each (room, two, save,
// save-riders), so each fits CI's 60 s per-file budget (hosted runners take ~6x this MacBook's time).
import { expect } from 'vitest';
import { Vector3 } from 'three';
import { heldArmsOf } from '../../src/server/game/weapons/nativeHeld';
import type { NativeHeadlessResident } from '../../src/server/host/headlessRuntime';
import { leadPlayer } from '../../src/shared/engine/sim/leadPlayer';
import { snapshotSimHostBytes } from '../../src/shared/engine/sim/snapshot';
import { actRoutes } from '../../src/shared/engine/sim/actRoutes';
import { mountedPlayerOf } from '../../src/server/game/riding/native';
import { openArenaBrainOf } from '../../src/server/game/boss/openArenaBrain';
import type { ArenaScriptData } from '@wildshard/format/arenaScriptRows';
import { readArenaScriptData } from '../../src/shared/game/boss/openArenaFight';
import { encounterRows } from '../../src/shared/engine/sim/encounterRows';
import { shardRows } from '../../src/shared/engine/sim/shardRows';
import type { CellField } from '../../src/shared/game/systems/cellField';
import type { ChapterRecords } from '../../src/server/game/quest/chapterRecords';
import { admittedResidents, press, step } from './engine-lift/residents';
import { fightFile, liveFights } from './fightRows';
// HOST-AUDIT HA18 (lane f114-pins2): the Titan's files as his fight row names them (Nalati r29 renames them and stands the
// row from his encounter)
const FIGHTS = liveFights('nalati-grasslands'), TITAN_FIGHT = fightFile(FIGHTS, 'nalati.titan', 'fight'), TITAN_GEOMETRY = fightFile(FIGHTS, 'nalati.titan', 'geometry');

// HOST-AUDIT HA18 (lanes titan-5 to titan-11): the Storm Titan's room. Since step 4 the arena's only fight is its brain
// encounter, the product's own `storm-titan` row (Nalati's `king,titan` build, the pinned product). The compares against
// the old fight proved it tick for tick before the old fight went (engine plan/titan 9df3049f4, lane titan-11); what
// stays is the fight itself: one pilot to the win and the reward, alone and with a second player in the ring, and a save
// taken mid-fight and opened again playing on as the unbroken run.
const { input, open } = admittedResidents(['nalati-grasslands']);
const ROW = 'nalati.titan', GEOMETRY = TITAN_GEOMETRY;
export const BOT = 'bot:2';

/** One room resident and what a tick's line reads of its arena. */
export interface Side { readonly live: NativeHeadlessResident; readonly state: () => string; readonly phase: () => number; readonly focus: () => Vector3; readonly hp: () => number; readonly tied: () => boolean; readonly storm: () => boolean;
  readonly toasts: () => readonly string[]; readonly feeds: () => readonly string[]; readonly field: () => CellField; readonly whirls: () => string; readonly records: () => ChapterRecords;
  readonly reward: () => Vector3 | null; readonly row: string; readonly bot: boolean; readonly centre: { x: number; z: number }; readonly cairn: { x: number; z: number };
  readonly ring: number; readonly still: boolean }

/** `still`: from the fight's first tick the creatures beyond the ring hold where they stand (lane f114-tail). */
export async function side(data: ArenaScriptData, saved?: ReturnType<typeof snapshotSimHostBytes>, bot = false, still = false): Promise<Side> {
  const live = await open('nalati-grasslands', saved);
  const host = live.host, centre = data.arena.center, cairn = data.arena.anchor, row = `encounter:${data.definition.id}`;
  const owner = openArenaBrainOf(host); if (owner === undefined) throw new Error('No brain arena');
  return { live, state: () => owner.encounter.boss.state, phase: () => owner.encounter.boss.phase, focus: () => owner.focus(new Vector3()), hp: () => owner.encounter.fight.script.hpFrac,
    tied: () => owner.column('life.tied') === 1, storm: owner.storm, toasts: () => owner.toasts, feeds: () => owner.feeds, field: () => owner.field, records: () => owner.records,
    reward: owner.rewardPoint, whirls: () => `${owner.movers.drawn.map(d => `${d.k},${d.shown},${d.x},${d.y},${d.z}`).join(';')}|${JSON.stringify(owner.movers.snapshot().laws)}`,
    row, bot, centre, cairn, ring: data.place.arenaRadius, still };
}

/** A tick's line: the boss, every player and their mount, the riders, the stream, the fire's cells, the whirls, the
 *  lines, the records and the encounter row a page reads. */
function line(s: Side, label: string): string {
  const host = s.live.host;
  const players = [...host.players.values()].map(player => `${player.id}@${player.position.toArray().join(',')}:${player.health.attributes.health}:${mountedPlayerOf(host, player.id)?.mounted}`).join('/');
  const riders = [...host.entities.values()].filter(body => body.kind === 'ghost-rider' && body.alive).map(body => `${body.position.toArray().join(',')}:${body.hp}`).join('/');
  const field = s.field(), idle = field.rows.states.idle, modes = field.modeCells, lifetimes = field.lifetimeCells, cells: string[] = [];
  for (let cell = 0; cell < modes.length; cell++) if (modes[cell] !== idle) cells.push(`${cell}:${modes[cell]}:${lifetimes[cell]}`);
  const records = s.records(), toasts = s.toasts(), feeds = s.feeds(), read = encounterRows(host).get(s.row);
  if (read === undefined) throw new Error(`No ${s.row} row`);
  const row = read();
  // G8: the words a page follows (the look, the tells, the whirls, the fire and its cells), taken off the host each tick
  const words = shardRows(host).calls.splice(0).map(({ name, args }) => `${name}(${args.join(',')})`).join(';');
  return `${label} ${s.state()} ph${s.phase()} hp${s.hp()} tied${s.tied()} storm${s.storm()} p${players} r${riders} ai${host.rng.stream('ai').snapshot().state}`
    + ` f${cells.join(',')} w${s.whirls()} t${toasts.length}:${toasts.at(-1)} n${feeds.length}:${feeds.slice(-3).join('|')}`
    + ` b${JSON.stringify(records.bosses.read())} e${JSON.stringify(records.elites.read())} c${JSON.stringify(records.counts())} row${JSON.stringify(row)} v${words}`;
}

/** The pilot to the fight and `fight` ticks into it, standing mounted by the heart. */
export function pilot(s: Side, fight: number, out: string[], held = { blade: false }): void {
  const live = s.live, host = live.host, player = leadPlayer(host), mount = mountedPlayerOf(host);
  if (mount?.mountables[0] === undefined) throw new Error('No horse');
  step(live, 120); out.push(line(s, 'settled'));
  const settled = player.position.clone();
  const horse = mount.mountables[0]; player.resetPose(horse.position, horse.yaw); mount.mount(horse.entityId);
  mount.teleport(s.cairn.x, s.cairn.z, 0);
  actRoutes(host).climate?.({ op: 'force', name: 'storm', at: .1 });
  // a second player on foot (a room's sky takes no player's forcing, so after it), where the lead woke, far from the ring
  // until the fight starts (the tie at the cairn reads the seat of the nearest player in the ring), then standing in it: the fight's count,
  // its target, its echoes and its bounty
  const drop = (body: { resetPose: (at: { x: number; y: number; z: number }, yaw: number) => void }, x: number, z: number): void => { body.resetPose({ x, y: host.groundHeightAt(x, z) + 1, z }, 0); };
  if (s.bot) drop(host.addPlayer(BOT), settled.x + 2, settled.z);
  for (let tick = 0; tick < 4000 && !s.storm(); tick++) { step(live); if (tick % 60 === 0) out.push(line(s, 'storming')); }
  press(live, `${ROW}.tie`); out.push(line(s, 'tied'));
  host.combat.playerRules(host.scope, { bossGod: true });
  for (let tick = 0; tick < 240 && s.state() !== 'fight'; tick++) { live.step([{ kind: 'script', actorId: 'nalati.titan.skip', value: 1 }]); out.push(line(s, 'intro')); }
  mount.teleport(s.centre.x + 10, s.centre.z + 10, 0);
  const bot = host.players.get(BOT);
  // the whirls throw the rider nearest the ring's centre, the second player on foot then, so the lead gets down to fight
  if (bot !== undefined) { drop(bot, s.centre.x - 8, s.centre.z - 6); mount.dismount(); out.push(line(s, 'bot in')); }
  fightOn(s, fight, out, 0, held);
}
/** `ticks` of the fight: arrows at the heart, the blade at a rider in phase II (the successors' earnTitanPhase pilot). */
/** `held.blade`: the pilot's own memory of the weapon it swapped to, carried across a save. */
function fightOn(s: Side, ticks: number, out: string[], from = 0, held = { blade: false }, until = (): boolean => false): number {
  const live = s.live, host = live.host, player = leadPlayer(host), mount = mountedPlayerOf(host);
  if (mount === undefined) throw new Error('No mount');
  // a player rule is no world state: an opened save takes it again
  host.combat.playerRules(host.scope, { bossGod: true });
  let tick = from;
  for (; tick < from + ticks && !until(); tick++) {
    if (s.still) holdBeyond(s);
    if (tick % 900 === 0) heldArmsOf(host)?.of(player).refill();
    const rider = s.phase() === 1 ? [...host.entities.values()].find(body => body.alive && body.kind === 'ghost-rider') : undefined;
    const target = rider?.position.clone() ?? s.focus(), p = player.position;
    if (rider !== undefined) {
      if (mount.mounted) mount.dismount();
      if (!held.blade) { step(live, 1, [{ kind: 'script', actorId: 'nalati.weapon.swap', value: 1 }]); held.blade = true; out.push(line(s, 'blade')); }
      player.resetPose({ x: target.x + 1.2, y: target.y, z: target.z }, Math.PI / 2); target.y += rider.dims.bodyY;
    } else if (held.blade) { step(live, 1, [{ kind: 'script', actorId: 'nalati.weapon.swap', value: 0 }]); held.blade = false; out.push(line(s, 'bow')); }
    const dx = target.x - p.x, dz = target.z - p.z, pitch = Math.atan2(target.y - p.y - 1.68, Math.hypot(dx, dz));
    live.step([{ kind: 'player', moveX: 0, moveZ: 0, commandVersion: 1, steer: { keyX: 0, keyY: 0, stickX: 0, stickY: 0 }, yaw: Math.atan2(-dx, -dz), pitch,
      ...(rider !== undefined ? tick % 24 === 0 ? { swing: true } : {} : tick % 90 < 60 ? { heavy: {} } : {}) },
    { kind: 'script', actorId: 'nalati.weapon.aim', value: 1 }, { kind: 'script', actorId: 'nalati.weapon.pitch', value: pitch }]);
    out.push(line(s, `fight ${tick}`));
  }
  return tick;
}

/** HOST-AUDIT HA18 (lane f114-tail): the herds beyond the ring (the nearest stand ~93 m from its centre, the ring is
 *  68 m) hold where they stand, each tick so one that wanders out holds too: the gridServer's `still`. They take half a
 *  tick's time and none of the fight's, so a file whose point is a second player fits CI's budget; the room file fights
 *  among them. */
function holdBeyond(s: Side): void {
  for (const body of s.live.host.entities.values()) if (Math.hypot(body.position.x - s.centre.x, body.position.z - s.centre.z) > s.ring * 1.25) body.harnessHold = true;
}

/** On from `from` to the heart's fall, then to its reward: the pilot stands by it, takes it, and the world settles. */
export function toTheReward(s: Side, out: string[], from: number, held = { blade: false }): void {
  const live = s.live, host = live.host, player = leadPlayer(host);
  const end = fightOn(s, s.bot ? 14_000 : 60_000, out, from, held, () => s.state() === 'victory');
  out.push(line(s, `fallen ${end}`));
  for (let tick = 0; tick < 1200 && s.reward() === null; tick++) { step(live); out.push(line(s, 'falling')); }
  const at = s.reward(); if (at === null) { out.push(line(s, 'no reward')); return; }
  mountedPlayerOf(host)?.dismount();
  for (const each of host.players.values()) each.resetPose({ x: at.x, y: host.groundHeightAt(at.x, at.z) + 0.2, z: at.z + 1 }, 0);
  step(live); out.push(line(s, 'by the reward'));
  const route = actRoutes(host).interactions.get(`${ROW}.reward`); if (route === undefined) throw new Error('No reward route');
  // the second player first, twice (a share is taken once), then the lead
  for (const who of [...host.players.keys()].reverse().flatMap(id => id === player.id ? [id] : [id, id])) {
    step(live, 1, [{ kind: 'script', actorId: route.actorId, value: route.value, ...(who === player.id ? {} : { playerId: who }) }]);
    out.push(`${line(s, `taken ${who}`)} items${live.effects.flatMap(effect => effect.kind === 'item' ? [`${effect.actorId}:${effect.item}`] : []).join(',')}`);
  }
  for (let tick = 0; tick < 600; tick++) { step(live); if (tick % 30 === 0) out.push(line(s, 'after')); }
}

export function compare(a: readonly string[], b: readonly string[]): void {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) {
    // the first words that differ, so a long line's difference reads
    const x = a[i]?.split(' ') ?? [], y = b[i]?.split(' ') ?? [], at = x.findIndex((word, k) => word !== y[k]);
    expect({ i, label: y.slice(0, 2).join(' '), words: y.slice(at, at + 40).join(' ') }).toEqual({ i, label: x.slice(0, 2).join(' '), words: x.slice(at, at + 40).join(' ') });
  }
}

export async function titanData(): Promise<ArenaScriptData> {
  const product = input('nalati-grasslands').product;
  if (product === undefined) throw new Error('No product');
  return readArenaScriptData(product, { fight: TITAN_FIGHT, geometry: GEOMETRY });
}

/** HOST-AUDIT HA18 (lane f114): one pilot saves the world at `at` fight ticks (or, for 'riders', 120 ticks into the
 *  riders' phase) and plays on `window` ticks as the unbroken run; a world opened from that save plays the same `window`.
 *  Taking the save only reads the world, so the saving run is the unbroken one: CI runs two fights here, not three. */
export async function savedAndReopened(data: ArenaScriptData, at: number | 'riders', window: number): Promise<{ readonly unbroken: readonly string[]; readonly reopened: readonly string[] }> {
  const unbroken: string[] = [], first = await side(data), held = { blade: false };
  let saved: ReturnType<typeof snapshotSimHostBytes>, from: number, prefix: string[], heldAtSave: { blade: boolean };
  try {
    if (at === 'riders') {
      pilot(first, 0, unbroken, held);
      let ticks = 0, seen = -1;
      const riding = (): boolean => first.phase() === 1 && [...first.live.host.entities.values()].some(body => body.alive && body.kind === 'ghost-rider');
      from = fightOn(first, 4500, unbroken, 0, held, () => { ticks++; if (seen < 0 && riding()) seen = ticks; return seen >= 0 && ticks - seen >= 120; });
    } else { pilot(first, at, unbroken, held); from = at; }
    saved = snapshotSimHostBytes(first.live.host); prefix = [...unbroken]; heldAtSave = { ...held };
    fightOn(first, window, unbroken, from, held);
  } finally { first.live.dispose(); }
  const second = await side(data, saved), reopened = [...prefix];
  // the words the opening says (the standing looks, again for a page that joins) are the opening's
  shardRows(second.live.host).calls.splice(0);
  try { fightOn(second, window, reopened, from, heldAtSave); } finally { second.live.dispose(); }
  return { unbroken, reopened };
}

/** The page's words keep their own cadence outside the continuation, so a reopened world's lines are compared unworded. */
export const unworded = (rows: readonly string[]): string[] => rows.map(row => row.slice(0, row.lastIndexOf(' v')));
