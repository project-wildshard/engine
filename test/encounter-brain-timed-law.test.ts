import { expect, test } from 'vitest';
import { Vector3 } from 'three';
import * as v from 'valibot';
import { EncounterPatrolSchema } from '@wildshard/format/encounterRows';
import { RngService } from '../src/shared/engine/core/rng';
import { PatrolLaw } from '../src/shared/game/boss/patrolLaw';
import { ReturnProgram } from '../src/shared/game/population/returnProgram';
import { brainFight, type BrainFight, type BrainProgram, type EncounterBody, type EncounterPorts } from '../src/server/engine/ai/encounterBrain';
import { liveNight as nightInput } from './fixtures/livePlains';
import { withWeatherWitness } from './fixtures/weatherInlineWitness';
import { RIDER_LAW, TIMED_RIDERS, riderKey, timedBrain, timedReference } from './helpers/timedLawReference';

// HOST-AUDIT HA18 (lane nal-fights): the night patrol's old law (PatrolLaw and the host's ordered effects) against the
// same law as a bodiless encounter brain (test/helpers/timedLawReference.ts), over the same projections and twin
// streams, step by step: every rider's law and steering memory, the roster, the kills, each arrow's aim and each tear,
// through a kill, the player riding in among them, a held cycle and the dawn, and a save of the brain mid-patrol.
const night = withWeatherWitness(nightInput);
const SEAT = 1, LIFT = 0.2;
const patrol = { ...v.parse(EncounterPatrolSchema, night.patrol), actors: { kind: 'orchard-watch', variant: 'scout', leader: 'warden', count: 3, herd: -2,
  player: { x: 'px', z: 'pz' }, target: { x: 'tx', z: 'tz' }, steering: { turn: 'turn', tx: 'tx', tz: 'tz', v: 'v' } } };

interface Body extends EncounterBody { readonly entityId: string; readonly variant: string; herd: number; alive: boolean }
function body(id: string, x: number, z: number, yaw: number, variant: string): Body {
  return { entityId: id, variant, herd: 0, position: new Vector3(x, 2, z), yaw, hp: 10, maxHp: 10, alive: true, hidden: false, mem: {}, attackPhase: -1, scale: 1,
    lookTarget: new Vector3(), lookWeight: 0, startAttack: () => undefined, cancelAttack: () => undefined, setMotion: () => undefined, place: () => undefined,
    headWorld: out => out.copy(new Vector3()), applyDamage: () => false };
}
const round = (n: number): number => Math.round(n * 1e9) / 1e9;

/** The old side: the bare law and the host's effects (retire in reverse, the tear at a dying rider's seat, each shot aimed). */
function oldSide(seed: number) {
  const rng = new RngService(); rng.seed(seed);
  const player = { position: new Vector3(0, 2, 30) }, bodies: Body[] = [], said: string[] = [];
  const law = new PatrolLaw<Body, null>(patrol, night.motion, ReturnProgram.page(night.program), { player, random: rng.stream('ai'), aimRandom: () => rng.stream('ai'), present: () => null });
  law.attachActors({ factory: { model: () => undefined }, spawn: (_k, x, z, yaw, variant) => { const b = body(String(bodies.length), x, z, yaw, variant); bodies.push(b); return b; }, retire: a => { a.hidden = true; } });
  const step = (dt: number, hold: number, isNight: number): void => {
    const effects = law.step(dt, { hold, night: isNight });
    for (let i = law.riders.length - 1; i >= 0; i--) {
      const r = law.riders[i]; if (r === undefined) continue;
      const effect = effects.get(r);
      if (effect?.['retire'] === 1) { said.push(`retire ${r.a.entityId}`); law.retire(i); continue; }
      if ((r.law.state['dying'] ?? 0) > 0) said.push(`tear ${r.a.entityId}`);
      if (r.law.state['dead'] === 1 || r.a.hidden) continue;
      if (effect?.['shoot'] === 1) {
        const from = r.a.position.clone(); from.y += SEAT + LIFT * r.a.scale;
        const out = law.aim('aim', from);
        said.push(`shot ${r.a.entityId} ${[out['dx'] ?? 0, out['dy'] ?? 0, out['dz'] ?? 0].map(round).join(',')}`);
      }
    }
  };
  const riders = () => law.riders.map(r => ({ id: r.a.entityId, variant: r.a.variant, hidden: r.a.hidden, law: { ...r.law.state }, mem: { ...r.a.mem }, slot: r.slot }));
  // what other fights borrow: a quiet rider alone (the Titan's), a line (a captain's), a rider dissolved
  const borrow = {
    rider: (x: number, z: number, yaw: number): void => { law.spawnRider({ x, z, yaw, variant: patrol.actors.variant, quiet: true }); },
    line: (count: number): void => { law.spawnLine({ count, captain: true }); },
    dissolve: (id: string): void => { const a = bodies.find(b => b.entityId === id); if (a !== undefined) law.dissolve(a); },
  };
  return { player, bodies, said, step, riders, borrow, kills: () => law.killsTonight };
}

/** The brain side: the same law as a bodiless brain, its riders adds, its arrows and tear the host's ports. */
function brainSide(seed: number, wrap: (program: BrainProgram) => BrainProgram = program => program) {
  const rng = new RngService(); rng.seed(seed);
  const player = { position: new Vector3(0, 2, 30) }, bodies: Body[] = [], said: string[] = [], clock = { night: 1 };
  const brain = timedBrain(patrol, night.motion, 'combat/timed-encounters.json');
  const program = wrap(timedReference(patrol, night.motion, ReturnProgram.page(night.program), { phases: ['night'], aim: 'aim' }));
  const seatOf = (a: Body, out: Vector3): Vector3 => out.copy(a.position).setY(a.position.y + SEAT);
  const ports: EncounterPorts<Body> = {
    arena: { floorAt: () => 2, pile: () => undefined, clear: () => undefined, drain: () => undefined, inArena: () => true, seal: () => undefined },
    body: { spawn: () => { throw new Error('a bodiless brain stands no body'); }, retire: a => { said.push(`retire ${a.entityId}`); a.hidden = true; }, bind: () => undefined, ready: () => undefined },
    spawnAdd: (variant, x, z, yaw) => { const b = body(String(bodies.length), x, z, yaw, brain.variants?.[variant] ?? '?'); b.herd = patrol.actors.herd; bodies.push(b); return b; },
    player: { position: player.position, dash: () => undefined }, hurt: () => undefined, cut: () => false, hazard: () => undefined, rng: () => 0, feed: () => undefined,
    views: { shot: () => undefined, tear: (x = 0, y = 0, z = 0) => { const a = bodies.find(b => b.position.x === x && b.position.z === z && b.position.y + SEAT === y); said.push(`tear ${a?.entityId ?? '?'}`); } },
    rewardPoint: () => new Vector3(), respawnPoint: () => ({ pos: new Vector3(), yaw: 0 }),
    state: () => 'dormant', arm: () => undefined, night: () => clock.night, dayPhase: () => clock.night === 1 ? 4 : 1,
    arrows: { seat: seatOf, from: (a, out) => seatOf(a, out).setY(out.y + LIFT * a.scale), loose: (a, _from, dir) => { said.push(`shot ${a.entityId} ${dir.toArray().map(round).join(',')}`); } },
  };
  const random = rng.stream('ai');
  let fight: BrainFight<Body> = brainFight({ brain, hazards: [], ground: 2 }, program, random, ports);
  const step = (dt: number, hold: number, isNight: number): void => {
    clock.night = isNight;
    const column = fight.lane.column('hold');
    if (column === undefined) throw new Error('hold');
    column.set(hold);
    fight.presence(dt);
  };
  const riders = () => {
    const on = [...Array(TIMED_RIDERS).keys()].filter(k => fight.lane.column(riderKey(k, 'on'))?.get() === 1)
      .sort((x, y) => (fight.lane.column(riderKey(x, 'seq'))?.get() ?? 0) - (fight.lane.column(riderKey(y, 'seq'))?.get() ?? 0));
    const adds = fight.adds();
    expect(adds.length).toBe(on.length);
    return on.map((k, i) => {
      const a = adds[i]; if (a === undefined) throw new Error('add');
      return { id: a.entityId, variant: a.variant, hidden: a.hidden, law: Object.fromEntries(RIDER_LAW.map(name => [name, fight.lane.column(riderKey(k, name))?.get()])),
        mem: { ...a.mem }, slot: fight.lane.column(riderKey(k, 'slot'))?.get() };
    });
  };
  /** Save the brain (its memory and its adds by id) and stand it again from the save, over the same bodies and stream. */
  const save = (): void => {
    const saved = JSON.parse(JSON.stringify(fight.continuation(a => a.entityId))) as unknown;
    fight = brainFight({ brain, hazards: [], ground: 2 }, program, random, ports);
    fight.restore(saved, id => bodies.find(b => b.entityId === id) ?? null);
  };
  const borrow = {
    rider: (x: number, z: number, yaw: number): void => { fight.ask(1, 8, { x, y: yaw, z }); },
    line: (count: number): void => { fight.ask(2, count, { x: 0, y: 1, z: 0 }); },
    dissolve: (id: string): void => { const a = bodies.find(b => b.entityId === id); if (a !== undefined) fight.ask(3, fight.addHandle(a)); },
  };
  return { player, bodies, said, step, riders, save, borrow, kills: () => fight.lane.column('kills')?.get() };
}

function run(saveAt?: number, wrap?: (program: BrainProgram) => BrainProgram) {
  const old = oldSide(4242), brain = brainSide(4242, wrap), dt = 1 / 60;
  let tick = 0;
  const frame = (hold: number, isNight: number): void => {
    old.step(dt, hold, isNight); brain.step(dt, hold, isNight); tick++;
    expect(brain.kills(), `kills at ${tick}`).toBe(old.kills());
    expect(brain.riders(), `riders at ${tick}`).toEqual(old.riders());
    expect(brain.said, `said at ${tick}`).toEqual(old.said);
    if (tick === saveAt) brain.save();
  };
  for (let i = 0; i < 240; i++) frame(0, 1);
  expect(old.riders().length).toBeGreaterThan(0);
  // a borrowed quiet rider rides with them a while, then is dissolved
  old.borrow.rider(-40, 10, 0.5); brain.borrow.rider(-40, 10, 0.5);
  for (let i = 0; i < 60; i++) frame(0, 1);
  const quiet = old.bodies.at(-1)?.entityId ?? '';
  old.borrow.dissolve(quiet); brain.borrow.dissolve(quiet);
  // a rider falls in both worlds; then the player rides in among them, the cycle held; then dawn dissolves the line
  const victim = old.bodies[0], twin = brain.bodies[0];
  if (victim === undefined || twin === undefined) throw new Error('Missing rider');
  victim.alive = false; twin.alive = false;
  for (let i = 0; i < 240; i++) frame(1, 1);
  // up on the plateau, 20 m from a live rider: the line engages and looses
  const near = old.bodies[1];
  if (near === undefined) throw new Error('Missing rider');
  old.player.position.set(near.position.x - 20, 20, near.position.z); brain.player.position.copy(old.player.position);
  for (let i = 0; i < 360; i++) frame(1, 1);
  for (let i = 0; i < 720; i++) frame(0, 0);
  // the next night stands a new line, and a captain's line of two rides beside it
  for (let i = 0; i < 300; i++) frame(0, 1);
  old.borrow.line(2); brain.borrow.line(2);
  for (let i = 0; i < 300; i++) frame(0, 1);
  return { old, brain };
}

test('HA18 timed: the patrol as a brain plays the old law step for step, shots and tears alike', () => {
  const { old, brain } = run();
  expect(old.said.filter(line => line.startsWith('shot')).length).toBeGreaterThan(0);
  expect(old.said.filter(line => line.startsWith('retire')).length).toBeGreaterThan(0);
  expect(brain.bodies.length).toBe(old.bodies.length);
  expect(old.bodies.length).toBeGreaterThan(3);
  console.info(`timed compare: ${old.said.filter(line => line.startsWith('shot')).length} shots, ${old.said.filter(line => line.startsWith('tear')).length} tears, ${old.said.filter(line => line.startsWith('retire')).length} retired, ${old.bodies.length} riders`);
}, 120_000);

test('HA18 timed: saved mid-patrol and stood again, the brain plays on alike', () => {
  run(270); run(700); run(1500); run(2300);
}, 120_000);

test('HA18 timed: a deliberate break in the brain turns the compare red', () => {
  // the shot entry's aim nudged by a millimetre
  const nudged = (program: BrainProgram): BrainProgram => ({ prepare: (signal, observations, random) => {
    const out = program.prepare(signal, observations, random);
    return signal === 'shot' ? { ...out, values: { ...out.values, 'verb.0.1': (out.values['verb.0.1'] ?? 0) + 1e-3 } } : out;
  } });
  expect(() => run(undefined, nudged)).toThrow(/said at/u);
  // a rider's steering late by one step: its memory written before its line moved
  const late = (program: BrainProgram): BrainProgram => ({ prepare: (signal, observations, random) => {
    const out = program.prepare(signal, observations, random);
    return signal === 'presence' ? { ...out, values: Object.fromEntries(Object.entries(out.values).filter(([key]) => !/^r\d\.tx$/u.test(key))) } : out;
  } });
  expect(() => run(undefined, late)).toThrow(/riders at/u);
}, 120_000);
