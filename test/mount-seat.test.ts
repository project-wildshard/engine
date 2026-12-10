import { readFileSync } from 'node:fs';
import { zlibSync } from 'fflate';
import { expect, test } from 'vitest';
import { lendNalatiPasture, NALATI_RIDING_PROGRAMS as programs } from './fixtures/engine-lift/pins';
import fixtureBrains from './fixtures/engine-lift/brains.json' with { type: 'json' };
import { SIM_LEVEL } from './fixtures/sim-level/level';
import { SIM_CREATURE_RECIPE } from '../src/test/game/creatureRecipe';
import { installMountedPlayer } from '@wildshard/engine/game/riding/native';
import { mountSeatOf, type MountSeat } from '../src/server/game/riding/mountSeat';
import { DECLARED_RIDE_STEP, installDeclaredRiding, type DeclaredRiding } from '../src/server/game/shardfile/declaredRiding';
import { adoptMountedSeats } from '../src/server/game/shardfile/declaredMountStep';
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

// HOST-AUDIT HA17 (lane w2-nalati): a host that lends the declared mount its saddle list keeps the old ride law's seats:
// the walk's crouch and sprint on foot, one body a seat across rides (its steed and wind), the herd's ridden slot and
// the rear and buck memory, the bond rules (a claimed body is its owner's) and the saves, each against the old law.
const rapier = await loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm')));
const SPECIES = 'fixture.boar', HERDS = 'fixture.herds';
const GAITS = { walk: 1.8, trot: 4.5, canter: 8.5, gallop: 13 }, STRIDE = { trot: 3, gallop: 6.4 };
const RULES = { dismount: { side: 1.15, thrown: 2.2 } };
/** The saddled body beside the player, a herd mate 30 m off, and a second saddled body. */
const mate = { ...SIM_CREATURE_RECIPE, id: 'boar:2', at: { x: 30, y: 0, z: 0 }, yaw: 0 };
const spare = { ...SIM_CREATURE_RECIPE, id: 'boar:3', at: { x: -4, y: 0, z: 2 }, yaw: 0 };
const LEVEL: SimLevel = { ...SIM_LEVEL, quests: [], ground: { size: 500, height: 0 }, entities: [SIM_CREATURE_RECIPE, mate, spare] };
const zero = zlibSync(new Uint8Array(16)), pond = { file: 'world/zero-pond.bin', bytes: zero }, wet = { file: 'world/zero-wet.bin', bytes: zero };
const channel = (file: string) => ({ type: 'f32' as const, count: 4, data: { file } });
const OLD = { step: 'fixture.saddle', herds: HERDS, kinds: [SIM_CREATURE_RECIPE.spec.kind], adopted: { kind: SIM_CREATURE_RECIPE.spec.kind, variant: 'tame' },
  mountable: ['boar:1', 'boar:3'], speeds: GAITS, pose: { gait: STRIDE }, roads: [],
  world: { res: 2, size: 500, water: -100, wet: channel(wet.file), pond: channel(pond.file) }, thrownDamage: 10, thrownLabel: 'Thrown', program: programs.riding };
const ROWS: unknown = { species: [{ id: SPECIES, kind: SIM_CREATURE_RECIPE.spec.kind, mount: { gaits: GAITS, stride: STRIDE, ...RULES } }] };

/** A dormant pack (a collection needs one) and a herd of the saddled body and its mate. */
function herdOf(host: SimHost): HerdBrain<AnimalSim> {
  const spec = nativeGroupBrain({ ...fixtureBrains.pack, id: 'fixture.pack', home: [0, 0], members: ['fixture.actor'] });
  if (spec.kind !== 'pack') throw new Error('Missing dormant fixture pack');
  const sample = SIM_LEVEL.entities[0]; if (sample === undefined) throw new Error('Missing dormant group member');
  const actor = new AnimalSim(sample.spec, sample.seed, sample.scale, 'fixture.group.actor', { heightAt: () => 0, random: () => .5, now: () => 0 });
  const random = new Rng(17), pack = new PackBrain<AnimalSim>([actor], 0, 0, spec, {
    sharedRng: () => random, environment: () => ({ playerFwdX: 0, playerFwdZ: -1, playerMounted: false, playerHealth01: 1, grassHeightAt: () => 0 }),
    visibility: () => 1, hearing: () => 10, downwind: () => false, inBounds: () => true, normalY: () => 1, register: () => undefined, bite: () => undefined,
  });
  const members = ['boar:1', 'boar:2'].map(id => { const a = host.entities.get(id); if (a === undefined) throw new Error(`Missing ${id}`); return a; });
  const herd = new HerdBrain(members, { walkSpeed: 1, trotSpeed: 2, gallopSpeed: 3, chargeSpeed: 3, sightRadius: 10, grazingSightRadius: 5,
    coneAngle: 1, hearing: [1, 2, 3, 4], alertThreshold: .5, flightMinDistance: 1, flightMaxDistance: 10,
    stallionVariant: 'guard', foalPrefix: 'young', snortCue: 'snort', neighCue: 'neigh', squealCue: 'squeal' }, legacyDouble<HerdPorts<AnimalSim>>({}));
  new NativeGroupCollection(host, [pack], [herd], new Map<string, AnimalSim>(), new Map<string, PackPrey>(), new WeakMap<PackPrey, string>(), [],
    new WeakMap<AnimalSim, PackBrain<AnimalSim>>(), { id: 'fixture:herds', herds: HERDS, firstRaid: 0 });
  return herd;
}
/** Each side's riding law: the old one, or the declared mount lent the same saddle list. */
function install(host: SimHost, old: boolean): DeclaredRiding | null {
  // a native body carries no species id: the declared mount finds its row by kind
  for (const a of host.entities.values()) { a.species = ''; if (a.motor instanceof CharacterMotor) { a.motor.dispose(); a.motor = null; } }
  herdOf(host);
  if (old) { lendNalatiPasture(host.scope); installMountedPlayer(host, OLD, pond, wet); return null; }
  return installDeclaredRiding(host, { rows: ROWS as Shardfile['rows'] }, () => false, { seats: { mountables: OLD.mountable, predicted: true } });
}
function side(old: boolean): SimHost { const host = createSimHost(LEVEL, { rapier }); install(host, old); return host; }
const seatOf = (host: SimHost): MountSeat => { const seat = mountSeatOf(host); if (seat === undefined) throw new Error('No seat'); return seat; };

/** On foot: forward with a sprint tapped, a crouch held a while; riding: the stick forward and GALLOP held (the steed drains). */
function command(tick: number): SimCommand {
  const sprint = tick % 50 < 30, crouch = tick % 200 > 140;
  return { commandVersion: 1, steer: { keyX: 0, keyY: 0, stickX: tick % 300 > 200 ? 0.3 : 0, stickY: 1 }, sprint, crouch, moveX: 0, moveZ: -1, yaw: 0 };
}
/** The seat's own moments: mount the first saddled body, let it go, take the spare, a thrown dismount, the first again. */
const MOMENTS = new Map<number, (seat: MountSeat) => void>([
  [60, seat => { seat.mount('boar:1'); }], [700, seat => { seat.dismount(); }], [760, seat => { seat.mount('boar:3'); }],
  [900, seat => { seat.dismount(true); }], [960, seat => { seat.mount('boar:1'); }], [1100, seat => { seat.dismount(); }]]);
const f = (n: number) => n.toFixed(9);
function trace(host: SimHost, from: number, to: number): string[] {
  const rows: string[] = [], herd = [...host.entities.values()];
  for (let tick = from; tick < to; tick++) {
    const seat = seatOf(host);
    MOMENTS.get(tick)?.(seat);
    host.step(leadCommands(host, command(tick)));
    const p = leadPlayer(host), { body, rider } = seat;
    const bodies = herd.map(a => `${a.entityId}:${f(a.position.x)},${f(a.position.z)}:${String(a.mem['ridden'] ?? '-')}${String(a.mem['rear'] ?? '-')}${String(a.mem['owned'] ?? '-')}`).join(' ');
    rows.push(`${String(tick)} ${f(p.position.x)},${f(p.position.y)},${f(p.position.z)} ${p.modes.current()} ${seat.horse?.entityId ?? '-'} steed ${f(body.steed)} ${String(body.winded)}`
      + ` crouch ${String(rider.crouching)} sprint ${String(rider.sprinting)} v ${f(rider.velocity.x)},${f(rider.velocity.z)} phase ${f(seat.phase('boar:1'))} ${bodies}`);
  }
  return rows;
}
const firstDiffer = (a: readonly string[], b: readonly string[]) => a.findIndex((row, i) => row !== b[i]);

test('HA17: lent seats ride, walk, keep their body and settle the herd as the old ride law does, tick for tick', () => {
  const a = side(true), b = side(false);
  try {
    const ta = trace(a, 0, 1200), tb = trace(b, 0, 1200), at = firstDiffer(ta, tb);
    expect(at, `old ${ta[at] ?? ''}\nnew ${tb[at] ?? ''}`).toBe(-1);
    // the ride happened, the steed carried from one body to the next, and the walk decided its crouch and sprint
    expect(ta.some(row => row.includes(' ride boar:3 '))).toBe(true);
    expect(ta.some(row => row.includes('crouch true'))).toBe(true);
    expect(ta.some(row => row.includes('sprint true'))).toBe(true);
    expect(Number(/steed (\S+)/u.exec(ta[759] ?? '')?.[1])).toBeLessThan(100);
  } finally { a.dispose(); b.dispose(); }
});

test('HA17: a claimed body is its owner\'s alone, and a herd\'s stallion is taken only to break it', () => {
  const b = side(false);
  try {
    const first = seatOf(b), other = b.addPlayer('bot.rider', { x: 2, y: 0, z: 0 }), theirs = mountSeatOf(b, other.id);
    if (theirs === undefined) throw new Error('No second seat');
    first.claim('boar:1');
    expect(theirs.canRide('boar:1')).toBe(false); expect(first.canRide('boar:1')).toBe(true);
    expect(theirs.mount('boar:2')).toBe(false); // not on the saddle list
    expect(theirs.mount('boar:2', true)).toBe(false); // a herd body, but not its stallion
    expect(theirs.mount('boar:3')).toBe(true); expect(first.canRide('boar:3')).toBe(false);
  } finally { b.dispose(); }
});

test('HA17: lent seats save mid-ride and on foot and go on tick for tick', () => {
  for (const at of [400, 730]) {
    const b = side(false);
    let restored: SimHost | undefined;
    try {
      trace(b, 0, at);
      const snapshot = snapshotSimHost(b);
      restored = restoreSimHost(LEVEL, { rapier }, snapshot, fresh => { install(fresh, false); });
      const ta = trace(b, at, at + 300), tb = trace(restored, at, at + 300), first = firstDiffer(ta, tb);
      expect(first, `from ${String(at)}: ${ta[first] ?? ''}\n${tb[first] ?? ''}`).toBe(-1);
    } finally { restored?.dispose(); b.dispose(); }
  }
});

test('HA17: a room saved under the old ride law, mid-ride and on foot, goes on in lent seats tick for tick', () => {
  for (const at of [400, 730]) {
    const a = side(true);
    let restored: SimHost | undefined;
    try {
      trace(a, 0, at);
      const snapshot = snapshotSimHost(a);
      expect(snapshot.adapters.some(entry => entry.id === OLD.step)).toBe(true);
      restored = restoreSimHost(LEVEL, { rapier }, snapshot, fresh => {
        const riding = install(fresh, false); if (riding === null) throw new Error('No declared mount');
        expect(adoptMountedSeats(fresh, riding, snapshot)).toEqual([OLD.step]);
      });
      const ta = trace(a, at, at + 300), tb = trace(restored, at, at + 300), first = firstDiffer(ta, tb);
      expect(first, `from ${String(at)}: ${ta[first] ?? ''}\n${tb[first] ?? ''}`).toBe(-1);
      // the next save is the declared step's own
      const ids = snapshotSimHost(restored).adapters.map(entry => entry.id);
      expect(ids).toContain(DECLARED_RIDE_STEP); expect(ids).not.toContain(OLD.step);
    } finally { restored?.dispose(); a.dispose(); }
  }
});
