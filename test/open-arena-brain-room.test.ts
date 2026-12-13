import { existsSync } from 'node:fs';
import { expect, test } from 'vitest';
import { Vector3 } from 'three';
import { heldArmsOf } from '../src/server/game/weapons/nativeHeld';
import type { NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import { leadPlayer } from '../src/shared/engine/sim/leadPlayer';
import { decodeSimSnapshot, serializeSimSnapshot, snapshotSimHostBytes } from '../src/shared/engine/sim/snapshot';
import { SaveStore } from '../src/shared/engine/saves/store';
import { openCellWorld } from '../src/server/host/standalone/cellWorld';
import { actRoutes } from '../src/shared/engine/sim/actRoutes';
import { mountedPlayerOf } from '../src/server/game/riding/native';
import { openArenaOf } from '../src/server/game/boss/openArenaNative';
import { lendOpenArenaBrain, openArenaBrainOf } from '../src/server/game/boss/openArenaBrain';
import type { ArenaScriptData } from '@wildshard/format/arenaScriptRows';
import { readArenaScriptData } from '../src/shared/game/boss/openArenaFight';
import { encounterRows } from '../src/shared/engine/sim/encounterRows';
import { shardRows } from '../src/shared/engine/sim/shardRows';
import type { CellField } from '../src/shared/game/systems/cellField';
import type { ChapterRecords } from '../src/server/game/quest/chapterRecords';
import { admittedResidents, press, step } from './fixtures/engine-lift/residents';
import { Scope } from '../src/shared/engine/app/scope';
import type { SimHost } from '../src/server/engine/sim';
import { ReturnProgram } from '../src/shared/game/population/returnProgram';
import { titanBrainModule } from './helpers/titanBrainModule';
import { titanLawBrain, titanLawPoints, titanLawReference } from './helpers/titanLawBrain';

// HOST-AUDIT HA18 (lanes titan-5, titan-6): the Storm Titan's room compare. Two room residents on Nalati's built product:
// one runs the old fight (`OpenArenaFight` under `BossBrain`), the other the brain branch of the arena's install
// (`installBrainEncounter` over the same world owners) with the reference law lent. One pilot drives both to the win and
// the reward; every tick's boss, players, mounts, riders, `ai` stream, fire cells, whirls, toasts, feeds, records and the
// published encounter row must stand the same, alone and with a second player in the ring.
// HA18 step 2 (titan-11): Nalati plan/titan's builds, `king,titan` on (`nalati-titan`, the brain its own row) and off
// builds (scratch, as the King's were); no pin carries them yet, so their legs skip without them (lane f114)
const TITAN_BUILDS = ['nalati-titan', 'nalati-titan-off'].every(slug => existsSync(`out/${slug}/shard.json`));
const { input, open } = admittedResidents(['nalati-grasslands', ...TITAN_BUILDS ? ['nalati-titan', 'nalati-titan-off'] : []]);
const ROW = 'nalati.titan', GEOMETRY = 'combat/titan-geometry.json', BOT = 'bot:2';
/** HA18 (lane titan-9): the law as Nalati writes it (`titanBrainModule`), lent in its own scope over the room's ground. */
let asModule: Awaited<ReturnType<typeof titanBrainModule>> | undefined;
async function asLawModule(data: ArenaScriptData): Promise<NonNullable<typeof asModule>> {
  asModule ??= await titanBrainModule(data, titanLawBrain(data, GEOMETRY));
  return asModule;
}
const lawScopes: Scope[] = [];

/** One resident as the pilot reads it, whichever fight it runs. */
interface Side { readonly live: NativeHeadlessResident; readonly state: () => string; readonly phase: () => number; readonly focus: () => Vector3; readonly hp: () => number; readonly tied: () => boolean; readonly storm: () => boolean;
  readonly toasts: () => readonly string[]; readonly feeds: () => readonly string[]; readonly field: () => CellField; readonly whirls: () => string; readonly records: () => ChapterRecords;
  readonly reward: () => Vector3 | null; readonly row: string; readonly bot: boolean; readonly centre: { x: number; z: number }; readonly cairn: { x: number; z: number } }

async function side(brain: boolean, data: ArenaScriptData, saved?: ReturnType<typeof snapshotSimHostBytes>, broken = false, bot = false, as = false, slug = 'nalati-grasslands'): Promise<Side> {
  const module = as ? await asLawModule(data) : undefined;
  // a product with its own brain row (HA18 step 2, `nalati-titan`) stands it itself: nothing lent
  const back = brain && slug === 'nalati-grasslands' ? lendOpenArenaBrain(ROW, rows => {
    const row = titanLawBrain(rows, GEOMETRY), enter = `life.${rows.script.fight.retainEvents.step.enter}`, attack = rows.programs.attack;
    if (attack === undefined) throw new Error('The reference law runs over the attack program');
    // a deliberate break: the law's hits on the heart go unanswered (its health never moves)
    const program = (host: SimHost): ReturnType<typeof titanLawReference> => {
      const ground = (x: number, z: number): number => host.groundHeightAt(x, z);
      const law = module !== undefined ? asLaw(module, ground) : titanLawReference(rows, row, { author: ReturnProgram.page(attack, host.scope), ground });
      return broken ? { prepare: (signal, observations, random) => signal === 'hit' && observations['flag'] === 0 ? { values: {}, accept: () => undefined } : law.prepare(signal, observations, random) } : law;
    };
    return { brain: row, program, inArena: column => column(enter) === 1, ...titanLawPoints(rows) };
  }) : () => undefined;
  let live: NativeHeadlessResident;
  try { live = await open(slug, saved); } finally { back(); }
  const host = live.host, centre = data.arena.center, cairn = data.arena.anchor, row = `encounter:${data.definition.id}`;
  if (brain) {
    const owner = openArenaBrainOf(host); if (owner === undefined) throw new Error('No brain arena');
    return { live, state: () => owner.encounter.boss.state, phase: () => owner.encounter.boss.phase, focus: () => owner.focus(new Vector3()), hp: () => owner.encounter.fight.script.hpFrac, tied: () => owner.column('life.tied') === 1, storm: owner.storm,
      toasts: () => owner.toasts, feeds: () => owner.feeds, field: () => owner.field, records: () => owner.records, reward: owner.rewardPoint,
      whirls: () => `${owner.movers.drawn.map(d => `${d.k},${d.shown},${d.x},${d.y},${d.z}`).join(';')}|${JSON.stringify(owner.movers.snapshot().laws)}`, row, bot, centre, cairn };
  }
  const owner = openArenaOf(host); if (owner === undefined) throw new Error('No arena');
  const loan = owner.fight.viewLoan;
  return { live, state: () => owner.boss.state, phase: () => owner.boss.phase, focus: () => owner.fight.rowlessFocus().clone(), hp: () => owner.fight.hpFrac, tied: () => owner.fight.tied, storm: owner.storm,
    toasts: () => owner.toasts, feeds: () => owner.feeds, field: () => loan.field, records: () => owner.records, reward: () => owner.rewardPrompt()?.position ?? null,
    whirls: () => `${loan.whirls.drawn.map(d => `${d.k},${d.shown},${d.x},${d.y},${d.z}`).join(';')}|${JSON.stringify(loan.whirls.snapshot().laws)}`, row, bot, centre, cairn };
}

/** The AS law's program, its module lent in a scope of its own; its ground queries answered by the room's ground. */
function asLaw(module: NonNullable<typeof asModule>, ground: (x: number, z: number) => number): ReturnProgram {
  const scope = new Scope('titan-as-law'); lawScopes.push(scope);
  ReturnProgram.lendModules(scope, module.assets, [module.moduleRow]);
  return ReturnProgram.native({ scope, groundHeightAt: ground } as unknown as SimHost, module.row);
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
function pilot(s: Side, fight: number, out: string[], held = { blade: false }): void {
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

/** On from `from` to the heart's fall, then to its reward: the pilot stands by it, takes it, and the world settles. */
function toTheReward(s: Side, out: string[], from: number, held = { blade: false }): void {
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

function compare(a: readonly string[], b: readonly string[]): void {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) {
    // the first words that differ, so a long line's difference reads
    const x = a[i]?.split(' ') ?? [], y = b[i]?.split(' ') ?? [], at = x.findIndex((word, k) => word !== y[k]);
    expect({ i, label: y.slice(0, 2).join(' '), words: y.slice(at, at + 40).join(' ') }).toEqual({ i, label: x.slice(0, 2).join(' '), words: x.slice(at, at + 40).join(' ') });
  }
}

test('HA18 titan room: the brain branch stands the fight the old one does, tick for tick, to the win and the reward', async () => {
  const product = input('nalati-grasslands').product;
  if (product === undefined) throw new Error('No product');
  const data = await readArenaScriptData(product, { fight: 'combat/titan-fight.json', geometry: GEOMETRY });
  const old = await side(false, data), brain = await side(true, data), a: string[] = [], b: string[] = [];
  try {
    const held = { blade: false };
    pilot(old, 6000, a, held); toTheReward(old, a, 6000, held);
    held.blade = false; pilot(brain, 6000, b, held); toTheReward(brain, b, 6000, held);
    expect(a.filter(row => / fight ph[12] /.test(row)).length).toBeGreaterThan(0);
    expect(a.find(row => row.startsWith('taken '))).toMatch(/items.+naizagai/);
    expect(a.at(-1)).toMatch(/"defeated":true,"rewardTaken":true/);
    // the page's words were heard: the look as it fights, a whirl, the fire's cells
    for (const word of ['open-arena.look(1,', 'open-arena.whirl(', 'open-arena.cells(']) expect(a.some(row => row.includes(word))).toBe(true);
    compare(a, b);
  } finally { old.live.dispose(); brain.live.dispose(); }
}, 600_000);

test('HA18 titan room: two players, one fighting and one standing in the ring, to the win and each taking the reward', async () => {
  const product = input('nalati-grasslands').product;
  if (product === undefined) throw new Error('No product');
  const data = await readArenaScriptData(product, { fight: 'combat/titan-fight.json', geometry: GEOMETRY });
  const old = await side(false, data, undefined, false, true), brain = await side(true, data, undefined, false, true), a: string[] = [], b: string[] = [];
  try {
    const held = { blade: false };
    pilot(old, 6000, a, held); toTheReward(old, a, 6000, held);
    held.blade = false; pilot(brain, 6000, b, held); toTheReward(brain, b, 6000, held);
    const takes = a.filter(row => row.startsWith('taken ')).map(row => row.slice(row.lastIndexOf(' items') + 6));
    expect(takes).toEqual([`${BOT}:naizagai,${BOT}:sky-marked-saddle`, '', expect.stringMatching(/:naizagai,.+:sky-marked-saddle$/)]);
    expect(a.at(-1)).toMatch(/"rewardTaken":true/);
    compare(a, b);
  } finally { old.live.dispose(); brain.live.dispose(); }
}, 600_000);

/** The pilot to `at` fight ticks, the world saved and opened again from the save, then on to `end`. */
async function resumed(brain: boolean, data: ArenaScriptData, at: number, end: number, as = false, slug = 'nalati-grasslands'): Promise<string[]> {
  const out: string[] = [], first = await side(brain, data, undefined, false, false, as, slug), held = { blade: false };
  let saved: ReturnType<typeof snapshotSimHostBytes>;
  try { pilot(first, at, out, held); saved = snapshotSimHostBytes(first.live.host); } finally { first.live.dispose(); }
  const second = await side(brain, data, saved, false, false, as, slug);
  // the words the opening says (each fight's standing looks, again for a page that joins) are the opening's: the
  // unbroken run said its own at install, before its first line
  shardRows(second.live.host).calls.splice(0);
  try { fightOn(second, end - at, out, at, held); } finally { second.live.dispose(); }
  return out;
}

test('HA18 titan room: saved mid-fight and opened again, both fights play on as the unbroken one; a break turns it red', async () => {
  const product = input('nalati-grasslands').product;
  if (product === undefined) throw new Error('No product');
  const data = await readArenaScriptData(product, { fight: 'combat/titan-fight.json', geometry: GEOMETRY });
  const old = await side(false, data), a: string[] = [];
  try { pilot(old, 6000, a); } finally { old.live.dispose(); }
  // in the riders' phase and in the first phase's arrows
  const riders = a.findIndex(row => / fight ph1 /.test(row) && / r[-\d]/.test(row)), at = riders < 0 ? 3000 : Number(a[riders + 120]?.split(' ')[1] ?? 3000);
  // the page's words keep their own cadence, cells said and fire-out count outside the continuation (the old fight's too),
  // so a reopened world's words are compared fight to fight, and the rest to the unbroken run (titan-7)
  const unworded = (rows: readonly string[]): string[] => rows.map(row => row.slice(0, row.lastIndexOf(' v')));
  for (const tick of [1500, at]) {
    const oldAgain = await resumed(false, data, tick, 6000), brainAgain = await resumed(true, data, tick, 6000);
    compare(unworded(a), unworded(oldAgain)); compare(unworded(a), unworded(brainAgain)); compare(oldAgain, brainAgain);
  }
  const broken = await side(true, data, undefined, true), b: string[] = [];
  try { pilot(broken, 6000, b); } finally { broken.live.dispose(); }
  expect(a.findIndex((row, i) => row !== b[i])).toBeGreaterThan(0);
}, 300_000);

// HA18 (lane titan-9): the room compare on the AS program, as on the reference: to the win and the reward alone and with
// a second player, and saved mid-fight and opened again.
test('HA18 titan room: the AS program stands the old fight tick for tick, alone and with a second player, to the reward', async () => {
  const product = input('nalati-grasslands').product;
  if (product === undefined) throw new Error('No product');
  const data = await readArenaScriptData(product, { fight: 'combat/titan-fight.json', geometry: GEOMETRY });
  try {
    for (const bot of [false, true]) {
      const old = await side(false, data, undefined, false, bot), law = await side(true, data, undefined, false, bot, true), a: string[] = [], b: string[] = [];
      try {
        const held = { blade: false };
        pilot(old, 6000, a, held); toTheReward(old, a, 6000, held);
        held.blade = false; pilot(law, 6000, b, held); toTheReward(law, b, 6000, held);
        expect(a.at(-1)).toMatch(/"rewardTaken":true/);
        compare(a, b);
        // the law the room ran was the AS program
        expect(lawScopes.length).toBeGreaterThan(0);
      } finally { old.live.dispose(); law.live.dispose(); }
    }
  } finally { for (const scope of lawScopes.splice(0)) scope.dispose(); }
}, 900_000);

test('HA18 titan room: the AS program saved mid-fight and opened again plays on as the unbroken one', async () => {
  const product = input('nalati-grasslands').product;
  if (product === undefined) throw new Error('No product');
  const data = await readArenaScriptData(product, { fight: 'combat/titan-fight.json', geometry: GEOMETRY });
  const old = await side(false, data), a: string[] = [];
  try { pilot(old, 6000, a); } finally { old.live.dispose(); }
  const riders = a.findIndex(row => / fight ph1 /.test(row) && / r[-\d]/.test(row)), at = riders < 0 ? 3000 : Number(a[riders + 120]?.split(' ')[1] ?? 3000);
  const unworded = (rows: readonly string[]): string[] => rows.map(row => row.slice(0, row.lastIndexOf(' v')));
  try {
    for (const tick of [1500, at]) {
      const oldAgain = await resumed(false, data, tick, 6000), lawAgain = await resumed(true, data, tick, 6000, true);
      compare(unworded(a), unworded(lawAgain)); compare(oldAgain, lawAgain);
    }
    expect(lawScopes.length).toBe(4);
  } finally { for (const scope of lawScopes.splice(0)) scope.dispose(); }
}, 900_000);

// HA18 step 2 (lane titan-11): the brain as the product ships it. Nalati's `king,titan` build stands the Titan's brain
// from its own `storm-titan` row (its module titan's, its points the row's, its fight naming no attack program); the off
// build runs the old fight. Tick for tick to the win and the reward, alone and with a second player, and saved mid-fight.
test.skipIf(!TITAN_BUILDS)('HA18 titan room: the product\'s brain stands the old fight tick for tick, alone and with a second player, to the reward', async () => {
  const product = input('nalati-titan-off').product;
  if (product === undefined) throw new Error('No product');
  const data = await readArenaScriptData(product, { fight: 'combat/titan-fight.json', geometry: GEOMETRY });
  for (const bot of [false, true]) {
    const old = await side(false, data, undefined, false, bot, false, 'nalati-titan-off'), law = await side(true, data, undefined, false, bot, false, 'nalati-titan');
    const a: string[] = [], b: string[] = [];
    try {
      expect(openArenaOf(law.live.host)).toBeUndefined();
      const held = { blade: false };
      pilot(old, 6000, a, held); toTheReward(old, a, 6000, held);
      held.blade = false; pilot(law, 6000, b, held); toTheReward(law, b, 6000, held);
      expect(a.at(-1)).toMatch(/"rewardTaken":true/);
      compare(a, b);
    } finally { old.live.dispose(); law.live.dispose(); }
  }
}, 900_000);

test.skipIf(!TITAN_BUILDS)('HA18 titan room: the product\'s brain saved mid-fight and opened again plays on as the unbroken one', async () => {
  const product = input('nalati-titan-off').product;
  if (product === undefined) throw new Error('No product');
  const data = await readArenaScriptData(product, { fight: 'combat/titan-fight.json', geometry: GEOMETRY });
  const old = await side(false, data, undefined, false, false, false, 'nalati-titan-off'), a: string[] = [];
  try { pilot(old, 6000, a); } finally { old.live.dispose(); }
  const riders = a.findIndex(row => / fight ph1 /.test(row) && / r[-\d]/.test(row)), at = riders < 0 ? 3000 : Number(a[riders + 120]?.split(' ')[1] ?? 3000);
  const unworded = (rows: readonly string[]): string[] => rows.map(row => row.slice(0, row.lastIndexOf(' v')));
  for (const tick of [1500, at]) {
    const oldAgain = await resumed(false, data, tick, 6000, false, 'nalati-titan-off'), lawAgain = await resumed(true, data, tick, 6000, false, 'nalati-titan');
    compare(unworded(a), unworded(lawAgain)); compare(oldAgain, lawAgain);
  }
}, 900_000);

/** A world on `slug` opened as a server opens one whose save it refused (HOST-AUDIT HA29): fresh, its progress carried;
 *  what its arena stands as: the boss, the Titan's record, the reward standing. */
async function carried(slug: string, refused: SimHost): Promise<{ readonly record: unknown[]; readonly brain: boolean; readonly dispose: () => void }> {
  const saved = decodeSimSnapshot(serializeSimSnapshot(snapshotSimHostBytes(refused))), build = input(slug);
  if (build.product === undefined) throw new Error('No product');
  const cell = await openCellWorld({ instance: build.shard.identity.slug }, { shard: build.shard, assets: build.assets, rapier: build.rapier, product: build.product }, undefined,
    { saves: new SaveStore({ local: null, session: null }), lone: true, wholeSolids: true }, saved);
  expect(cell.adopt(saved)).toBe(true);
  // the record a refused save carries is its flags (the records' own field is the save's continuation, not carried)
  const host = cell.host, brain = openArenaBrainOf(host), old = openArenaOf(host), flags = [...host.flags.all].filter(flag => /titan/u.test(flag)).sort();
  const record = brain !== undefined ? [brain.encounter.boss.state, flags, brain.rewardPoint() === null]
    : old !== undefined ? [old.boss.state, flags, old.rewardPrompt() === null] : undefined;
  if (record === undefined) throw new Error('No arena');
  return { record, brain: brain !== undefined, dispose: () => { cell.dispose(); } };
}

// HA18 step 3 (lane titan-11): saves across the switch, as the King's (W4 king-full-7). A room save holds the old
// fight's continuation on one build and the brain's on the other, so the exact restore is refused (its registrations differ); a server then
// opens the world fresh with the save's progress (HA29, `carryRefusedNativeProgress`), and the other build stands the
// arena as the save's own build does: the Titan beaten and paid, no reward standing.
test.skipIf(!TITAN_BUILDS)('HA18 titan room: across the switch a save is refused by name, and its record carries as on its own build (HA29), both ways', async () => {
  const product = input('nalati-titan-off').product;
  if (product === undefined) throw new Error('No product');
  const data = await readArenaScriptData(product, { fight: 'combat/titan-fight.json', geometry: GEOMETRY });
  for (const [from, to] of [[false, true], [true, false]] as const) {
    const slug = (on: boolean): string => on ? 'nalati-titan' : 'nalati-titan-off';
    const before = await side(from, data, undefined, false, false, false, slug(from)), opened: { dispose: () => void }[] = [];
    try {
      const out: string[] = [], held = { blade: false };
      pilot(before, 6000, out, held); toTheReward(before, out, 6000, held);
      expect(out.at(-1), 'beaten and paid before the switch').toMatch(/"rewardTaken":true/);
      await expect(open(slug(to), snapshotSimHostBytes(before.live.host))).rejects.toThrow(/Snapshot instance registrations do not match/u);
      const own = await carried(slug(from), before.live.host); opened.push(own);
      const other = await carried(slug(to), before.live.host); opened.push(other);
      expect(own.record[1], 'the beaten record carries').toEqual(expect.arrayContaining([expect.stringMatching(/storm-titan/u)]));
      expect(other.record).toEqual(own.record);
      expect([own.brain, other.brain], 'each run by its build\'s own fight').toEqual([from, to]);
    } finally { before.live.dispose(); for (const side of opened) side.dispose(); }
  }
}, 900_000);
