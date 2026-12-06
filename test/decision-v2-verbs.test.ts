// oxlint-disable-next-line import/no-nodejs-modules -- The brain-hook world boots the shipped physics module.
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import { parseRows } from '@wildshard/format/rows';
import { parseDecisionScripts, type DecisionScriptRow } from '@wildshard/format/decisionScripts';
import type { DecisionRegistries } from '@wildshard/format/decisionBindings';
import { createShardfileSim } from '../src/server/game/plugin/simulation';
import { installStatusEffects } from '../src/server/game/shardfile/statusEffects';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { hashImmutableBytes } from '../src/shared/host/immutable';
import { decisionGuest, decisionWorld, runDecisionWorld, type DecisionWorld } from './fixtures/decisionHarness';
import { groundFixture } from './fixtures/plain-ground';
import { pinnedDecisionRows } from './fixtures/sdk-built/scriptGuests';

// WASM-HOST H13: the decision commands and events ONE-FORMAT added after the v2 decision lane (CC28 actor channels,
// CC32 lockable, heal, pull and root, CC59 brain hooks) run on an abi '2.0' row. Each case is its v1 twin's
// (creature-verbs, actor-channels, brain-hooks tests) with the guest written against the generated bindings and
// compiled by sharddev under ABI v2, so no engine caller of these verbs needs a v1 module.
type Script = Partial<Omit<DecisionScriptRow, 'id' | 'abi' | 'side' | 'module' | 'source'>>;

async function v2Row(row: Readonly<Record<string, unknown>>, registries: DecisionRegistries, body: string): Promise<{ script: DecisionScriptRow; bytes: Uint8Array }> {
  const names = ['Actor', 'State', 'Event', 'Strike', 'Tag'].filter(name => new RegExp(`\\b${name}\\.`, 'u').test(body));
  const source = `import { Do${names.map(name => `, ${name}`).join('')} } from './generated/controller';\n${body}`;
  const built = await pinnedDecisionRows([{ ...row, abi: '2.0' }], registries, new Map([['behaviour/controller.as', source]]), { asLineCeiling: 20 });
  const script = built.rows[0], blob = built.blobs[0];
  if (script === undefined || blob === undefined) throw new Error('Missing v2 controller');
  return { script, bytes: blob.bytes };
}
/** The harness world with its row on abi '2.0', running `body`. */
async function v2World(script: Script, body: string, shape: (world: DecisionWorld) => DecisionWorld = world => world): Promise<DecisionWorld> {
  const probeWorld = shape(decisionWorld(await decisionGuest(''), script)), probe = await runDecisionWorld(probeWorld);
  const registries = probe.decisions.registries, row = probeWorld.script; probe.dispose();
  const built = await v2Row(row, registries, body);
  const world = shape(decisionWorld(built.bytes, script));
  world.script = { ...built.script, module: world.script.module };
  if (world.script.abi !== '2.0') throw new Error('The v2 world lost its abi');
  return world;
}
const ticking = { on: ['tick'] as 'tick'[], tick: 10 as const };
const joining = { on: ['player.join'] as 'player.join'[] };

test('v2: Do.lockable takes a creature out of lock and back, on the decision continuation', async () => {
  const run = await runDecisionWorld(await v2World({ ...ticking, commands: ['lockable'] },
    'export function onTick(dt: f64): void { Do.lockable(Actor.a, State.calls > 0); State.calls = State.calls + 1; }'));
  try {
    const body = run.live.host.entities.get('actor.a');
    expect(body?.lockable).toBe(true);
    run.decide(); expect(body?.lockable).toBe(false);
    const saved = run.decisions.snapshot(); run.decide(); expect(body?.lockable).toBe(true);
    run.decisions.restore(saved); expect(body?.lockable).toBe(false);
    expect(run.decisions.host.metrics()[0]).toMatchObject({ refusals: 0 });
  } finally { run.dispose(); }
});

test('v2: Do.heal mends its own creature and clamps at max hp', async () => {
  const run = await runDecisionWorld(await v2World({ ...ticking, commands: ['heal'] }, 'export function onTick(dt: f64): void { Do.heal(Actor.a, 30); }'));
  try {
    const body = run.live.host.entities.get('actor.a'); if (body === undefined) throw new Error('Missing boar');
    body.hp = 50;
    run.decide(); expect(body.hp).toBe(80);
    run.decide(); expect(body.hp).toBe(100);
  } finally { run.dispose(); }
});

test('v2: a 6 m pull draws the player 6 m toward the creature', async () => {
  const run = await runDecisionWorld(await v2World({ ...joining, commands: ['pull'] }, 'export function onPlayerJoin(player: i32): void { Do.pull(player, 6, Actor.a); }'));
  try {
    const body = run.live.host.entities.get('actor.a'), player = run.live.host.focusedPlayer;
    if (body === undefined) throw new Error('Missing boar');
    player.resetPose({ x: body.position.x, y: body.position.y, z: body.position.z + 12 }, 0);
    const before = player.position.distanceTo(body.position);
    run.decide(); run.step(60);
    const after = Math.hypot(player.position.x - body.position.x, player.position.z - body.position.z);
    expect(before - after).toBeGreaterThan(5.5); expect(before - after).toBeLessThan(6.5);
  } finally { run.dispose(); }
});

test('v2: root holds the player for its time and shows as a status', async () => {
  const run = await runDecisionWorld(await v2World({ ...joining, commands: ['root'] }, 'export function onPlayerJoin(player: i32): void { Do.root(player, 2); }'));
  try {
    const player = run.live.host.focusedPlayer;
    run.decide();
    expect(player.moveLocked).toBe(true);
    expect(installStatusEffects(run.live.host).active(player.health).map(effect => effect.def.id)).toContain('effect.root');
    run.step(100); expect(player.moveLocked).toBe(true);
    run.step(30); expect(player.moveLocked).toBe(false);
  } finally { run.dispose(); }
});

test('v2: an actor channel is set and rides the decision continuation', async () => {
  const channelled = (world: DecisionWorld): DecisionWorld => {
    const [boar] = world.source.rows.species; if (boar === undefined) throw new Error('Missing boar');
    boar.body = { size: 'medium', scale: 1, look: 'boar.look', channels: [{ name: 'jaw' }, { name: 'fade', initial: 1 }], bind: { opacity: 'fade' } };
    boar.temperament = { brain: 'pursue', reaction: 'passive', leash: 35, assist: 0, home: { speed: 2, stop: 1 },
      tuning: { speed: 1.2, turnRate: 4, thinkDivisor: 3, attackCooldownTicks: 60, wanderRadius: 0, wanderEveryTicks: 420 } };
    boar.senses = { notice: 4 };
    world.source.rows.looks = [...world.source.rows.looks, { id: 'boar.look', species: 'boar' } as (typeof world.source.rows.looks)[number]];
    return world;
  };
  const run = await runDecisionWorld(await v2World({ ...ticking, commands: ['actorChannel'] },
    'export function onTick(dt: f64): void { Do.actorChannel(Actor.a, 0, 0.25 + f64(State.calls) * 0.25); State.calls = State.calls + 1; }', channelled));
  try {
    const body = run.live.host.entities.get('actor.a'); if (body === undefined) throw new Error('Missing boar');
    run.decide(); expect(body.channels[0]).toBe(0.25);
    const saved = run.decisions.snapshot(); run.decide(); expect(body.channels[0]).toBe(0.5);
    run.decisions.restore(saved); expect(body.channels[0]).toBe(0.25);
    expect(run.decisions.host.metrics()[0]).toMatchObject({ refusals: 0 });
  } finally { run.dispose(); }
});

// CC59: a hook on a brain-owned creature, as brain-hooks.test.ts builds it, on abi '2.0'.
const rapier = loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
const ACTOR = 'fixture.actor';
async function hooked(body: string) {
  const source = groundFixture(true);
  const species = source.rows.species[0], bite = source.rows.strikes[0], spawn = source.creatures.spawns[0];
  if (species?.temperament === undefined || bite === undefined || spawn === undefined) throw new Error('Missing layered fixture');
  spawn.strike = null; source.spawn.z = 7 - 12;
  species.temperament.brain = 'pursue';
  species.temperament.tuning = { speed: 0, turnRate: 8, thinkDivisor: 1, attackCooldownTicks: 60, wanderRadius: 0, wanderEveryTicks: 60 };
  species.senses = { notice: 25 };
  species.abilities = [{ use: 'fixture.bite', range: 2, cooldown: 3, weight: 1 }, { use: 'fixture.claw', range: 2, cooldown: 3, weight: 1 }];
  source.rows = parseRows({ ...source.rows, strikes: [{ ...bite, recover: 0.1 }, { ...bite, id: 'fixture.claw' }] });
  const row = { id: 'controller', side: 'sim', source: 'behaviour/controller.as', binding: { brain: ACTOR }, onFail: 'hold', on: ['hit', 'part.broken'], reads: [], commands: ['ability'],
    stateVersion: 1, state: [{ name: 'seen', type: 'f64', default: -1, scope: 'binding' }], params: {}, actors: { self: ACTOR }, strikes: { claw: 'fixture.claw' }, tags: { fire: 'dmg.fire', ice: 'dmg.ice' } };
  const boot = async (abi: '1.0' | '2.0', wasm: Uint8Array, script?: DecisionScriptRow) => {
    const hash = hashImmutableBytes(wasm);
    const scripts = parseDecisionScripts([{ ...row, ...script, abi, module: `blobs/wasm/${hash}.wasm` }]);
    return createShardfileSim(source, new Map([[hash, wasm]]), { rapier: await rapier, sections: new Map([['sim/scripts', scripts]]) });
  };
  const probe = await boot('2.0', await decisionGuest('')), registries = probe.decisions?.registries; probe.dispose();
  if (registries === undefined) throw new Error('Missing hook registries');
  const built = await v2Row({ ...row, module: `blobs/wasm/${'0'.repeat(64)}.wasm` }, registries, body);
  if (built.script.abi !== '2.0') throw new Error('The hook lost its abi');
  const sim = await boot('2.0', built.bytes, built.script);
  const actor = sim.host.entities.get(ACTOR), decisions = sim.decisions;
  if (actor === undefined || decisions === undefined) throw new Error('Missing hooked creature');
  const decide = (): void => { do sim.host.step(); while (sim.host.state.tick % 6 !== 0); sim.host.step(); };
  const hit = (tags: `${string}.${string}`[]): void => { sim.host.combat.hit({ source: 'env', sourceTags: tags, target: actor.combatActor(), amount: 1, point: actor.position.clone(), dir: new Vector3(0, 0, 1) }); };
  const close = (): void => { sim.host.focusedPlayer.resetPose({ x: actor.position.x, y: actor.position.y, z: actor.position.z - 1.5 }, 0); };
  return { sim, actor, decisions, decide, hit, close };
}
const HOOK = `export function onHit(subject: i32, amount: f64, fraction: f64): void { State.seen = Event.d; if (fraction < 0.5) Do.ability(Actor.self, Strike.claw); }
export function onPartBroken(index: i32): void { State.seen = f64(index); }`;

test('v2: a brain hook swaps the next ability below half and reads the hit tags', async () => {
  const run = await hooked(HOOK);
  try {
    run.hit(['dmg.fire']); run.decide();
    expect(run.decisions.host.state(1)['seen']).toBe(1);
    expect(run.actor.nextAbility).toBeNull();
    run.actor.hp = run.actor.maxHp * 0.45; run.hit(['dmg.melee', 'dmg.ice']); run.decide();
    expect(run.decisions.host.state(1)['seen']).toBe(2);
    expect(run.actor.nextAbility).toBe('fixture.claw');
    run.close(); run.sim.host.step();
    expect(run.sim.host.strikes.get(ACTOR)?.spec?.id).toBe('fixture.claw');
  } finally { run.sim.dispose(); }
});

test('v2: a brain hook hears its creature\'s broken part', async () => {
  const run = await hooked(HOOK);
  try {
    run.sim.host.events.emit('creature.part-broken', { actor: run.actor.combatActor(), part: 'plate', index: 3 });
    run.decide();
    expect(run.decisions.host.state(1)['seen']).toBe(3);
    expect(run.decisions.host.metrics()[0]).toMatchObject({ refusals: 0 });
  } finally { run.sim.dispose(); }
});
