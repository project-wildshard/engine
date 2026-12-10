// oxlint-disable-next-line import/no-nodejs-modules -- The proof tape is the shard's own.
import { existsSync, readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import { nativeGroundBossObservation } from '../src/server/game/boss/native';
import { populationRosterOf } from '../src/server/game/population/roster';
import type { NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import type { HeadlessCommand } from '../src/shared/host/tickProtocol';
import { campedCreatures, traceWorld, zoneProduct, zoneRoom, type ScriptSpecies } from './fixtures/campPort';
import { loadScaledMs } from './fixtures/loadBudget';

// HOST-AUDIT HA15 (Z for the first camp zone): the zone's creature rows moved onto camps, as its shard lane writes them,
// play as the old host played them. Its herds and elites become camps with a point per body; the night thralls and the
// fight's bodies stay rows (a fight's and a script's own). Declaring a camp switches the roster, habitat and rain
// shelter off, so the fight and the night script run on their declared bodies alone.

const ZONE = 'pine-hollow', KING = 'pine.king', CLEARING = { x: 150, z: -30 };
const SHARD_PROOF = '../../../shard-pine-hollow/src/proof.json';

async function rooms(): Promise<{ old: NativeHeadlessResident; camped: NativeHeadlessResident }> {
  const shipped = await zoneProduct(ZONE);
  const scripts = (shipped.product.has('actors/spawn-scripts') ? shipped.product.section('actors/spawn-scripts') : []) as readonly ScriptSpecies[];
  return { old: await zoneRoom(shipped), camped: await zoneRoom(await zoneProduct(ZONE, shard => campedCreatures(shard, new Set(), scripts))) };
}
/** The elite's rivals, which the camps declare and the roster only made when called: out of the world until then. */
const RIVAL = /\.rival\d+:/u;
const bodiesOf = (row: string): string => row.split(' ').filter(cell => !RIVAL.test(cell)).join(' ');

test('the camps stand every body where the roster world stood it, and the walk tape lands the same blows', async () => {
  const { old, camped } = await rooms();
  expect(populationRosterOf(old.host, 'pine.roster')).toBeDefined();
  expect(populationRosterOf(camped.host, 'pine.roster'), 'a shard of camps stands no roster').toBeUndefined();
  const before = traceWorld(old, [[]]), after = traceWorld(camped, [[]]);
  expect(after.bodies.map(bodiesOf)).toEqual(before.bodies);
  const proof = existsSync(SHARD_PROOF) ? (JSON.parse(readFileSync(SHARD_PROOF, 'utf8')) as { tape: HeadlessCommand[][] }).tape : [];
  const walk = Array.from({ length: 1200 }, (_, tick): HeadlessCommand[] =>
    [{ kind: 'player', moveX: Math.sin(tick / 200), moveZ: -1, yaw: tick / 300, ...tick % 90 === 10 ? { jump: true } : {} }]);
  const a = traceWorld(old, [...proof, ...walk]), b = traceWorld(camped, [...proof, ...walk]);
  expect(b.events).toEqual(a.events);
  // the rivals' brains take their draws from the shared ai stream, so a herd's wander may move a hair after a while
  const first = a.bodies.findIndex((row, index) => row !== bodiesOf(b.bodies[index] ?? ''));
  expect(first === -1 || first > 60, `bodies first part at tick ${String(first)}`).toBe(true);
  old.dispose(); camped.dispose();
}, loadScaledMs(240_000));

/** The King's fight, with the lead standing in his clearing at nightfall and a fixed blow every 90 ticks: each tick his
 *  state and phase, and every blow that lands. */
function kingFight(live: NativeHeadlessResident): { states: string[]; events: string[] } {
  const { host } = live, lead = [...host.players.values()][0]; if (lead === undefined) throw new Error('No lead');
  const clock = host.dayClock; if (clock === undefined) throw new Error('No day');
  const y = host.groundHeightAt(CLEARING.x, CLEARING.z) + .2;
  lead.resetPose({ x: CLEARING.x, y, z: CLEARING.z + 2 }, 0); clock.phase = 0.95;
  const states: string[] = [];
  const tape = Array.from({ length: 3000 }, (): HeadlessCommand[] => []);
  let last = '';
  host.onStep('test.king', () => {
    const seen = nativeGroundBossObservation(host, KING); if (seen === undefined) return;
    const row = `${seen.boss.state}:${String(seen.boss.phase)}:${seen.fight.mode}:${String(seen.fight.body)}`;
    if (row !== last) states.push(`${String(host.state.tick)} ${row}`);
    last = row;
    const body = seen.fight.body === null ? undefined : host.entities.get(seen.fight.body);
    if (body !== undefined && seen.boss.state === 'fight' && host.state.tick % 90 === 0)
      host.combat.hit({ source: lead.health, sourceTags: ['actor.player'], target: body.combatActor(), amount: body.maxHp * 0.12, point: body.position.clone(), dir: new Vector3(0, 0, 1) });
  });
  const { events } = traceWorld(live, tape, 3000);
  return { states, events };
}

test('the King fights the same fight, tick for tick, on his declared bodies with no roster', async () => {
  const { old, camped } = await rooms();
  const a = kingFight(old), b = kingFight(camped);
  expect(a.states.some(row => row.includes(' fight:')), 'the fight began').toBe(true);
  expect(b.states).toEqual(a.states);
  expect(b.events).toEqual(a.events);
  old.dispose(); camped.dispose();
}, loadScaledMs(240_000));

test('limbPoses rows pose their species\' standing bodies, side by side, as the roster\'s pose part posed its kinds', async () => {
  const shipped = await zoneProduct(ZONE);
  const roster = JSON.parse(new TextDecoder().decode(await shipped.product.file('actors/roster.json'))) as { limbPose: { step: string } & Record<string, unknown> };
  const { step: _step, ...pose } = roster.limbPose;
  const king = shipped.product.shardfile.creatures.spawns.find(row => row.group === KING && row.id.endsWith('antler-king'));
  if (king === undefined) throw new Error('Missing King row');
  const scripts = shipped.product.section('actors/spawn-scripts') as readonly ScriptSpecies[];
  const live = await zoneRoom(await zoneProduct(ZONE, shard => ({ ...campedCreatures(shard, new Set(), scripts), limbPoses: [{ id: 'crowned', species: [king.species], ...pose } as never,
    { id: 'herd', species: ['zz-unstood'], ...pose } as never] })));
  try {
    const saved = live.host.adapters.get('limbs.crowned')?.snapshot() as { bodies: { id: string }[] } | undefined;
    expect(saved?.bodies.map(row => row.id)).toEqual([king.id]);
    expect(live.host.adapters.has('limbs.herd'), 'a second row stands beside it').toBe(true);
    traceWorld(live, Array.from({ length: 30 }, (): HeadlessCommand[] => []));
  } finally { live.dispose(); }
}, loadScaledMs(120_000));

test('a shard of camps with no roster file still stands its elites and its spawn scripts', async () => {
  const shipped = await zoneProduct(ZONE);
  const scripts = shipped.product.section('actors/spawn-scripts') as readonly (ScriptSpecies & { step: string })[];
  const camped = await zoneProduct(ZONE, shard => campedCreatures(shard, new Set(), scripts));
  const product = { ...camped.product, hasFile: (path: string) => path !== 'actors/roster.json' && camped.product.hasFile(path) };
  const live = await zoneRoom({ ...camped, product });
  try {
    expect(populationRosterOf(live.host, 'pine.roster')).toBeUndefined();
    const elites = JSON.parse(new TextDecoder().decode(await camped.product.file('actors/elites.json'))) as { step: string; fights: { program: { step: string } }[] };
    const owned = new Set(elites.fights.map(fight => fight.program.step));
    expect(live.host.adapters.has(elites.step), 'the elites stand').toBe(true);
    for (const row of scripts) if (!owned.has(row.step)) expect(live.host.hasStep(row.step), row.step).toBe(true);
    traceWorld(live, Array.from({ length: 60 }, (): HeadlessCommand[] => []));
  } finally { live.dispose(); }
}, loadScaledMs(120_000));
