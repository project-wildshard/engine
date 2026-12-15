/**
 * HOST-AUDIT HA18 (lane titan-5): the open arena's brain branch. When a brain is lent for an arena row, the arena's
 * install stands `installBrainEncounter` (driven from the patrol's advance, as the old fight's `run` was) over the same
 * world owners the old fight used: the patrol's riders as the brain's adds, the posed cloud from the presentation's
 * views, the fire field over the wind program, the whirlwinds' wander laws, the storm, the mount and the room's
 * contacts. The brain decides; this file only lends what is not law. The brain is the product's own (HA18 step 2, lane
 * titan-11): the `combat/encounters` row named as the fight's definition, with a `brain`, its module the
 * `actors/return-scripts` row the brain names, its respawn and reward points the row's (`openArenaProductBrain`). A test
 * may lend another (`lendOpenArenaBrain`: the room compare lends the reference law). The branch pages no attack program
 * (HA18 step 2b): a fight a brain runs names none, its module being the brain's.
 */
import * as v from 'valibot';
import { Vector3 } from 'three';
import type { Brain } from '@wildshard/format/encounterBrain';
import type { ArenaScriptData } from '@wildshard/format/arenaScriptRows';
import type { SimHost } from '@wildshard/engine/sim';
import type { HuntBody } from '@wildshard/engine/ai/hunt';
import type { TargetAnimal, TargetHit } from '@wildshard/engine/combat/types';
import { bossHealthScale } from '@wildshard/engine/ai/bossScale';
import { pickPrompt } from '@wildshard/engine/world/interact/prompts';
import { itemPickupFloor, ITEM_PICKUP_HOVER } from '@wildshard/engine/world/interact/pickup';
import { actRoutes } from '@wildshard/engine/sim/actRoutes';
import { publishOwned, sayFightView } from '@wildshard/engine/sim/shardRows';
import type { Wind } from '@wildshard/engine/world/worldWind';
import { installBrainEncounter, type BrainEncounter } from '@wildshard/engine/ai/brainEncounter';
import { brainProgramRow, type BrainProgram } from '@wildshard/engine/ai/encounterBrain';
import { ReturnProgram, UNASKED_PROJECTION } from '../../../shared/game/population/returnProgram';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import { serverReturnRows } from '../shardfile/nativeRuntimeLoans';
import { productWaypoints } from '../../../shared/game/shardfile/waypoints';
import { CellField } from '../../../shared/game/systems/cellField';
import { ArenaWhirls } from '../../../shared/game/boss/arenaWhirls';
import { ARENA_TELL_CALLS } from '../../../shared/game/shardfile/wirePrompts';
import { OWNED_ROW } from '../../../shared/game/loot/ownedRows';
import { ARENA_VIEW } from '@wildshard/format/arenaView';
import { lendSimReadSlot, simReadsCover } from '../shardfile/simReads';
import type { ChapterRecords } from '../quest/chapterRecords';
import type { WeatherReactions } from '../weather/reactions';
import { bossLedger } from '../shardfile/bossRow';
import { bindHeldArrowTarget } from '../weapons/nativeHeldTargets';
import type { HeldCommand } from '../weapons/nativeHeld';
import type { OpenArenaRoom } from './openArenaRoom';
import type { NativePatrol } from './patrolNative';
import type { OpenArenaPorts, OpenArenaRow } from './openArenaNative';
import { arenaWords } from './arenaWords';

/** What a brain gives an arena: its row, its program on the arena's host, and where the fallen respawn and the reward
 *  stands (x and z: the arena stands both on its ground, as it does the arena's centre). */
export interface OpenArenaBrainLoan {
  readonly brain: Brain;
  readonly program: (host: SimHost) => BrainProgram;
  /** Whether the fight counts a point inside (the brain's arena), read from its memory columns by name. */
  readonly inArena: (column: (field: string) => number) => boolean;
  readonly respawn: { readonly x: number; readonly z: number; readonly yaw: number };
  readonly reward: { readonly x: number; readonly z: number };
}
const loans = new Map<string, (data: ArenaScriptData) => OpenArenaBrainLoan>();
/** Lend a brain to the arena row `row` (its assembly id) for every install until the returned call takes it back. */
export function lendOpenArenaBrain(row: string, loan: (data: ArenaScriptData) => OpenArenaBrainLoan): () => void {
  if (loans.has(row)) throw new Error(`Open arena ${row} already has a brain lent`);
  loans.set(row, loan);
  return () => { loans.delete(row); };
}
export function openArenaBrainLoan(row: string): ((data: ArenaScriptData) => OpenArenaBrainLoan) | undefined { return loans.get(row); }

/**
 * HA18 step 2 (titan-11): the arena's brain, when the product has one: the `combat/encounters` row named as the fight's
 * definition, with a `brain`, and the `actors/return-scripts` module row its brain names (the product lends its modules,
 * `ReturnProgram.framed` stands the program). The fight counts a point inside by its life's `enter` column (the fight
 * rows name it); the reward point is the row's, the respawn point the `world/waypoints` respawn post naming the
 * encounter (format 0.113 deleted an encounter's own `respawn`, HA29). Absent, the arena runs its own fight.
 */
export function openArenaProductBrain(product: Pick<ShardFolder, 'shardfile' | 'has' | 'section'>, data: ArenaScriptData): OpenArenaBrainLoan | undefined {
  const id = data.definition.id, encounter = product.shardfile.encounters.find(row => row.id === id), brain = encounter?.brain;
  if (encounter === undefined || brain === undefined) return undefined;
  const modules = product.has('actors/return-scripts') ? serverReturnRows(product.section('actors/return-scripts')) : [];
  const module = modules.find(row => row.id === brain.program);
  if (module?.abi !== 2 || module.lane !== 'project') throw new Error(`Open arena brain ${id} names no project module ${brain.program}`);
  const { reward } = encounter, respawn = productWaypoints(product).encounterRespawn(id)?.pose;
  if (respawn === undefined || reward === undefined) throw new Error(`Open arena brain ${id} names no respawn post or reward place`);
  const program = brainProgramRow(brain, module), enter = `life.${data.script.fight.retainEvents.step.enter}`;
  return { brain, program: host => ReturnProgram.framed(host, program), inArena: column => column(enter) === 1,
    respawn: { x: respawn.x, z: respawn.z, yaw: respawn.yaw }, reward: { x: reward.at[0], z: reward.at[2] } };
}

/** The brain arena's owner, as tests and the weather cover read it. */
export interface NativeOpenArenaBrain {
  readonly encounter: BrainEncounter<HuntBody>;
  readonly column: (field: string) => number;
  readonly reward: () => boolean;
  /** Where the untaken reward stands, as a pilot walks to it. */
  readonly rewardPoint: () => Vector3 | null;
  readonly storm: () => boolean;
  readonly toasts: readonly string[];
  readonly records: ChapterRecords;
  readonly feeds: readonly string[];
  readonly field: CellField;
  readonly movers: ArenaWhirls;
  readonly prompt: { readonly radius: number; readonly label: string };
  /** The heart's world point (the posed cloud's focus), where a pilot aims. */
  readonly focus: (out: Vector3) => Vector3;
}
const brainOwners = new WeakMap<SimHost, NativeOpenArenaBrain>();
export function openArenaBrainOf(host: SimHost): NativeOpenArenaBrain | undefined { return brainOwners.get(host); }

/** The world owners the arena's install found. */
export interface OpenArenaWorld {
  readonly actual: { readonly wind: Wind; readonly storm: WeatherReactions };
  readonly patrol: NativePatrol;
  readonly env: { readonly trample: (x: number, z: number, radius: number, strength: number, vx: number, vz: number) => void; readonly onEvent: (name: string, x: number, z: number) => void };
  readonly records: ChapterRecords;
  readonly room: OpenArenaRoom;
  readonly grants: OpenArenaRow['grants'];
}

const TAKE = 2;
const HostSaved = v.strictObject({ version: v.literal(1), reward: v.boolean(), rewardPoint: v.nullable(v.tuple([v.number(), v.number(), v.number()])),
  prompt: v.strictObject({ radius: v.number(), label: v.string() }), toasts: v.array(v.string()), feeds: v.array(v.string()), contacts: v.number(),
  field: v.unknown(), movers: v.unknown(), shown: v.boolean(), aim: v.tuple([v.number(), v.number()]) });

/** Stand the brain branch; returns the patrol's advance and the adds' damage share. */
export function installOpenArenaBrain(host: SimHost, data: ArenaScriptData, row: OpenArenaRow, ports: OpenArenaPorts, world: OpenArenaWorld,
  loan: OpenArenaBrainLoan): { readonly advance: (dt: number) => void; readonly eliteDamage: (actor: HuntBody, point: { readonly x: number; readonly z: number }) => number | undefined; readonly engaged: () => boolean } {
  const { actual, patrol, env, records, room } = world, { brain } = loan, id = data.definition.id;
  const ground = (x: number, z: number): number => host.groundHeightAt(x, z);
  const windLaw = ReturnProgram.page(data.programs.wind, host.scope);
  const stream = host.rng.stream('ai'), camera = ports.presentation.camera();
  const views = ports.presentation.views(host, data), arena = views.arena(), pose: Record<string, number> = { ...data.pose }, body = views.body(pose);
  const field = new CellField(data.field, windLaw, stream), movers = new ArenaWhirls(data.whirls, windLaw, UNASKED_PROJECTION, host.scope, ground);
  const toasts: string[] = [], feeds: string[] = [];
  const toast = (line: string): void => { toasts.push(line); if (toasts.length > 256) toasts.shift(); };
  const feed = (line: string): void => { feeds.push(line); if (feeds.length > 256) feeds.shift(); };
  const prompt = { position: new Vector3(data.arena.anchor.x, ground(data.arena.anchor.x, data.arena.anchor.z) + data.view.promptLift, data.arena.anchor.z), radius: 0, label: data.lines.tie };
  let reward = false, rewardPoint: Vector3 | null = null, shown = false;
  // the reward's and the respawn's points, the brain's rows (HA18 step 2b: the old fight asked its life's `point` event)
  const rewardAt = loan.reward, respawnAt = loan.respawn;
  const scorch = (cell: number): void => { env.trample(field.x(cell), field.z(cell), data.tuning.cell * 0.6, 1, 0, 0); };
  const holder: { encounter?: BrainEncounter<HuntBody> } = {};
  const live = (): BrainEncounter<HuntBody> => { if (holder.encounter === undefined) throw new Error('Open arena brain read before it stood'); return holder.encounter; };
  const column = (name: string): number => live().fight.lane.column(name)?.get() ?? Number.NaN;
  const tell = (kind: string) => (index: number, call: number, a = 0, b = 0, c = 0, d = 0, e = 0, f = 0): void => {
    const told = arena.tell(kind, index), name = ARENA_TELL_CALLS[call];
    if (name === 'ring') told.ring(a, b, c, d); else if (name === 'lane') told.lane(a, b, c, d, e, f); else if (name === 'wedge') told.wedge(a, b, c, d, e, f); else told.hide();
  };
  const tells = new Set(Object.keys(data.geometry.arena.tells));
  const current = records.bosses.read()[id] ?? { defeated: false, rewardTaken: false, kills: 0 };
  const ring = (p: { readonly x: number; readonly z: number }): boolean => (p.x - data.arena.center.x) ** 2 + (p.z - data.arena.center.z) ** 2 < data.place.arenaRadius ** 2;
  const encounter = installBrainEncounter<HuntBody>(host, {
    step: row.id, row: id, definition: { ...data.definition, reward: {} }, brain, hazards: [], program: loan.program(host),
    centre: [data.arena.center.x, ground(data.arena.center.x, data.arena.center.z), data.arena.center.z], inArena: () => loan.inArena(column), rearm: false,
    within: ring, foe: 'contender',
    strikes: { cuts: [], hazards: {} }, damageTag: `boss.${data.record.kind}`,
    reward: [rewardAt.x, ground(rewardAt.x, rewardAt.z) + data.view.reward.lift, rewardAt.z], respawn: [respawnAt.x, ground(respawnAt.x, respawnAt.z), respawnAt.z], yaw: respawnAt.yaw,
  }, {
    spawnBody: () => null,
    spawnAdd: (index, x, z, yaw) => {
      const actors = data.support.actors, spawned = patrol.law.spawnRider({ x, z, yaw, variant: data.view.quietVariant, quiet: true });
      if (spawned === null || actors === undefined || data.supportSites[index] === undefined) throw new Error('Admitted arena support rider could not spawn');
      spawned.maxHp = actors.hp; spawned.hp = actors.hp;
      return spawned;
    },
    retire: actor => { patrol.law.dissolve(actor); },
    find: entity => patrol.law.riders.find(entry => entry.a.entityId === entity)?.a ?? null,
    seal: () => undefined,
    // a fallen rider stands again as the old fight stood him: on his horse at the post, the quiver full (the room's placing)
    returned: player => { room.place(player, player.position.clone(), player.yaw); },
    saved: current,
    persist: saved => { if (!saved.defeated) { reward = false; rewardPoint = null; } records.bosses.write({ ...records.bosses.read(), [id]: saved }); },
    ledger: bossLedger(id),
    spawnReward: () => {
      // J105: a heart is no creature in the damage book, so its earners are those in the ring when it falls (the brain's bounty)
      if (host.players.size > 1) live().bounty.award([...host.players.values()].filter(player => ring(player.position)).map(player => player.id));
      const at = itemPickupFloor(host.physics, new Vector3(rewardAt.x, ground(rewardAt.x, rewardAt.z) + data.view.reward.lift, rewardAt.z));
      rewardPoint = new Vector3(at.x, at.y + ITEM_PICKUP_HOVER + 0.5, at.z); reward = true;
    },
    rewardPoint: () => rewardPoint === null ? null : { x: rewardPoint.x, y: rewardPoint.y, z: rewardPoint.z },
    feed,
    views: Object.fromEntries(brain.views.map(name => [name, tells.has(name) ? tell(name) : (...args: number[]): void => { sayFightView(host, name, args); }])),
    driven: true,
    skipHeld: () => ports.commands().some(command => command.kind === 'script' && command.actorId === row.input.skip && command.value === 1),
    // the fire and the whirls sense the player the fight reads (the room's contender), as the old fight's did (titan-6)
    pieces: {
      mount: { mounted: room.mounted, dismount: room.throwRider, steed: room.horseSteed },
      weather: { storm: () => actual.storm.stormActive, flash: () => actual.storm.flash, sky: () => { actual.storm.weather.force(data.weather.clearing); },
        bolt: (x, z) => { actual.storm.raise(data.weather.strike, { x, y: ground(x, z), z, kind: 0 }); actual.storm.flash = 1; env.onEvent('lightning', x, z); } },
      posed: { show: on => { shown = on; body.setVisible(on); }, pose: (channel, value) => { pose[channel] = value; }, focus: out => body.focusWorld(out) },
      field: { ignite: (x, z) => { field.activate(x, z); }, spread: dt => { for (const cell of field.update(dt, { wx: actual.wind.dirX, wz: actual.wind.dirZ })) scorch(cell); },
        sense: dt => {
          const near = room.contender.position, contact = field.sense(dt, near, { mounted: Number(room.mounted()) });
          if ((contact['hurt'] ?? 0) > 0) room.contact('fire', near, contact['hurt'] ?? 0, data.lines.burning);
          if ((contact['speed'] ?? 0) < 0) room.horseSteed(contact['speed'] ?? 0);
        },
        out: () => { for (const cell of field.deactivate()) scorch(cell); }, clear: () => { field.clear(); } },
      movers: { show: (i, on, ease) => { movers.show(i, on, ease); }, step: (dt, think) => {
        const near = room.contender.position;
        for (const at of movers.wander(host.clock.now, dt > 0, think, { wx: actual.wind.dirX, wz: actual.wind.dirZ, px: near.x, pz: near.z }))
          if (room.contact('whirl', new Vector3(at.x, at.y, at.z), data.tuning.whirlDamage, data.lines.whirl)) room.throwRider();
      } },
      prompt: (radius, label) => { prompt.radius = radius; prompt.label = label; },
      hold: (x, z) => { const held = room.contender, p = held.position, dx = x - p.x, dz = z - p.z; if (dx !== 0 || dz !== 0) held.motor.move(p, { x: dx, y: 0, z: dz }); },
      record: () => { records.outcomes.kill(data.record.kind, data.record.variant); records.outcomes.feat(data.record.kind); },
      toast, contact: room.contact,
    },
  });
  holder.encounter = encounter;
  // H18: the fight's pose eases in its frame slot's sim read: its sources are the brain's memory (`<group>.<field>`), its
  // pose cells the brain's `view.*` memory (the law takes them into the pose after its tell); the aim's two are drawing only
  if (!simReadsCover(host, 'slot', ARENA_VIEW.slot)) throw new Error(`Open arena ${row.id} needs a sim read covering ${ARENA_VIEW.slot}: the server runs no view module`);
  const groups = new Map<string, string>(Object.entries(ARENA_VIEW.sources).map(([group, name]) => [name, group])), memoryCell = (name: string): { value: number } => {
    const found = encounter.fight.lane.column(name); if (found === undefined) throw new Error(`Open arena brain has no ${name}`);
    return { get value() { return found.get(); }, set value(value: number) { found.set(value); } };
  };
  // the aim's two cells, drawing only: a page's look word reads them a tick on, so a save keeps them (titan-7)
  const aim = { struck: { value: 0 }, alpha: { value: 0 } };
  const ids = ARENA_VIEW.cells, cells = new Map<string, { value: number }>([[ids.bend, memoryCell('view.bend')], [ids.raise, memoryCell('view.raise')], [ids.castL, memoryCell('view.castL')],
    [ids.struck, aim.struck], [ids.alpha, aim.alpha]]);
  host.scope.onDispose(lendSimReadSlot(host, ARENA_VIEW.slot, {
    source: name => { const at = name.lastIndexOf('/'), group = groups.get(name.slice(0, at)); if (at <= 0 || group === undefined) throw new Error(`Arena slot source ${name} names no field`); return column(`${group}.${name.slice(at + 1)}`); },
    cell: name => { const cell = cells.get(name); if (cell === undefined) throw new Error(`Arena slot lends no cell ${name}`); return cell; } }));
  const { fight, boss } = encounter;
  // the heart as the arrows' target: a ray finds it as the brain opened it; a hit is the brain's (shared by the room)
  const struck = new Vector3();
  const heartTarget: TargetAnimal = { kind: id, position: new Vector3(), alive: true, damageFor: () => data.view.target.damage,
    applyDamage: amount => fight.heart.strike(amount / bossHealthScale(encounter.party.engaged), struck) };
  const heartHit: TargetHit = { animal: heartTarget, point: new Vector3(), distance: 0, headshot: false };
  bindHeldArrowTarget(host, { key: row.target, target: heartTarget, ray: (from, dir, distance, nearest) => {
    const best = nearest === null ? distance : Math.min(distance, nearest.distance), hit = fight.heart.target(from, dir, best);
    if (hit === null) return nearest;
    body.focusWorld(heartTarget.position); heartTarget.alive = !fight.script.dead; struck.copy(hit.point);
    heartHit.point.copy(hit.point); heartHit.distance = hit.distance; heartHit.headshot = hit.open;
    return heartHit;
  } });
  // J105: in a room the heart's reward is each earner's own, and it stands until the last of them has taken theirs
  const take = (player: string, eye: { readonly x: number; readonly y: number; readonly z: number }): void => {
    if (!reward || rewardPoint === null || pickPrompt([{ position: rewardPoint, radius: 2.6 }], eye, host.physics) === undefined) return;
    const { bounty } = encounter;
    if (bounty.room && !bounty.take(player)) return;
    for (const { item, count } of world.grants) ports.grantItem?.(player, item, count);
    if (bounty.room && bounty.owed.length > 0) return;
    reward = false; rewardPoint = null; boss.takeReward();
  };
  const presses = (commands: readonly HeldCommand[]): void => {
    for (const command of commands) if (command.kind === 'script' && command.actorId === row.input.use) {
      const actor = host.players.get(command.playerId ?? [...host.players.keys()][0] ?? '');
      if (actor === undefined) continue;
      const p = actor.position, eye = { x: p.x, y: p.y + 1.68, z: p.z };
      if (ports.grantItem !== undefined && command.value === TAKE) { take(actor.id, eye); continue; }
      if (command.value !== 1) throw new Error('Invalid open arena interaction input');
      if (pickPrompt([prompt], eye, host.physics) === prompt) fight.tie(room.mounted() ? 1 : 0, reward);
    }
  };
  /** The cloud posed from the brain's memory as its update ended (shown, or fading after the win), as the fight's was. */
  const poseBody = (): void => {
    if (column('look.visible') !== 1 && column('life.victoryT') < 0) return;
    for (const key of brain.body?.kind === 'posed' ? brain.body.pose : []) pose[key] = column(`pose.${key}`);
    body.update(host.clock.now, camera);
  };
  if (ports.grantItem !== undefined) for (const name of [row.id, id]) actRoutes(host).interactions.set(`${name}.reward`, { actorId: row.input.use, value: TAKE });
  actRoutes(host).interactions.set(`${row.id}.tie`, { actorId: row.input.use, value: 1 });
  actRoutes(host).interactions.set(`${id}.tie`, { actorId: row.input.use, value: 1 });
  actRoutes(host).tied = () => column('life.tied') === 1;
  publishOwned(host, `${row.id}.tie`, (_player, out) => { out.set(OWNED_ROW.tie, Math.round(prompt.radius * 100) * 10 + (prompt.label === data.lines.tieOnFoot ? 1 : prompt.label === data.lines.tieQuiet ? 2 : 0)); });
  brainOwners.set(host, { encounter, column, reward: () => reward, rewardPoint: () => rewardPoint?.clone() ?? null, storm: () => actual.storm.stormActive, toasts, records, feeds, field, movers, prompt, focus: out => body.focusWorld(out) });
  host.scope.onDispose(() => { brainOwners.delete(host); });
  // the host's own half of the continuation: the reward, the prompt, the lines, the field's cells and the whirls' laws
  host.onStep(`${row.id}.host`, () => undefined, {
    snapshot: () => JSON.stringify({ version: 1, reward, rewardPoint: rewardPoint === null ? null : rewardPoint.toArray(), prompt: { radius: prompt.radius, label: prompt.label },
      toasts: [...toasts], feeds: [...feeds], contacts: room.contacts, field: field.snapshot(), movers: movers.snapshot(), shown, aim: [aim.struck.value, aim.alpha.value] }),
    restore: value => {
      const saved = v.parse(HostSaved, typeof value === 'string' ? JSON.parse(value) : value);
      reward = saved.reward; rewardPoint = saved.rewardPoint === null ? null : new Vector3().fromArray(saved.rewardPoint);
      prompt.radius = saved.prompt.radius; prompt.label = saved.prompt.label; toasts.splice(0, toasts.length, ...saved.toasts); feeds.splice(0, feeds.length, ...saved.feeds);
      room.contacts = saved.contacts; field.restore(saved.field as Parameters<CellField['restore']>[0]); movers.restore(saved.movers as Parameters<ArenaWhirls['restore']>[0]);
      shown = saved.shown; body.setVisible(shown); [aim.struck.value, aim.alpha.value] = saved.aim;
    },
  });
  // G8: a page follows the brain's looks by the old fight's words (arenaWords): its look from memory, the whirls, the field
  const mask = `life.${data.script.fight.retainEvents.step.mask}`, visible = (): boolean => column('look.visible') === 1;
  const sayLooks = arenaWords(host, { visible, whirls: movers, field, fireOn: () => column('fire.on') === 1,
    lookWord: () => [column('look.visible'), column('look.alpha'), column('look.flash'), column('look.dome'),
      ...['sealed', 'fighting', 'open', 'victoryT', 'hp', 'tied'].map(key => column(`life.${key}`)), column(mask),
      aim.struck.value, visible() ? aim.alpha.value : 0, column('spear.x'), column('spear.y'), column('spear.z'), ...Object.values(pose)] });
  return {
    advance: dt => { presses(ports.commands()); encounter.advance(dt); poseBody(); sayLooks(dt); },
    eliteDamage: (actor, at) => encounter.fight.adds().includes(actor) ? fight.addShare(actor, actor.scale, new Vector3(at.x, 0, at.z)) : undefined,
    engaged: () => boss.engaged,
  };
}
