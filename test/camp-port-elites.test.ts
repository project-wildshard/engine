import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import { eliteFeatureOf, parseEliteFeature } from '@wildshard/format/eliteFeature';
import { nativeGroundBossObservation } from '../src/server/game/boss/native';
import { populationRosterOf } from '../src/server/game/population/roster';
import { withSectionPopulation } from '../src/server/game/shardfile/nativeAssembly';
import type { NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import type { HeadlessCommand } from '../src/shared/host/tickProtocol';
import { rowsProduct, traceWorld, zoneProduct, zoneRoom, type ScriptSpecies } from './fixtures/campPort';
import { loadScaledMs } from './fixtures/loadBudget';

// HOST-AUDIT HA15 (Z for the first camp zone): the zone's creature rows moved onto camps, as its shard lane writes them,
// play as the old host played them. Its herds and elites become camps with a point per body; the night thralls and the
// fight's bodies stay rows (a fight's and a script's own). Declaring a camp switches the roster, habitat and rain
// shelter off, so the fight and the night script run on their declared bodies alone.
// From Pine r25 the shipped product is the camped side, and the old host's rows are read back from its camps
// (`uncampedCreatures`, which gives r21's rows exactly). Pine r39 (`creatures` on, HA15) ships no roster file, so the
// roster world the camps were played against stands in no pin: its tick-for-tick cases (every body, the herd and elite
// blows, the scheduler's) and the roster's limb pose part are retired; the King's fight still plays on both sides.

const ZONE = 'pine-hollow', KING = 'pine.king', CLEARING = { x: 150, z: -30 };

async function rooms(): Promise<{ old: NativeHeadlessResident; camped: NativeHeadlessResident }> {
  return { old: await zoneRoom(await rowsProduct(ZONE)), camped: await zoneRoom(await zoneProduct(ZONE)) };
}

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

test('a shard of camps with no roster file still stands its elites and its spawn scripts', async () => {
  const shipped = await zoneProduct(ZONE);
  const scripts = shipped.product.section('actors/spawn-scripts') as readonly (ScriptSpecies & { step: string })[];
  // Pine r39 (`creatures`, `elites` on) is one: no roster file, its elites in their home (HA18)
  expect(shipped.product.hasFile('actors/roster.json')).toBe(false);
  const live = await zoneRoom(shipped);
  try {
    expect(populationRosterOf(live.host, 'pine.roster'), 'a shard of camps stands no roster').toBeUndefined();
    const home = eliteFeatureOf(shipped.product.shardfile); if (home === undefined) throw new Error('Missing elites home');
    const elites = parseEliteFeature(home);
    const owned = new Set(elites.fights.map(fight => fight.program.step));
    expect(live.host.adapters.has(elites.step), 'the elites stand').toBe(true);
    for (const row of scripts) if (!owned.has(row.step)) expect(live.host.hasStep(row.step), row.step).toBe(true);
    traceWorld(live, Array.from({ length: 60 }, (): HeadlessCommand[] => []));
  } finally { live.dispose(); }
}, loadScaledMs(120_000));

test('a spawn script that can hold more bodies of one variant than its camp lends is refused by name, never left short', async () => {
  // the night script holds up to five elk thralls at once (four roams and a race); lend it one
  const camped = await zoneProduct(ZONE, shard => {
    const creatures = shard.creatures;
    let kept = 0;
    return { ...creatures, spawns: creatures.spawns.filter(row => row.group !== 'pine.night' || row.variant !== 'thrall' || row.species !== shard.creatures.spawns.find(spawn => spawn.group === 'pine.night' && spawn.variant === 'thrall')?.species || kept++ === 0) };
  });
  await expect(zoneRoom(camped)).rejects.toThrow(/Spawn script pine\.night can stand \d+ \w+\.thrall bodies at once but its camp lends 1/u);
}, loadScaledMs(120_000));

test('a kept plan that names population hosts is refused by name on a shard of camps, and runs as written on the old', async () => {
  const camped = await zoneProduct(ZONE);
  // a legacy plan that hand-picks the roster and leaves its elites and night script out
  const legacy = [{ host: 'population.roster', rows: { file: 'actors/roster.json' } }] as Parameters<typeof withSectionPopulation>[1];
  expect(await withSectionPopulation((await rowsProduct(ZONE)).product, legacy), 'the old shard runs it as stored (CP16)').toEqual(legacy);
  await expect(withSectionPopulation(camped.product, legacy)).rejects.toThrow('its native plan names population.roster: drop those rows');
  // with no population rows the camps stand the family: its elites and every script no elite owns
  const family = (await withSectionPopulation(camped.product, [])).map(row => row.host);
  expect(family).toContain('population.elites');
  expect(family).toContain('population.spawn-script');
}, loadScaledMs(120_000));

test('a declared body scheduler stands the bands with no roster file; with neither, only the data bands stand', async () => {
  // Pine r39 ships the format's `creatures.schedule` (0.102), what r37's roster hunt bands said, and no roster
  const scheduled = await zoneProduct(ZONE);
  expect(scheduled.product.shardfile.creatures.schedule).toBeDefined();
  const unscheduled = await zoneProduct(ZONE, shard => { const { schedule: _schedule, ...creatures } = shard.creatures; return creatures; });
  const a = await zoneRoom(scheduled), b = await zoneRoom(unscheduled);
  try {
    expect(a.host.bodyBands, 'the schedule stands the roster\'s bands (the physics body LOD with them)').toEqual({ physics: true });
    expect(b.host.bodyBands, 'with neither, only the layered species\' data bands stand').toEqual({ physics: false });
    const tape = Array.from({ length: 60 }, (): HeadlessCommand[] => []);
    traceWorld(a, tape); traceWorld(b, tape);
  } finally { a.dispose(); b.dispose(); }
}, loadScaledMs(240_000));
