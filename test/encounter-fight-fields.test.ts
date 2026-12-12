// oxlint-disable-next-line import/no-nodejs-modules -- Rapier is a shipped binary.
import { readFileSync } from 'node:fs';
import { beforeAll, expect, test } from 'vitest';
import { Vector3 } from 'three';
import { ENCOUNTER_BEGIN_VERB, PhaseEncounter, type PhaseEncounterPorts, type PhaseEncounterSpec } from '../src/server/engine/ai/phases';
import { loadRapier, type Rapier } from '../src/shared/engine/physics/rapier';
import { installDeclaredEncounters } from '../src/server/game/shard/declaredEncounters';
import { createSimHost, type SimCommand, type SimHost, type SimStrike } from '../src/server/engine/sim';
import { SIM_CREATURE_RECIPE } from '../src/test/game/creatureRecipe';
import { SIM_LEVEL } from './fixtures/sim-level/level';

// HOST-AUDIT HA18 (G10, format 0.96.0): an encounter row's fight fields: grace, modifiers, hazards, phase moves, the leash
// and resume, read by the one generic fight.
let rapier: Rapier;
beforeAll(async () => { rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm')); });

const ARENA = { x: 12, z: 12 }, BODY = SIM_CREATURE_RECIPE.id;
const LEVEL = { ...SIM_LEVEL, entities: [{ ...SIM_CREATURE_RECIPE, at: { x: ARENA.x, y: 0, z: ARENA.z } }] };
const BASE: PhaseEncounterSpec = { id: 'arena.beast', entity: BODY, kind: 'boss', panel: null, name: 'Beast', title: 'of the test', retry: 'Again',
  arena: { at: [ARENA.x, 0, ARENA.z], radius: 6 }, intro: 0.1, introShort: 0.1, respawn: { at: [-4, 0, -4], yaw: 1 },
  phases: [{ at: 1, name: 'I', caption: 'one', speed: 0, stopDistance: 1.2, turnRate: 6 }, { at: 0.5, name: 'II', caption: 'two', speed: 0, stopDistance: 1.2, turnRate: 6 }] };
const BURN: SimStrike = { id: 'burn', shape: { kind: 'point', radius: 2 }, windup: 0.2, active: 0.1, recover: 0.2, cooldown: 0, range: 2, damage: 7, tags: [] };
const PORTS: PhaseEncounterPorts = { saved: { defeated: false, rewardTaken: false, kills: 0 }, persist: () => undefined, reward: () => undefined,
  fight: { strike: id => id === 'burn' ? BURN : undefined } };
const still: SimCommand = { moveX: 0, moveZ: 0, yaw: 0 };
const tick = (host: SimHost, count = 1): void => { for (let i = 0; i < count; i++) host.step(new Map([...host.players.keys()].map(id => [id, still]))); };
function until(host: SimHost, done: () => boolean, limit = 1800): void { for (let i = 0; i < limit && !done(); i++) tick(host); expect(done()).toBe(true); }
function arena(extra: Partial<PhaseEncounterSpec>, ports: PhaseEncounterPorts = PORTS) {
  const host = createSimHost(LEVEL, { rapier }), lead = [...host.players.values()][0], body = host.entities.get(BODY);
  if (lead === undefined || body === undefined) throw new Error('No lead or body');
  const fight = new PhaseEncounter(host, { ...BASE, ...extra }, ports);
  lead.position.set(ARENA.x + 3, 0, ARENA.z); lead.motor.resetAt(lead.position);
  return { host, lead, body, fight };
}
const shoot = (host: SimHost, body: NonNullable<ReturnType<SimHost['entities']['get']>>, amount: number): void => {
  host.combat.hit({ source: 'env', sourceTags: ['actor.player'], target: body.combatActor(), amount, point: body.position.clone(), dir: new Vector3(), cause: { kind: 'test', label: 'test' } });
};

test('HA18: grace keeps the boss whole for its first seconds of fight, then blows land', () => {
  const { host, body, fight } = arena({ grace: 1 });
  try {
    until(host, () => fight.boss.state === 'fight');
    shoot(host, body, 1); tick(host);
    expect(body.hp, 'in grace').toBe(body.maxHp);
    tick(host, 61); shoot(host, body, 1); tick(host);
    expect(body.hp).toBeLessThan(body.maxHp);
  } finally { host.dispose(); }
});

test('HA18: an hp modifier picked for the run scales the boss\'s health', () => {
  const plain = arena({}), base = plain.body.maxHp; plain.host.dispose();
  const { host, body } = arena({ modifiers: { rows: [{ id: 'tough', label: 'Tough', hp: 2 }], pick: 1, key: 'run' } });
  try { expect(body.maxHp).toBe(base * 2); expect(body.hp).toBe(base * 2); } finally { host.dispose(); }
});

test('HA18: a phase starts its disc hazard, which strikes the players inside it every so often', () => {
  const { host, lead, body, fight } = arena({ hazards: [{ id: 'fire', shape: 'disc', radius: 5, strike: 'burn', every: 0.5 }],
    phases: [{ ...BASE.phases[0]!, hazards: ['fire'] }, BASE.phases[1]!] });
  try {
    until(host, () => fight.boss.state === 'fight');
    const before = lead.health.attributes.health;
    tick(host, 31);
    expect(lead.health.attributes.health).toBe(before - 7);
    expect(body.alive).toBe(true);
  } finally { host.dispose(); }
});

test('HA18 (format 0.113): a hazard with no period, a brain-driven one, is never stepped on a phase clock', () => {
  // 0.113 leaves `every` out only on a `drive: 'brain'` hazard, which no phase starts; one that reached the clock anyway stands idle
  const driven = { id: 'fire', shape: 'disc', radius: 5, strike: 'burn' } as unknown as NonNullable<PhaseEncounterSpec['hazards']>[number];
  const { host, lead, fight } = arena({ hazards: [driven], phases: [{ ...BASE.phases[0]!, hazards: ['fire'] }, BASE.phases[1]!] });
  try {
    until(host, () => fight.boss.state === 'fight');
    const before = lead.health.attributes.health;
    tick(host, 61);
    expect(lead.health.attributes.health).toBe(before);
  } finally { host.dispose(); }
});

test('HA18: a `full` resume sends a wipe back to the first phase; the default keeps the checkpoint', () => {
  for (const [mode, phase] of [['full', 0], ['phase', 1]] as const) {
    const { host, body, fight } = arena({ resume: { mode } });
    try {
      until(host, () => fight.boss.state === 'fight');
      shoot(host, body, body.maxHp * 0.6);
      until(host, () => fight.boss.phase === 1 && fight.boss.state === 'fight');
      expect(fight.retry()).toBe(true);
      expect([fight.boss.phase, fight.boss.checkpoint], mode).toEqual([phase, phase]);
    } finally { host.dispose(); }
  }
});

test('HA18: a drawn leash resets the fight past `leash` metres, not the radius', () => {
  const { host, body, fight } = arena({ arena: { ...BASE.arena, reset: 'drawn', leash: 20 } });
  try {
    until(host, () => fight.boss.state === 'fight');
    const home = (): number => Math.hypot(body.position.x - ARENA.x, body.position.z - ARENA.z);
    body.place(ARENA.x + 10, ARENA.z, 0, 0); tick(host);
    expect([fight.boss.state, Math.round(home())], 'inside the leash').toEqual(['fight', 10]);
    body.place(ARENA.x + 25, ARENA.z, 0, 0); tick(host);
    expect(fight.boss.state, 'reset, and fought again from the start').not.toBe('fight');
    expect(home(), 'back home').toBeLessThan(1);
  } finally { host.dispose(); }
});

test('HA18: a fight\'s clocks ride its snapshot', () => {
  const { host, fight } = arena({ hazards: [{ id: 'fire', shape: 'disc', radius: 5, strike: 'burn', every: 0.5 }], phases: [{ ...BASE.phases[0]!, hazards: ['fire'] }, BASE.phases[1]!] });
  try {
    until(host, () => fight.boss.state === 'fight'); tick(host, 5);
    const saved = fight.snapshot();
    fight.restore(saved);
    expect(fight.snapshot()).toEqual(saved);
  } finally { host.dispose(); }
});

test('HA18: the fight\'s windup floors the body\'s own strike; a slower one keeps its own', () => {
  const { host } = arena({ windup: 2 });
  try { expect(host.strikeSpecifications(BODY).find(row => row.id === SIM_CREATURE_RECIPE.strike?.id)?.windup).toBe(2); } finally { host.dispose(); }
});

test('HA18: an interior arena is its page: a player in the page, past the radius, starts the fight', () => {
  const hall: PhaseEncounterPorts = { ...PORTS, fight: { strike: () => undefined, inPage: (page, x) => page === 'hall' && x > ARENA.x + 7 } };
  const { host, lead, fight } = arena({ arena: { ...BASE.arena, kind: 'interior', page: 'hall' } }, hall);
  try {
    tick(host, 30); expect(fight.boss.engaged, 'in the sphere, not the page').toBe(false);
    lead.position.set(ARENA.x + 9, 0, ARENA.z); lead.motor.resetAt(lead.position);
    until(host, () => fight.boss.engaged);
  } finally { host.dispose(); }
});

test('HA18: a route arena\'s centre travels its points while the fight is on', () => {
  const points: Record<string, readonly [number, number, number]> = { a: [ARENA.x, 0, ARENA.z], b: [ARENA.x + 40, 0, ARENA.z] };
  const ports: PhaseEncounterPorts = { ...PORTS, fight: { strike: () => undefined, point: id => points[id] } };
  const { host, lead, fight } = arena({ arena: { ...BASE.arena, kind: 'route', reset: 'left', route: { points: ['a', 'b'], speed: 2 } } }, ports);
  try {
    until(host, () => fight.boss.state === 'fight');
    // 6 s at 2 m/s: the centre is 12 m on, so a player who stays put (3 m past the start) is 9 m from it, out of the arena
    const seen: string[] = [];
    for (let i = 0; i < 360; i++) { tick(host); seen.push(fight.boss.state); }
    expect(Math.round(lead.position.x - ARENA.x)).toBe(3);
    // the arena moved on: about 1.5 s in (3 m) the player was out of it and the fight reset
    expect(seen.slice(0, 60).every(state => state === 'fight'), 'still inside at first').toBe(true);
    expect(seen.indexOf('armed') > 60 || seen.indexOf('dormant') > 60, 'left behind').toBe(true);
  } finally { host.dispose(); }
});

test('HA18: a mover arena rides its mover: its at is in the mover\'s frame, so the fight follows the deck', () => {
  // the mover stands 20 m off, turned a quarter (yaw pi/2): the arena's local [0, 0, -8] lands at the mover plus [-8, 0, 0]
  const pose = { position: { x: ARENA.x + 20, y: 0, z: ARENA.z }, euler: { x: 0, y: Math.PI / 2, z: 0 } };
  const ports: PhaseEncounterPorts = { ...PORTS, fight: { strike: () => undefined, mover: id => id === 'deck' ? pose : undefined } };
  expect(() => arena({ arena: { ...BASE.arena, kind: 'mover', mover: 'gone' } }, ports)).toThrow(/mover read: gone/u);
  const { host, lead, fight } = arena({ arena: { at: [0, 0, -8], radius: 4, kind: 'mover', mover: 'deck', reset: 'left' } }, ports);
  try {
    tick(host, 30); expect(fight.boss.engaged, 'at the arena\'s local at, off the deck').toBe(false);
    lead.position.set(ARENA.x + 12, 0, ARENA.z); lead.motor.resetAt(lead.position);
    until(host, () => fight.boss.state === 'fight');
    // the deck sails on 30 m; the player stays, so the arena leaves them and the fight resets
    pose.position.x += 30;
    until(host, () => !fight.boss.engaged, 600);
  } finally { host.dispose(); }
});

test('HA18: a scripted fight no decision row binds is refused by name; one a row binds installs', () => {
  const host = createSimHost(LEVEL, { rapier });
  try {
    const scripted = { ...BASE, scripted: true } as PhaseEncounterSpec;
    expect(() => installDeclaredEncounters(host, [scripted], () => PORTS)).toThrow(/arena\.beast is scripted/u);
    expect(installDeclaredEncounters(host, [scripted], () => PORTS, undefined, new Set(['arena.beast'])).get('arena.beast')?.boss.state).toBe('armed');
  } finally { host.dispose(); }
});

test('HA18: a scripted fight waits for its begin verb, never a player in the arena, and waits again after a reset', () => {
  const { host, lead, fight } = arena({ scripted: true, arena: { ...BASE.arena, reset: 'left' } });
  try {
    tick(host, 120);
    expect(fight.boss.state, 'a player in the arena begins nothing').toBe('armed');
    expect(() => { fight.validateDecision(ENCOUNTER_BEGIN_VERB, 1); }).toThrow(/begin/u);
    fight.applyDecision(ENCOUNTER_BEGIN_VERB, 0);
    until(host, () => fight.boss.state === 'fight');
    // everyone leaves: the fight resets and waits, armed, for the row again
    lead.position.set(ARENA.x + 40, 0, ARENA.z); lead.motor.resetAt(lead.position); tick(host, 2);
    expect(fight.boss.state).toBe('armed');
    lead.position.set(ARENA.x + 3, 0, ARENA.z); lead.motor.resetAt(lead.position); tick(host, 120);
    expect(fight.boss.state).toBe('armed');
    // a begin on a fight that is not scripted does nothing
    const { host: other, fight: placed } = arena({});
    try { placed.applyDecision(ENCOUNTER_BEGIN_VERB, 0); expect(placed.boss.state).toBe('armed'); } finally { other.dispose(); }
  } finally { host.dispose(); }
});

test('HA18 flags: a fight waits dormant for its wake flag, arms on that step, and files its won flag until it stands again', () => {
  const { host, body, fight } = arena({ start: 'spawned', flags: { wake: 'used:altar', won: 'dead:beast' } });
  try {
    tick(host, 30);
    expect([fight.boss.state, body.alive], 'a player in the arena wakes nothing').toEqual(['dormant', false]);
    host.flags.set('used:altar'); tick(host);
    expect(fight.boss.state, 'the step the flag holds').not.toBe('dormant');
    expect(body.alive, 'and it stands').toBe(true);
    until(host, () => fight.boss.state === 'fight');
    shoot(host, body, body.maxHp * 0.6); until(host, () => fight.boss.phase === 1 && fight.boss.state === 'fight');
    shoot(host, body, body.maxHp); until(host, () => host.flags.has('dead:beast'));
    expect(body.alive).toBe(false);
    body.alive = true; tick(host);
    expect(host.flags.has('dead:beast'), 'its body stands again').toBe(false);
  } finally { host.dispose(); }
});

test('HA18 flags (Codex r1): a scripted fight that waits on its wake flag begins only once the flag holds', () => {
  const { host, fight } = arena({ scripted: true, flags: { wake: 'used:altar' } });
  try {
    fight.applyDecision(ENCOUNTER_BEGIN_VERB, 0); tick(host, 30);
    expect(fight.boss.state, 'begun before its wake').toBe('dormant');
    host.flags.set('used:altar'); tick(host);
    expect(fight.boss.state, 'woken, it waits for its row').toBe('armed');
    fight.applyDecision(ENCOUNTER_BEGIN_VERB, 0);
    until(host, () => fight.boss.state === 'fight');
  } finally { host.dispose(); }
});

test('HA18 flags (Codex r2): a summons arms a fight that waits on its wake flag only once the flag holds', () => {
  const { host, fight } = arena({ flags: { wake: 'used:altar' } }, { ...PORTS, summoned: true });
  try {
    fight.summon(); tick(host);
    expect(fight.boss.state).toBe('dormant');
    host.flags.set('used:altar'); fight.summon();
    expect(fight.boss.state).toBe('armed');
  } finally { host.dispose(); }
});
