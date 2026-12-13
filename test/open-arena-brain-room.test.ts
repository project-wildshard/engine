import { expect, test } from 'vitest';
import { Vector3 } from 'three';
import { heldArmsOf } from '../src/server/game/weapons/nativeHeld';
import type { NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import { leadPlayer } from '../src/shared/engine/sim/leadPlayer';
import { snapshotSimHostBytes } from '../src/shared/engine/sim/snapshot';
import { actRoutes } from '../src/shared/engine/sim/actRoutes';
import { mountedPlayerOf } from '../src/server/game/riding/native';
import { openArenaOf } from '../src/server/game/boss/openArenaNative';
import { lendOpenArenaBrain, openArenaBrainOf } from '../src/server/game/boss/openArenaBrain';
import type { ArenaScriptData } from '@wildshard/format/arenaScriptRows';
import { readArenaScriptData } from '../src/shared/game/boss/openArenaFight';
import { admittedResidents, press, step } from './fixtures/engine-lift/residents';
import { titanLawBrain, titanLawReference } from './helpers/titanLawBrain';

// HOST-AUDIT HA18 (lane titan-5): the Storm Titan's room compare, first cut. Two room residents on Nalati's built
// product: one runs the old fight (`OpenArenaFight` under `BossBrain`), the other the brain branch of the arena's install
// (`installBrainEncounter` over the same world owners) with the reference law lent. One pilot drives both; every tick's
// boss, player, mount, riders, `ai` stream and toasts must stand the same.
const { input, open } = admittedResidents(['nalati-grasslands']);
const ROW = 'nalati.titan', GEOMETRY = 'combat/titan-geometry.json';

/** One resident as the pilot reads it, whichever fight it runs. */
interface Side { readonly live: NativeHeadlessResident; readonly state: () => string; readonly phase: () => number; readonly focus: () => Vector3; readonly hp: () => number; readonly tied: () => boolean; readonly storm: () => boolean;
  readonly toasts: () => readonly string[]; readonly centre: { x: number; z: number }; readonly cairn: { x: number; z: number } }

async function side(brain: boolean, data: ArenaScriptData, saved?: ReturnType<typeof snapshotSimHostBytes>, broken = false): Promise<Side> {
  const back = brain ? lendOpenArenaBrain(ROW, rows => {
    const row = titanLawBrain(rows, GEOMETRY), enter = `life.${rows.script.fight.retainEvents.step.enter}`;
    // a deliberate break: the law's hits on the heart go unanswered (its health never moves)
    const program = (deps: Parameters<typeof titanLawReference>[2]): ReturnType<typeof titanLawReference> => {
      const law = titanLawReference(rows, row, deps);
      return broken ? { prepare: (signal, observations, random) => signal === 'hit' && observations['flag'] === 0 ? { values: {}, accept: () => undefined } : law.prepare(signal, observations, random) } : law;
    };
    return { brain: row, program, inArena: column => column(enter) === 1 };
  }) : () => undefined;
  let live: NativeHeadlessResident;
  try { live = await open('nalati-grasslands', saved); } finally { back(); }
  const host = live.host, centre = data.arena.center, cairn = data.arena.anchor;
  if (brain) {
    const owner = openArenaBrainOf(host); if (owner === undefined) throw new Error('No brain arena');
    return { live, state: () => owner.encounter.boss.state, phase: () => owner.encounter.boss.phase, focus: () => owner.focus(new Vector3()), hp: () => owner.encounter.fight.script.hpFrac, tied: () => owner.column('life.tied') === 1, storm: owner.storm,
      toasts: () => owner.toasts, centre, cairn };
  }
  const owner = openArenaOf(host); if (owner === undefined) throw new Error('No arena');
  return { live, state: () => owner.boss.state, phase: () => owner.boss.phase, focus: () => owner.fight.rowlessFocus().clone(), hp: () => owner.fight.hpFrac, tied: () => owner.fight.tied, storm: owner.storm, toasts: () => [], centre, cairn };
}

/** A tick's line: the boss, the player and the mount, the riders, the stream. */
function line(s: Side, label: string): string {
  const host = s.live.host, p = leadPlayer(host).position, mount = mountedPlayerOf(host);
  const riders = [...host.entities.values()].filter(body => body.kind === 'ghost-rider' && body.alive).map(body => `${body.position.toArray().join(',')}:${body.hp}`).join('/');
  return `${label} ${s.state()} ph${s.phase()} hp${s.hp()} tied${s.tied()} storm${s.storm()} p${p.toArray().join(',')} hl${leadPlayer(host).health.attributes.health} m${mount?.mounted} r${riders} ai${host.rng.stream('ai').snapshot().state}`;
}

/** The pilot to the fight and `fight` ticks into it, standing mounted by the heart. */
function pilot(s: Side, fight: number, out: string[], held = { blade: false }): void {
  const live = s.live, host = live.host, player = leadPlayer(host), mount = mountedPlayerOf(host);
  if (mount?.mountables[0] === undefined) throw new Error('No horse');
  step(live, 120); out.push(line(s, 'settled'));
  const horse = mount.mountables[0]; player.resetPose(horse.position, horse.yaw); mount.mount(horse.entityId);
  mount.teleport(s.cairn.x, s.cairn.z, 0);
  actRoutes(host).climate?.({ op: 'force', name: 'storm', at: .1 });
  for (let tick = 0; tick < 4000 && !s.storm(); tick++) { step(live); if (tick % 60 === 0) out.push(line(s, 'storming')); }
  press(live, `${ROW}.tie`); out.push(line(s, 'tied'));
  host.combat.playerRules(host.scope, { bossGod: true });
  for (let tick = 0; tick < 240 && s.state() !== 'fight'; tick++) { live.step([{ kind: 'script', actorId: 'nalati.titan.skip', value: 1 }]); out.push(line(s, 'intro')); }
  mount.teleport(s.centre.x + 10, s.centre.z + 10, 0);
  fightOn(s, fight, out, 0, held);
}
/** `ticks` of the fight: arrows at the heart, the blade at a rider in phase II (the successors' earnTitanPhase pilot). */
/** `held.blade`: the pilot's own memory of the weapon it swapped to, carried across a save. */
function fightOn(s: Side, ticks: number, out: string[], from = 0, held = { blade: false }): void {
  const live = s.live, host = live.host, player = leadPlayer(host), mount = mountedPlayerOf(host);
  if (mount === undefined) throw new Error('No mount');
  // a player rule is no world state: an opened save takes it again
  host.combat.playerRules(host.scope, { bossGod: true });
  for (let tick = from; tick < from + ticks; tick++) {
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
}

function compare(a: readonly string[], b: readonly string[]): void {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) expect({ i, line: b[i] }).toEqual({ i, line: a[i] });
}

test('HA18 titan room: the brain branch stands the fight the old one does, tick for tick', async () => {
  const product = input('nalati-grasslands').product;
  if (product === undefined) throw new Error('No product');
  const data = await readArenaScriptData(product, { fight: 'combat/titan-fight.json', geometry: GEOMETRY });
  const old = await side(false, data), brain = await side(true, data), a: string[] = [], b: string[] = [];
  try {
    pilot(old, 6000, a); pilot(brain, 6000, b);
    expect(a.filter(row => / fight ph[12] /.test(row)).length).toBeGreaterThan(0);
    compare(a, b);
  } finally { old.live.dispose(); brain.live.dispose(); }
}, 120_000);

/** The pilot to `at` fight ticks, the world saved and opened again from the save, then on to `end`. */
async function resumed(brain: boolean, data: ArenaScriptData, at: number, end: number): Promise<string[]> {
  const out: string[] = [], first = await side(brain, data), held = { blade: false };
  let saved: ReturnType<typeof snapshotSimHostBytes>;
  try { pilot(first, at, out, held); saved = snapshotSimHostBytes(first.live.host); } finally { first.live.dispose(); }
  const second = await side(brain, data, saved);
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
  for (const tick of [1500, at]) { compare(a, await resumed(false, data, tick, 6000)); compare(a, await resumed(true, data, tick, 6000)); }
  const broken = await side(true, data, undefined, true), b: string[] = [];
  try { pilot(broken, 6000, b); } finally { broken.live.dispose(); }
  expect(a.findIndex((row, i) => row !== b[i])).toBeGreaterThan(0);
}, 300_000);
