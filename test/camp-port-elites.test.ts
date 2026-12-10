// oxlint-disable-next-line import/no-nodejs-modules -- The proof tape is the shard's own.
import { existsSync, readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import { nativeGroundBossObservation } from '../src/server/game/boss/native';
import { populationRosterOf } from '../src/server/game/population/roster';
import { withSectionPopulation } from '../src/server/game/shardfile/nativeAssembly';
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
  // tick for tick: the rivals out of the world draw nothing from the shared stream, and the camps' bodies stand in their
  // names' order, as the interleaved herd rows stood
  const first = a.bodies.findIndex((row, index) => row !== bodiesOf(b.bodies[index] ?? ''));
  expect(first, `bodies first part at tick ${String(first)}`).toBe(-1);
  old.dispose(); camped.dispose();
}, loadScaledMs(240_000));

test('herd and elite fights land the same blows on the same ticks: the lead stands 3 m off for 1500 ticks', async () => {
  const shipped = await zoneProduct(ZONE);
  const kinds = new Map(shipped.product.shardfile.rows.species.map(row => [row.id, row.kind]));
  // a bear of a herd (its herd mates interleave with another herd's rows) and the elite whose lair is beside it
  const bear = shipped.product.shardfile.creatures.spawns.find(row => row.group?.startsWith('pine.herd.') === true && kinds.get(row.species) === 'bear');
  const elite = shipped.product.shardfile.creatures.spawns.find(row => row.group === 'pine.elite.blackpaw');
  if (bear === undefined || elite === undefined) throw new Error('Missing fighters');
  for (const id of [bear.id, elite.id]) {
    const { old, camped } = await rooms(), traces = [old, camped].map(live => {
      const body = live.host.entities.get(id), lead = [...live.host.players.values()][0]; if (body === undefined || lead === undefined) throw new Error(`Missing ${id}`);
      lead.resetPose({ x: body.position.x + 3, y: live.host.groundHeightAt(body.position.x + 3, body.position.z) + 0.2, z: body.position.z }, 0);
      return traceWorld(live, Array.from({ length: 1500 }, (): HeadlessCommand[] => []));
    });
    const [a, b] = traces as [ReturnType<typeof traceWorld>, ReturnType<typeof traceWorld>];
    expect(a.events.filter(row => row.includes(' blow ')).length, `${id} fights`).toBeGreaterThan(10);
    expect(b.events, id).toEqual(a.events);
    expect(b.bodies.map(bodiesOf), id).toEqual(a.bodies);
    old.dispose(); camped.dispose();
  }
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

test('a spawn script that can hold more bodies of one variant than its camp lends is refused by name, never left short', async () => {
  const shipped = await zoneProduct(ZONE);
  const scripts = shipped.product.section('actors/spawn-scripts') as readonly ScriptSpecies[];
  // the night script holds up to five elk thralls at once (four roams and a race); lend it one
  const camped = await zoneProduct(ZONE, shard => {
    const creatures = campedCreatures(shard, new Set(), scripts);
    let kept = 0;
    return { ...creatures, spawns: creatures.spawns.filter(row => row.group !== 'pine.night' || row.variant !== 'thrall' || row.species !== shard.creatures.spawns.find(spawn => spawn.group === 'pine.night' && spawn.variant === 'thrall')?.species || kept++ === 0) };
  });
  await expect(zoneRoom(camped)).rejects.toThrow(/Spawn script pine\.night can stand \d+ \w+\.thrall bodies at once but its camp lends 1/u);
}, loadScaledMs(120_000));

test('a kept plan that names population hosts is refused by name on a shard of camps, and runs as written on the old', async () => {
  const shipped = await zoneProduct(ZONE);
  const scripts = shipped.product.section('actors/spawn-scripts') as readonly ScriptSpecies[];
  const camped = await zoneProduct(ZONE, shard => campedCreatures(shard, new Set(), scripts));
  // a legacy plan that hand-picks the roster and leaves its elites and night script out
  const legacy = [{ host: 'population.roster', rows: { file: 'actors/roster.json' } }] as Parameters<typeof withSectionPopulation>[1];
  expect(await withSectionPopulation(shipped.product, legacy), 'the old shard runs it as stored (CP16)').toEqual(legacy);
  await expect(withSectionPopulation(camped.product, legacy)).rejects.toThrow('its native plan names population.roster: drop those rows');
  // with no population rows the camps stand the family: its elites and every script no elite owns
  const family = (await withSectionPopulation(camped.product, [])).map(row => row.host);
  expect(family).toContain('population.elites');
  expect(family).toContain('population.spawn-script');
}, loadScaledMs(120_000));

test('a declared body scheduler stands the roster\'s with no roster file: the same bodies and blows on the same ticks', async () => {
  const shipped = await zoneProduct(ZONE);
  const scripts = shipped.product.section('actors/spawn-scripts') as readonly ScriptSpecies[];
  const roster = JSON.parse(new TextDecoder().decode(await shipped.product.file('actors/roster.json'))) as { hunt: { bands: { states: string[]; scripted?: boolean } } };
  const { states, scripted } = roster.hunt.bands;
  const withRoster = await zoneProduct(ZONE, shard => campedCreatures(shard, new Set(), scripts));
  // the format's `creatures.schedule` (0.102): what the roster file's hunt bands said, as a row
  const scheduled = await zoneProduct(ZONE, shard => ({ ...campedCreatures(shard, new Set(), scripts), schedule: { states, ...scripted === undefined ? {} : { scripted } } }) as never);
  const rosterless = { ...scheduled, product: { ...scheduled.product, hasFile: (path: string) => path !== 'actors/roster.json' && scheduled.product.hasFile(path) } };
  const a = await zoneRoom(withRoster), b = await zoneRoom(rosterless);
  try {
    expect(b.host.bodyBands, 'the schedule stands the roster\'s bands (the physics body LOD with them)').toEqual({ physics: true });
    const bare = await zoneRoom({ ...withRoster, product: { ...withRoster.product, hasFile: (path: string) => path !== 'actors/roster.json' && withRoster.product.hasFile(path) } });
    expect(bare.host.bodyBands, 'with neither, only the layered species\' data bands stand').toEqual({ physics: false });
    bare.dispose();
    const tape = Array.from({ length: 1200 }, (_, tick): HeadlessCommand[] =>
      [{ kind: 'player', moveX: Math.sin(tick / 200), moveZ: -1, yaw: tick / 300, ...tick % 90 === 10 ? { jump: true } : {} }]);
    const one = traceWorld(a, tape), two = traceWorld(b, tape);
    expect(two.events).toEqual(one.events);
    expect(two.bodies).toEqual(one.bodies);
  } finally { a.dispose(); b.dispose(); }
}, loadScaledMs(240_000));
