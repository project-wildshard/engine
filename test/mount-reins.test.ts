import { readFileSync } from 'node:fs';
import { zlibSync } from 'fflate';
import { expect, test } from 'vitest';
import { lendNalatiPasture, NALATI_RIDING_PROGRAMS as programs } from './fixtures/engine-lift/pins';
import fixtureBrains from './fixtures/engine-lift/brains.json' with { type: 'json' };
import { SIM_LEVEL } from './fixtures/sim-level/level';
import { SIM_CREATURE_RECIPE } from '../src/test/game/creatureRecipe';
import { installMountedPlayer } from '@wildshard/engine/game/riding/native';
import { installDeclaredRiding, type DeclaredRiding } from '../src/server/game/shardfile/declaredRiding';
import { taggedRoads } from '../src/shared/game/riding/mountSession';
import { NativeGroupCollection } from '@wildshard/engine/game/shardfile/groupRuntime';
import { HerdBrain, type HerdPorts } from '@wildshard/engine/ai/herd';
import { PackBrain, type PackPrey } from '@wildshard/engine/ai/pack';
import { AnimalSim } from '@wildshard/engine/entities/AnimalSim';
import { loadRapier } from '@wildshard/engine/physics/rapier';
import { CharacterMotor } from '@wildshard/engine/physics/CharacterMotor';
import { createSimHost, type SimCommand, type SimHost, type SimLevel } from '@wildshard/engine/sim';
import { leadCommands, leadPlayer } from '@wildshard/engine/sim/leadPlayer';
import { restoreSimHost } from '@wildshard/engine/sim/restore';
import { snapshotSimHost } from '@wildshard/engine/sim/snapshot';
import { nativeGroupBrain } from '@wildshard/format/groupBrains';
import { Rng } from '@wildshard/format/seededRng';
import { legacyDouble } from '@wildshard/engine/test/FakeGame';
import type { Shardfile } from '@wildshard/format/shardSchema';

// HOST-AUDIT HA17 (lane w2-nalati): the reins' own reads on a declared mount, each against the old ride law on the same
// engine: the stride a spur is scored against, the roads the reins keep to, and the charge that throws a galloping rider.
const rapier = await loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm')));
const SPECIES = 'fixture.boar', HERDS = 'fixture.herds';
/** The old ride law's own gait speeds and stride (a mount row's are the same numbers). */
const GAITS = { walk: 1.8, trot: 4.5, canter: 8.5, gallop: 13 }, STRIDE = { trot: 3, gallop: 6.4 };
/** Two road lines: one down x = 0, and a short spur off it at z = 0. */
const ROADS: [number, number][][] = [[[0, 120], [0, 40], [0, 0], [0, -200]], [[0, 0], [-30, -20]]];
const TAGS = { tags: [{ id: 'road', meaning: 'a road the reins keep to' }],
  points: [...ROADS.flatMap((line, r) => line.map(([x, z], i) => ({ id: `road.${String(r)}.${String(i)}`, at: [x, 0, z], tags: ['road'] })))],
  links: ROADS.flatMap((line, r) => line.slice(1).map((_, i) => ({ from: `road.${String(r)}.${String(i)}`, to: `road.${String(r)}.${String(i + 1)}`, tags: ['road'] }))) };
/** A wide flat ground, the boar beside the player facing down the road, and a second one standing 50 m down it. */
const charger = { ...SIM_CREATURE_RECIPE, id: 'boar:2', at: { x: 0.4, y: 0, z: -50 }, yaw: Math.PI };
const LEVEL: SimLevel = { ...SIM_LEVEL, quests: [], ground: { size: 500, height: 0 }, entities: [SIM_CREATURE_RECIPE, charger] };

const zero = zlibSync(new Uint8Array(16)), pond = { file: 'world/zero-pond.bin', bytes: zero }, wet = { file: 'world/zero-wet.bin', bytes: zero };
const channel = (file: string) => ({ type: 'f32' as const, count: 4, data: { file } });
/** The old law's rows: the same gaits, stride, roads and thrown hit, over a 500 m world with no water. */
const OLD = { step: 'fixture.saddle', herds: HERDS, kinds: [SIM_CREATURE_RECIPE.spec.kind], adopted: { kind: SIM_CREATURE_RECIPE.spec.kind, variant: 'tame' },
  mountable: ['boar:1'], speeds: GAITS, pose: { gait: STRIDE }, roads: ROADS,
  world: { res: 2, size: 500, water: -100, wet: channel(wet.file), pond: channel(pond.file) }, thrownDamage: 10, thrownLabel: 'Thrown from the saddle', program: programs.riding };

/** A dormant pack (a collection needs one) and a herd of the charger, which stampedes when `charging` says. */
function herdOf(host: SimHost): HerdBrain<AnimalSim> {
  const charge = host.entities.get('boar:2'); if (charge === undefined) throw new Error('Missing charger');
  const spec = nativeGroupBrain({ ...fixtureBrains.pack, id: 'fixture.pack', home: [0, 0], members: ['fixture.actor'] });
  if (spec.kind !== 'pack') throw new Error('Missing dormant fixture pack');
  const sample = SIM_LEVEL.entities[0]; if (sample === undefined) throw new Error('Missing dormant group member');
  const actor = new AnimalSim(sample.spec, sample.seed, sample.scale, 'fixture.group.actor', { heightAt: () => 0, random: () => .5, now: () => 0 });
  const random = new Rng(17), pack = new PackBrain<AnimalSim>([actor], 0, 0, spec, {
    sharedRng: () => random, environment: () => ({ playerFwdX: 0, playerFwdZ: -1, playerMounted: false, playerHealth01: 1, grassHeightAt: () => 0 }),
    visibility: () => 1, hearing: () => 10, downwind: () => false, inBounds: () => true, normalY: () => 1, register: () => undefined, bite: () => undefined,
  });
  const herd = new HerdBrain([charge], { walkSpeed: 1, trotSpeed: 2, gallopSpeed: 3, chargeSpeed: 3, sightRadius: 10, grazingSightRadius: 5,
    coneAngle: 1, hearing: [1, 2, 3, 4], alertThreshold: .5, flightMinDistance: 1, flightMaxDistance: 10,
    stallionVariant: 'guard', foalPrefix: 'young', snortCue: 'snort', neighCue: 'neigh', squealCue: 'squeal' }, legacyDouble<HerdPorts<AnimalSim>>({}));
  new NativeGroupCollection(host, [pack], [herd], new Map<string, AnimalSim>(), new Map<string, PackPrey>(), new WeakMap<PackPrey, string>(), [],
    new WeakMap<AnimalSim, PackBrain<AnimalSim>>(), { id: 'fixture:herds', herds: HERDS, firstRaid: 0 });
  return herd;
}
/** The declared mount's row: the same gaits, and the reins' reads this test turns on. */
function declaredRows(reins: object): Pick<Shardfile, 'rows'> {
  const rows: unknown = { species: [{ id: SPECIES, mount: { gaits: GAITS, ...reins } }] };
  return { rows: rows as Shardfile['rows'] };
}
interface Side { readonly host: SimHost; readonly herd: HerdBrain<AnimalSim>; readonly horse: AnimalSim; readonly declared: DeclaredRiding | null }
function side(old: boolean, reins: object): Side {
  const host = createSimHost(LEVEL, { rapier });
  for (const a of host.entities.values()) a.species = SPECIES;
  const herd = herdOf(host), horse = host.entities.get('boar:1'); if (horse === undefined) throw new Error('Missing horse');
  // a roster body has no capsule of its own under the old law (the declared mount stands its own aside as it is ridden)
  if (old && horse.motor instanceof CharacterMotor) horse.motor.setEnabled(false);
  let declared: DeclaredRiding | null = null;
  if (old) { lendNalatiPasture(host.scope); installMountedPlayer(host, OLD, pond, wet); }
  else declared = installDeclaredRiding(host, declaredRows(reins), () => false, { tags: TAGS });
  return { host, herd, horse, declared };
}
function mount(s: Side, old: boolean): void {
  if (old) {
    const { mountedPlayerOf } = oldLaw; const seat = mountedPlayerOf(s.host); if (seat?.mount('boar:1') !== true) throw new Error('The old law refused the mount');
  } else if (s.declared?.mount(leadPlayer(s.host).id, 'boar:1') !== true) throw new Error('The declared mount refused');
}
const oldLaw = await import('@wildshard/engine/game/riding/native');
/** Reins: the stick forward; GALLOP tapped on and off (the spur) after the first second, held from the fourth, and the
 *  stick a little right from the eighth. */
function reins(tick: number): SimCommand {
  const sprint = tick > 240 || (tick > 60 && tick % 24 < 6);
  return { commandVersion: 1, steer: { keyX: 0, keyY: 0, stickX: tick > 480 ? 0.25 : 0, stickY: 1 }, sprint, moveX: 0, moveZ: 0, yaw: 0 };
}
const f = (n: number) => n.toFixed(9);
/** Each tick's mount and rider place, the rider's health, and whether a ride still holds. */
function trace(s: Side, ticks: number, from = 0): string[] {
  const rows: string[] = [];
  for (let tick = from; tick < from + ticks; tick++) {
    s.host.step(leadCommands(s.host, reins(tick)));
    const p = leadPlayer(s.host);
    rows.push(`${String(tick)} ${f(s.horse.position.x)},${f(s.horse.position.z)} ${f(p.position.x)},${f(p.position.z)} ${f(p.health.attributes.health)} ${p.modes.current()}`);
  }
  return rows;
}
const firstDiffer = (a: readonly string[], b: readonly string[]) => a.findIndex((row, i) => row !== b[i]);

test('HA17: a declared mount with the old stride, roads and thrown hit rides the old law tick for tick', () => {
  const reinsRows = { stride: STRIDE, roads: 'road', thrown: { damage: OLD.thrownDamage, label: OLD.thrownLabel } };
  const a = side(true, {}), b = side(false, reinsRows);
  try {
    mount(a, true); mount(b, false);
    const ta = trace(a, 600), tb = trace(b, 600);
    expect(firstDiffer(ta, tb), `old ${ta[firstDiffer(ta, tb)] ?? ''} / new ${tb[firstDiffer(ta, tb)] ?? ''}`).toBe(-1);
    expect(Math.abs(a.horse.position.x), 'the road held the drift right').toBeLessThan(4);
  } finally { a.host.dispose(); b.host.dispose(); }
});

test('HA17: without its stride the same ride scores no spur and drifts apart', () => {
  const a = side(true, {}), b = side(false, { roads: 'road', thrown: { damage: OLD.thrownDamage, label: OLD.thrownLabel } });
  try {
    mount(a, true); mount(b, false);
    expect(firstDiffer(trace(a, 600), trace(b, 600))).toBeGreaterThan(0);
  } finally { a.host.dispose(); b.host.dispose(); }
});

test('HA17: a stampeding body in the way throws a galloping rider (the old law never did: capsules name bodies by id)', () => {
  const reinsRows = { stride: STRIDE, roads: 'road', thrown: { damage: OLD.thrownDamage, label: OLD.thrownLabel }, dismount: RULES.dismount };
  const a = side(true, {}), b = side(false, reinsRows);
  try {
    for (const s of [a, b]) { s.herd.stampeding = true; s.herd.mode = 'flee'; }
    mount(a, true); mount(b, false);
    const ta = trace(a, 600), tb = trace(b, 600);
    // the old law's stampede took only a body as the capsule's owner, and a body's own capsule names it by id: no throw
    expect(ta.every(row => row.endsWith(' ride')), 'the old law kept its rider').toBe(true);
    const thrown = tb.findIndex(row => row.endsWith(' foot'));
    expect(thrown, 'the declared mount threw its rider at the charger').toBeGreaterThan(300);
    expect(firstDiffer(ta, tb), 'the same ride up to the charge').toBeGreaterThan(300);
    expect(firstDiffer(ta, tb)).toBeLessThanOrEqual(thrown);
    expect(leadPlayer(b.host).health.attributes.health).toBe(leadPlayer(a.host).health.attributes.health - OLD.thrownDamage);
    // thrown clear to the mount's side, the row's `thrown` metres from where it stood
    const [, horse = '', rider = ''] = (tb[thrown] ?? '').split(' '), [hx = 0, hz = 0] = horse.split(',').map(Number), [px = 0, pz = 0] = rider.split(',').map(Number);
    expect(Math.hypot(px - hx, pz - hz)).toBeGreaterThan(RULES.dismount.thrown - 0.5);
  } finally { a.host.dispose(); b.host.dispose(); }
});

test('HA17: a mount without a thrown hit is never thrown by a charge', () => {
  const b = side(false, { stride: STRIDE, roads: 'road' });
  try {
    b.herd.stampeding = true; b.herd.mode = 'flee';
    mount(b, false);
    expect(trace(b, 600).every(row => row.endsWith(' ride'))).toBe(true);
  } finally { b.host.dispose(); }
});

test('HA17: a stride saves with the ride and restores tick for tick', () => {
  const b = side(false, { stride: STRIDE, roads: 'road' });
  let restored: SimHost | undefined;
  try {
    mount(b, false); trace(b, 90);
    const snapshot = snapshotSimHost(b.host);
    expect(JSON.stringify(snapshot)).toContain('strides');
    restored = restoreSimHost(LEVEL, { rapier }, snapshot, fresh => { for (const a of fresh.entities.values()) a.species = SPECIES; herdOf(fresh); installDeclaredRiding(fresh, declaredRows({ stride: STRIDE, roads: 'road' }), () => false, { tags: TAGS }); });
    const again: Side = { host: restored, herd: b.herd, horse: restored.entities.get('boar:1') ?? b.horse, declared: null };
    expect(firstDiffer(trace(b, 120, 90), trace(again, 120, 90))).toBe(-1);
  } finally { restored?.dispose(); b.host.dispose(); }
});

/** The old law's riding program's own numbers (the shard's ride rules file), as a mount row's dismount and spook. */
const RULES = { dismount: { side: 1.15, thrown: 2.2 },
  spook: { signals: ['scare', 'lightning'], near: 12, far: 35, long: 2.2, short: 1.5, bite: { signal: 'rider-bitten', seconds: 0.9 } } };
/** A ride with creature signals on set ticks, then a dismount; each tick's places, and the rider's place after. */
function spooked(s: Side, old: boolean): string[] {
  const signals = new Map([[150, { name: 'scare', dx: 0.5, dz: -8 }], [260, { name: 'lightning', dx: 6, dz: -20 }], [330, { name: 'rider-bitten', dx: 1, dz: 1 }],
    [380, { name: 'lightning', dx: 30, dz: -30 }], [420, { name: 'howl', dx: 1, dz: -2 }]]);
  const rows: string[] = [];
  for (let tick = 0; tick < 460; tick++) {
    const at = signals.get(tick);
    if (at !== undefined) s.host.events.emit('creature.signal', { name: at.name, x: s.horse.position.x + at.dx, z: s.horse.position.z + at.dz });
    rows.push(...trace(s, 1, tick));
  }
  if (old) oldLaw.mountedPlayerOf(s.host)?.dismount(); else s.declared?.dismount(leadPlayer(s.host).id);
  // the freed body stands on its own capsule again (the declared mount hands it back; a room's body sync does for the old law)
  if (old && s.horse.motor instanceof CharacterMotor) { s.horse.motor.resetAt(s.horse.position); s.horse.motor.setEnabled(true); }
  const p = leadPlayer(s.host);
  rows.push(`dismounted ${f(p.position.x)},${f(p.position.y)},${f(p.position.z)} ${p.modes.current()}`);
  rows.push(...trace(s, 30, 460));
  return rows;
}

test('HA17: a declared mount\'s dismount side and spook play the old law\'s riding program tick for tick', () => {
  const a = side(true, {}), b = side(false, { stride: STRIDE, roads: 'road', ...RULES });
  try {
    mount(a, true); mount(b, false);
    const ta = spooked(a, true), tb = spooked(b, false), at = firstDiffer(ta, tb);
    expect(at, `old ${ta[at] ?? ''} / new ${tb[at] ?? ''}`).toBe(-1);
  } finally { a.host.dispose(); b.host.dispose(); }
});

test('HA17: without its spook the same signals leave the mount on its line', () => {
  const a = side(true, {}), b = side(false, { stride: STRIDE, roads: 'road', dismount: RULES.dismount });
  try {
    mount(a, true); mount(b, false);
    expect(firstDiffer(spooked(a, true), spooked(b, false))).toBeGreaterThan(140);
  } finally { a.host.dispose(); b.host.dispose(); }
});

test('HA17: road lines come from a tag\'s links in declared order', () => {
  expect(taggedRoads(TAGS, 'road')).toEqual(ROADS);
  expect(taggedRoads(TAGS, 'lane')).toEqual([]);
  expect(taggedRoads(undefined, 'road')).toEqual([]);
  // a link to a point riding a piece is in two frames at once: no road
  const deck = { ...TAGS, points: [...TAGS.points, { id: 'deck', at: [15, 0, 0], on: { piece: 'raft' }, tags: ['road'] }],
    links: [...TAGS.links, { from: 'road.0.0', to: 'deck', tags: ['road'] }] };
  expect(taggedRoads(deck, 'road')).toEqual(ROADS);
});
