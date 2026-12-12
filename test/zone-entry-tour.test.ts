import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { approachBudget, arrived, cookedZoneFile, featuredZoneEntry, proofHeading, settledDeck, rejoinLegs, spawnApproach, portalExitPlan, unstick, takeStep, HOP_TAPS, resumeZoneEntry, retrySmokeEntries, retryZoneEntry, roadApproach, smokeBatches, tourWalkers, smokeGap, stagedTourProof, walkQueue, walkZoneEntryTour, zoneEntryCorridor, zoneEntryTour, type Tour } from '../src/scripts/zone-entry-tour.mjs';
import { zoneEntryGap } from '../src/scripts/page-release/flow.mjs';
import { TOUR_FEATURED as curated } from '../src/scripts/zone-entry-featured.mjs';

const cells = [
  {instance:'driftwood-isle', cell:[0, 0]},
  {instance:'far-reach', cell:[0, -1]},
  {instance:'west', cell:[-1, 0]},
  {instance:'south-west', cell:[-1, -1]},
] as const;

const featuredCells = [
  ...curated.filter(slug => slug !== 'driftwood-isle' && slug !== 'far-reach')
    .map((slug, index) => ({instance:slug === 'brasscap-mesa' ? 'blender-template' : slug, slug,
      cell:[index % 3 + 1, -Math.floor(index / 3)] as const})),
  {instance:'driftwood-isle', slug:'driftwood-isle', cell:[0,0] as const},
  {instance:'far-reach', slug:'far-reach', cell:[0,-1] as const},
];

test('WS_TOUR_WALKERS sets the walkers from 1 to 3; unset keeps three, or two in a CI loopback', () => {
  expect(tourWalkers(undefined, {})).toBe(3);
  expect(tourWalkers('loopback', {GITHUB_ACTIONS: 'true'})).toBe(2);
  expect(tourWalkers('loopback', {})).toBe(3);
  expect(tourWalkers(undefined, {WS_TOUR_WALKERS: ''})).toBe(3);
  expect(tourWalkers(undefined, {WS_TOUR_WALKERS: '1'})).toBe(1);
  expect(tourWalkers('loopback', {WS_TOUR_WALKERS: '3', GITHUB_ACTIONS: 'true'})).toBe(3);
  for (const bad of ['0', '4', 'two', '1.5']) expect(() => tourWalkers(undefined, {WS_TOUR_WALKERS: bad})).toThrow(/WS_TOUR_WALKERS must be 1, 2 or 3/u);
  expect(readFileSync('src/scripts/zone-entry-tour.mjs', 'utf8')).toContain('const walkers = tourWalkers(scope);');
});

test('the smoke seeds two real entries per featured shard and assigns 5/5/6', () => {
  const route = featuredZoneEntry(featuredCells, 476);
  expect(route).toHaveLength(16);
  expect(featuredZoneEntry([...featuredCells].reverse(), 476)).toEqual(route);
  expect(featuredZoneEntry(featuredCells, 477)).not.toEqual(route);
  const crossings = route.map((_, index) => index);
  expect(smokeBatches(crossings).map(batch => batch.length)).toEqual([5,5,6]);
  const hosted = smokeBatches(crossings, 2);
  expect(hosted.map(batch => batch.length)).toEqual([8,8]);
  expect(hosted.flat().sort((a,b) => a-b)).toEqual(crossings);
  expect(smokeBatches([1,7,14], 2)).toEqual([[1,14],[7]]);
  for (const cell of featuredCells) expect(route.filter(leg => leg.to.instance === cell.instance)).toHaveLength(2);
  const full = zoneEntryTour(featuredCells);
  for (const leg of route) expect(full).toContainEqual(leg);
  expect(route.filter(({to}) => to.instance === 'blender-template').map(({to}) => to.slug)).toEqual(['brasscap-mesa','brasscap-mesa']);
  expect(() => featuredZoneEntry(featuredCells.slice(1), 476)).toThrow(/missing featured/u);
});

test('a retry carries passed pairs forward and only redoes failed indexed pairs for the same build', () => {
  const route = featuredZoneEntry(featuredCells, 476), build = 'a'.repeat(40);
  const pairs = route.map(({from,to}, index) => ({index,from:from.instance,to:to.instance}));
  const all = pairs.map(pair => ({...pair,ms:700})), failed = new Set([1, 7, 14]);
  const arrivals = all.filter(pair => !failed.has(pair.index));
  const failures = pairs.filter(pair => failed.has(pair.index)).map(pair => ({...pair,reason:'timed out'}));
  const report = {engine:'webkit',profile:'phone',mode:'smoke',seed:476,build,cells:featuredCells,expected:16,
    arrivals, failures, failure:failures[0], pass:false};
  expect(stagedTourProof({deploy:{zoneEntry:report}})).toBe(report);
  expect(stagedTourProof(report)).toBe(report);
  expect(retrySmokeEntries(route, report, build, 476)).toEqual({arrivals,pending:[1,7,14]});
  expect(() => retrySmokeEntries(route, report, 'b'.repeat(40), 476)).toThrow(/same staging build/u);
  expect(() => retrySmokeEntries(route, report, build, 477)).toThrow(/seed/u);
  expect(() => retrySmokeEntries(route, {...report,scope:'loopback'}, build, 476)).toThrow(/same staging build/u);
  expect(retrySmokeEntries(route, {...report,scope:'loopback'}, build, 476, 'loopback').pending).toEqual([1,7,14]);
  expect(() => retrySmokeEntries(route, {...report,arrivals:[...arrivals, ...arrivals.slice(0, 1)]}, build, 476)).toThrow(/pair/u);
  const {failure: _failure, ...held} = report;
  // QA 11-23-b row 20: the first crossing into each zone but Driftwood also goes to the main menu and back, then crosses back
  const rejoin = new Set(rejoinLegs(route));
  expect(rejoin.size).toBe(7);
  expect([...rejoin].map(index => route[index]?.to.instance)).not.toContain('driftwood-isle');
  expect(new Set([...rejoin].map(index => route[index]?.to.instance)).size).toBe(7);
  const crossedOnly = {...held,pass:true,arrivals:all,failures:[]};
  expect(zoneEntryGap(crossedOnly, build)).toMatch(/no menu-and-back for /u);
  const complete = {...crossedOnly,arrivals:all.map(row => rejoin.has(row.index) ? {...row,rejoinMs:9000,returnMs:30_000} : row)};
  const loopback = {...complete,scope:'loopback'};
  expect(zoneEntryGap(complete, build)).toBeUndefined();
  expect(zoneEntryGap(loopback, build)).toMatch(/16 seeded crossings/u);
  expect(zoneEntryGap(complete, 'b'.repeat(40))).toMatch(/for this build/u);
  expect(smokeGap({...report,pass:true})).toMatch(/16 seeded crossings/u);
  expect(smokeGap({...report,pass:true,arrivals:all.map((pair, index) => index===0 ? {...pair,to:pair.from} : pair),failures:[]})).toMatch(/16 seeded crossings/u);
});

test('a loopback batch resumes its own failed pairs and covers the full route across three jobs', () => {
  const build = 'a'.repeat(40), seed = 476;
  const route = featuredZoneEntry(featuredCells, seed);
  const batches = smokeBatches(route);
  expect(batches.map(batch => batch.length)).toEqual([5,5,6]);
  expect(batches.flat()).toEqual(route);
  const batch = batches[1];
  if (batch === undefined) throw new Error('Missing second batch');
  const pairs = batch.map(({from,to}, index) => ({index,from:from.instance,to:to.instance}));
  const arrivals = pairs.slice(1).map(pair => ({...pair,ms:700}));
  const report = {mode:'smoke',scope:'loopback',batch:1,build,seed,engine:'webkit',profile:'phone',
    cells:featuredCells,expected:batch.length,arrivals,failures:[{...pairs[0],reason:'timed out'}],pass:false};
  expect(retrySmokeEntries(batch, report, build, seed, 'loopback', 1)).toEqual({arrivals,pending:[0]});
  expect(() => retrySmokeEntries(batch, report, build, seed, 'loopback', 0)).toThrow(/batch/u);
});

test('opens with Driftwood into Sky Reach and walks both directions of every live edge in one circuit', (): void => {
  const route = zoneEntryTour(cells);
  expect(route[0]).toEqual({from:cells[0], to:cells[1]});
  expect(route).toHaveLength(8);
  const directions = new Set(route.map(({from, to}): string => `${from.instance}/${to.instance}`));
  expect(directions.size).toBe(8);
  for (const [index, {from, to}] of route.entries()) {
    expect(from).toBe(index === 0 ? cells[0] : route[index-1]?.to);
    expect(Math.abs(from.cell[0]-to.cell[0])+Math.abs(from.cell[1]-to.cell[1])).toBe(1);
    expect(directions.has(`${to.instance}/${from.instance}`)).toBe(true);
  }
  expect(route.at(-1)?.to).toBe(cells[0]);
});

test('refuses a partial tour when a live cell is disconnected', (): void => {
  expect((): void => { zoneEntryTour([...cells, {instance:'stranded', cell:[3, 3]}]); }).toThrow(/outside the walking tour/u);
});

test('a held crossing reports the active approach waypoint and last player position', async () => {
  const state = { cells: cells.slice(0, 2), pitch: 562.5, home: 'driftwood-isle', feet: {x:0,z:0} };
  const page = {
    evaluate: async (run: (arg: unknown) => unknown, arg: unknown) => run(arg),
    keyboard: {
      async down(key: string) { if (key === 'KeyW') throw new Error('Could not press move\nBrowser details'); },
      async up() {},
    },
  } as unknown as Parameters<typeof walkZoneEntryTour>[0];
  const verdict: Tour = {expected: 0, arrivals: [], pass: false};
  const originalWindow = globalThis.window, originalDocument = globalThis.document;
  vi.stubGlobal('window', {__wildshard:{shard:{grid:{state:() => state}},world:{player:{}}}});
  vi.stubGlobal('document', {querySelectorAll:() => []});
  try {
    await walkZoneEntryTour(page, {x:0,z:0}, verdict, () => {}, {restart: async () => page});
    expect(verdict.pass).toBe(false);
    expect(verdict.arrivals).toEqual([]);
    expect(verdict.failure).toEqual({
      from: 'driftwood-isle', to: 'far-reach',
      reason: 'Could not press move (walk waypoint (0.0, -235.0)) (home driftwood-isle, gate none, feet 0.0, 0.0)',
    });
  } finally {
    vi.stubGlobal('window', originalWindow);
    vi.stubGlobal('document', originalDocument);
  }
});

test('resumes only the next crossing after an exact live route prefix', (): void => {
  const build = 'a'.repeat(40), route = zoneEntryTour(cells);
  const prefix = {
    build, engine:'webkit', profile:'phone', pass:false, expected:route.length,
    arrivals:[{from:'driftwood-isle',to:'far-reach',ms:25}],
    failure:{from:'far-reach',to:'south-west',reason:'entry timed out'},
  };
  expect(resumeZoneEntry(route, prefix, build, 2)).toEqual(prefix.arrivals);
  expect(() => resumeZoneEntry(route, prefix, build, 3)).toThrow(/next crossing/u);
  expect(() => resumeZoneEntry(route, {...prefix, build:'b'.repeat(40)}, build, 2)).toThrow(/same staging build/u);
  expect(() => resumeZoneEntry(route, {...prefix, arrivals:[{...prefix.arrivals[0], to:'west'}]}, build, 2)).toThrow(/live route/u);
  expect(() => resumeZoneEntry(route, {...prefix, failure:{from:'far-reach',to:'west',reason:'hold'}}, build, 2)).toThrow(/live route/u);
});

test('retries the same crossing once and reports the second failure', async () => {
  const calls: number[] = [];
  const result = await retryZoneEntry(async attempt => {
    calls.push(attempt);
    return `failed ${String(attempt)}`;
  });
  expect(calls).toEqual([1,2]);
  expect(result).toBe('failed 2');
  calls.length = 0;
  expect(await retryZoneEntry(async attempt => { calls.push(attempt); return undefined; })).toBeUndefined();
  expect(calls).toEqual([1]);
  calls.length = 0;
  expect(await retryZoneEntry(async attempt => { calls.push(attempt); return attempt === 1 ? 'busy' : undefined; })).toBeUndefined();
  expect(calls).toEqual([1,2]);
});

test('returns to a held source over the shortest directed route already qualified', (): void => {
  const route = zoneEntryTour(cells);
  const saved = route.slice(0, 6);
  expect(zoneEntryCorridor(saved,'driftwood-isle','south-west')).toEqual(route.slice(0,2));
  expect(zoneEntryCorridor(saved,'driftwood-isle','driftwood-isle')).toEqual([]);
  expect(() => zoneEntryCorridor(route.slice(0,1),'far-reach','driftwood-isle')).toThrow(/No completed route/u);
});

test('rides the long public road from Nine’s west gate and walks both turn-ins', (): void => {
  const farReach = {instance:'far-reach', cell:[0, -1]} as const;
  const nine = {instance:'nine-dragon-stack', cell:[1, -1]} as const;
  const plot = {instance:'open-plot-4-1', cell:[2, -1]} as const;
  const pitch = 562.5, center = {x: pitch, z: -pitch};
  const plan = roadApproach(farReach, {from:nine, to:plot}, center, pitch);
  expect(plan).toEqual([
    {x:281.25, z:-562.5, ride:false},
    {x:281.25, z:-843.75, ride:true},
    {x:562.5, z:-843.75, ride:true},
    {x:843.75, z:-843.75, ride:true},
    {x:843.75, z:-562.5, ride:true},
  ]);
  expect(roadApproach(farReach, {from:nine, to:farReach}, center, pitch)).toEqual(plan.slice(0, 1));
});

test('uses the declared walk out of a portal arrival and rejoins the road from the actual deck', (): void => {
  const center = {x:562.5, z:-562.5};
  const route = [[0.95, 125, 7.5], [5.5, 125, 2], [6, 125, -14], [12, 125, -20]] as const;
  const roads = [[-236, 0, 0], [0, 0, 236]] as const;
  const plan = portalExitPlan(roads.map(at => ({road:{at}, route})), center, {x:-1,z:0});
  expect(plan).toEqual({
    walk: [{x:563.45,z:-555}, {x:568,z:-560.5}, {x:568.5,z:-576.5}, {x:574.5,z:-582.5}],
    decks: [{x:326.5,z:-562.5,dx:-1,dz:0}, {x:562.5,z:-326.5,dx:0,dz:1}],
  });
  expect(portalExitPlan([], center, {x:-1,z:0})).toBeNull();
});

test("budgets a fresh guest's swim round Driftwood's harbour by its length, never under two minutes", (): void => {
  // opus-gate-p0 on staging 6bab8fcc: a guest from the pier swam to the east approach in 168 s at about 2.6 m/s
  const spawn = {x:-0.5, z:-194};
  const west = [{x:-235, z:-194, ride:false}, {x:-235, z:0, ride:false}, {x:-235, z:0, ride:false}];
  expect(approachBudget(spawn, west)).toBeGreaterThanOrEqual(200_000);
  expect(approachBudget(spawn, west)).toBeLessThanOrEqual(240_000);
  expect(approachBudget({x:0, z:-194}, [{x:0, z:-235, ride:false}])).toBe(120_000);
});

test('QA 11-29 row 15: an arrival that opens a refusal card fails with its words, not a wait timeout', async () => {
  // v0.1.104's held crossing: the page reloaded into Dunes and showed its refusal card while the tour waited 71 s for play
  const page = {
    waitForFunction: async (run: (arg: unknown) => unknown, arg: unknown) => ({ jsonValue: async () => run(arg) }),
  } as unknown as Parameters<typeof arrived>[0];
  const card = { textContent: 'Signal Dunes could not load\n  Sampler shardfile:e413: GPU mips need a raw (uncompressed) KTX2', getClientRects: () => [{}] };
  const originalWindow = globalThis.window, originalDocument = globalThis.document;
  vi.stubGlobal('window', {__wildshard:{shard:{grid:{state:() => ({home:'driftwood-isle', inside:null})}}}});
  vi.stubGlobal('document', {querySelector: (selector: string) => selector.includes('.ws-load-error') ? card : null});
  try {
    await expect(arrived(page, 'sunscar-dunes', {x:0, z:0}, Date.now()+1000))
      .rejects.toThrow('The arrival refused: Signal Dunes could not load Sampler shardfile:e413: GPU mips need a raw (uncompressed) KTX2');
  } finally {
    vi.stubGlobal('window', originalWindow);
    vi.stubGlobal('document', originalDocument);
  }
});

test('a portal landing counts once the walker has stood on one deck, not on its first frame', async (): Promise<void> => {
  // v0.1.81's Nine Dragon retry: the page put the walker on the north deck, the pad, north again, then the room seated it on
  // the south deck; the first read sent it along the north road from the south deck into the cell wall (opus-fp21)
  const run = async (reads: readonly number[]): Promise<number> => {
    let clock = 0, at = 0;
    return settledDeck(async () => reads[Math.min(at++, reads.length-1)] ?? 0,
      {hold:1500, deadline:10_000, now:() => clock, pause:async () => { clock += 150; }});
  };
  const north = 1, south = 3;
  expect(await run([north, 0, north, south, ...Array<number>(20).fill(south)])).toBe(south);
  expect(await run(Array<number>(20).fill(north))).toBe(north);
  // a walker that slides off the deck's edge keeps the deck it last stood on; one that never landed gets none
  expect(await run([south, south, 0])).toBe(south);
  expect(await run([0])).toBe(0);
});

test("the arrival's walk proof turns a quarter each try, so a seat by a wall still proves walk input", (): void => {
  // v0.1.81's train held on Nine Dragon: its menu-and-back seat by the spawn deck's wall moved 0.07 to 0.11 m per try toward
  // the zone's centre, and the proof walked only that way for the whole entry window (opus-fp21, staging 1e4f845e)
  const turns = [0, 1, 2, 3].map(proofHeading);
  expect(turns[0]).toBe(0);
  const facing = turns.map(turn => [Math.round(Math.sin(turn)), Math.round(Math.cos(turn))].join(','));
  expect(new Set(facing).size).toBe(4);
  expect(proofHeading(4)).toBe(0);
  expect(proofHeading(5)).toBe(turns[1]);
});

test('steps round a pillar on the straight line: hops between side-steps that alternate and grow', (): void => {
  // open-plot-2-0's centre pillar held the walker at z -1122.8 through two minutes of hops (opus-gate-p0, staging 6bab8fcc)
  expect(unstick(0)).toEqual({key:'Space', ms:0});
  const steps = [1, 3, 5, 7].map(unstick);
  expect(steps.map(step => step.key)).toEqual(['KeyD', 'KeyA', 'KeyD', 'KeyA']);
  let offset = 0;
  const reach = steps.map(step => { offset += (step.key === 'KeyD' ? 1 : -1)*step.ms; return Math.abs(offset); });
  expect(reach[2]).toBeGreaterThan(reach[0] ?? 0);
  expect(Math.max(...steps.map(step => step.ms))).toBeLessThanOrEqual(4000);
});

test('a lost hop is tried again: every other stall step hops (FER30)', (): void => {
  // Driftwood's entry decks stand 0.78 m over the shore beside them; only a hop climbs that. One hop then only side-steps
  // failed a local tour at 95acae008 at (-235.6, -5.5) when the one hop was lost.
  const keys = Array.from({length: 12}, (_, attempt) => unstick(attempt).key);
  expect(keys.filter(key => key === 'Space')).toHaveLength(6);
  for (let attempt = 0; attempt < 12; attempt += 2) expect(unstick(attempt)).toEqual({key:'Space', ms:0});
});

test('a hop taps far enough apart that a slow frame still reads one (FER30)', async (): Promise<void> => {
  // the page keeps a press for 120 ms (InputService buffer.ms) and reads it once a frame
  const at: number[] = [];
  let now = 0;
  const keyboard = {press: async (key: string): Promise<void> => { expect(key).toBe('Space'); at.push(now); },
    down: async (): Promise<void> => { throw new Error('a hop holds no key'); }, up: async (): Promise<void> => { throw new Error('a hop lets go of nothing'); }};
  await takeStep(keyboard, unstick(0), async (ms: number) => { now += ms; });
  expect(at).toHaveLength(HOP_TAPS);
  expect(HOP_TAPS).toBeGreaterThanOrEqual(3);
  for (let i = 1; i < at.length; i++) expect((at[i] ?? 0) - (at[i - 1] ?? 0)).toBeGreaterThan(120);
  const log: string[] = [];
  const side = {press: async (): Promise<void> => { throw new Error('a side-step taps nothing'); },
    down: async (key: string): Promise<void> => { log.push(`down ${key}`); }, up: async (key: string): Promise<void> => { log.push(`up ${key}`); }};
  await takeStep(side, unstick(1), async (ms: number) => { log.push(`wait ${String(ms)}`); });
  expect(log).toEqual(['up KeyW', 'down KeyD', 'wait 800', 'up KeyD']);
});

test("a fresh guest reaches the gate's centre line first, then walks along it to the approach", (): void => {
  // mirror-salt's straight line from its spawn to the west approach climbs onto a ledge and meets a rock wall at
  // (1455, 1717); the centre line is clear (opus-gate-p0, staging 6bab8fcc)
  const center = {x:1687.5, z:1687.5};
  expect(spawnApproach('mirror-salt', {x:1673, z:1837.5}, center, -1, 0)).toEqual([
    {x:1562.5, z:1687.5, ride:false}, {x:1452.5, z:1687.5, ride:false}]);
  // it joins the line on the gate's half, clear of the centre (open-plot-4-2's centre piece held the walker at (1134.9, 8.7))
  expect(spawnApproach('open-plot-4-2', {x:1124, z:-45}, {x:1125, z:0}, -1, 0)).toEqual([
    {x:1000, z:0, ride:false}, {x:890, z:0, ride:false}]);
  expect(spawnApproach('made-up-plain', {x:-562.5+200, z:30}, {x:-562.5, z:0}, 0, 1)).toEqual([
    {x:-562.5, z:125, ride:false}, {x:-562.5, z:235, ride:false}]);
  // already on the line: straight along it
  expect(spawnApproach('open-plot-2-0', {x:-1, z:-1170}, {x:0, z:-1125}, 0, 1)).toEqual([{x:0, z:-890, ride:false}]);
  // Driftwood keeps the shore route round its harbour
  expect(spawnApproach('driftwood-isle', {x:-0.5, z:-194}, {x:0, z:0}, -1, 0)).toEqual([
    {x:-235, z:-194, ride:false}, {x:-235, z:0, ride:false}]);
});

test("a fresh Fossil Badlands guest goes round the centre block to the north gate", (): void => {
  // v0.1.60's smoke (seed 3519934230, crossing 9) held at the block's south face on the straight line from the spawn
  const center = {x:-562.5, z:-1125}, spawn = {x:-562.5, z:-1170};
  expect(spawnApproach('open-plot-fossil-badlands', spawn, center, 0, 1)).toEqual([
    {x:-562.5, z:-1185, ride:false},
    {x:-500, z:-1185, ride:false},
    {x:-500, z:-1000, ride:false},
    {x:-562.5, z:-1000, ride:false},
    {x:-562.5, z:-890, ride:false}]);
  // its other gates keep the shared rule
  expect(spawnApproach('open-plot-fossil-badlands', spawn, center, 1, 0)).toEqual([
    {x:-437.5, z:-1125, ride:false}, {x:-327.5, z:-1125, ride:false}]);
});

test("a fresh Mossgate guest goes north round the wall west of the spawn to the west gate", (): void => {
  // v0.1.76's smokes (seeds 2943271062, 1436109927) held at (553.3, 567.9) on the straight line west of the spawn
  const center = {x:562.5, z:562.5}, spawn = {x:562.8, z:564.3};
  expect(spawnApproach('mossgate', spawn, center, -1, 0)).toEqual([
    {x:562.5, z:602.5, ride:false},
    {x:437.5, z:602.5, ride:false},
    {x:437.5, z:562.5, ride:false},
    {x:327.5, z:562.5, ride:false}]);
  // its other gates keep the shared rule
  expect(spawnApproach('mossgate', spawn, center, 1, 0)).toEqual([{x:797.5, z:562.5, ride:false}]);
});

test("a fresh Mossgate guest leaves the spawn's fenced yard east before the south gate", (): void => {
  // v0.1.81's smoke (seed 2374405940) and its retry held at (559.0, 545.1) against the yard's low south fence; the
  // x 18 column is clear to the gate (opus-fp21's capsule scan and a staging walk on 1e4f845e, 40 s)
  const center = {x:562.5, z:562.5}, spawn = {x:563.7, z:565};
  expect(spawnApproach('mossgate', spawn, center, 0, -1)).toEqual([
    {x:570.5, z:563.5, ride:false},
    {x:580.5, z:553.5, ride:false},
    {x:580.5, z:352.5, ride:false},
    {x:562.5, z:327.5, ride:false}]);
  // the north gate keeps the shared rule
  expect(spawnApproach('mossgate', spawn, center, 0, 1)).toEqual([{x:562.5, z:797.5, ride:false}]);
});

test("a fresh Brasscap guest leaves town around the canyon wall before taking the east gate", (): void => {
  const center = {x:-562.5, z:-562.5}, depot = {x:-564.1, z:-559.9};
  expect(spawnApproach('brasscap-mesa', depot, center, 1, 0)).toEqual([
    {x:-558.5, z:-559.9, ride:false},
    {x:-558.5, z:-517.5, ride:false},
    {x:-487.5, z:-517.5, ride:false},
    {x:-437.5, z:-562.5, ride:false},
    {x:-327.5, z:-562.5, ride:false}]);
});

test('PV30: a cooked page reads a zone portal rows from the part its whole manifest lists, hash-checked', async () => {
  const { createHash } = await import('node:crypto');
  const edge = new TextEncoder().encode(JSON.stringify({entryways:[{portal:{road:{at:[0, 0, 236]}, route:[[0, 125, 30]]}}]}));
  const pad = new Uint8Array(7), part = new Uint8Array([...pad, ...edge]);
  const hash = createHash('sha256').update(edge).digest('hex');
  const v = 'shards/nine/0.0.12/cooks/1.19.0/h/', common = 'shards/nine/0.0.12/common/';
  const store = new Map<string, Uint8Array>([
    [`https://cooked.test/${v}index.json`, new TextEncoder().encode(JSON.stringify({
      objects:{'assets/spawn/whole.json':`${v}whole.json`, 'assets/spawn/parts/p.pack.br':`${common}p.pack.br`},
      manifests:[{url:'/assets/spawn/entry.json', set:'entry'}, {url:'/assets/spawn/whole.json', set:'whole'}]}))],
    [`https://cooked.test/${v}whole.json`, new TextEncoder().encode(JSON.stringify({
      files:[{url:'/shardfiles/nine/shard.json', bytes:1, hash:'x'}, {url:'/shardfiles/nine/sections/world/edge.json?v=1', bytes:edge.length, hash}],
      parts:[{url:'/assets/spawn/parts/p.pack.br', members:[[1, pad.length]]}]}))],
    [`https://cooked.test/${common}p.pack.br`, part],
  ]);
  const read = async (url: string): Promise<Uint8Array | null> => store.get(url) ?? null;
  const table = {origin:'https://cooked.test', zones:[{slug:'nine', index:`${v}index.json`}]};
  const bytes = await cookedZoneFile(table, 'nine', '/shardfiles/nine/sections/world/edge.json', read);
  expect(JSON.parse(new TextDecoder().decode(bytes ?? new Uint8Array()))).toEqual(JSON.parse(new TextDecoder().decode(edge)));
  expect(await cookedZoneFile(table, 'other', '/shardfiles/other/sections/world/edge.json', read)).toBeNull();
  expect(await cookedZoneFile(table, 'nine', '/shardfiles/nine/sections/world/none.json', read)).toBeNull();
  part[pad.length] = 0x5b;
  await expect(cookedZoneFile(table, 'nine', '/shardfiles/nine/sections/world/edge.json', read)).rejects.toThrow(/fails its hash/u);
  store.set(`https://cooked.test/${v}index.json`, new TextEncoder().encode(JSON.stringify({objects:{'assets/spawn/whole.json':'shards/elsewhere/whole.json'},
    manifests:[{url:'/assets/spawn/whole.json', set:'whole'}]})));
  await expect(cookedZoneFile(table, 'nine', '/shardfiles/nine/sections/world/edge.json', read)).rejects.toThrow(/outside nine/u);
});

// Meta FAST-ENGINE-RELEASE FER35: v0.1.111's fixed batches of 5, 5 and 6 crossings left the first walker walking 5.0 minutes
// and the third 3.0, and the tour waited for the slowest. Made-up crossing times on a made-up clock: nothing walks.
test('three walkers pulling crossings from one queue end at the shortest possible wall time', async () => {
  // Five slow crossings first, as a fixed first batch would get them, then eleven quick ones: 26 units of walking.
  const times = [3, 3, 3, 3, 3, ...Array.from({length: 11}, () => 1)];
  const run = async (walk: (each: (index: number) => Promise<void>) => Promise<void>) => {
    let now = 0;
    const timers: {at: number, done: () => void}[] = [];
    const walked: number[] = [];
    const each = (index: number) => new Promise<void>(done => { timers.push({at: now + (times[index] ?? 0), done: () => { walked.push(index); done(); }}); });
    const all = walk(each);
    for (;;) {
      await new Promise(resolve => setImmediate(resolve));
      timers.sort((a, b) => a.at - b.at);
      const next = timers.shift();
      if (next === undefined) break;
      now = next.at;
      next.done();
    }
    await all;
    return {wall: now, walked: walked.toSorted((a, b) => a - b)};
  };
  const crossings = times.map((_, index) => index);
  const queued = await run(each => walkQueue(crossings, 3, index => each(index)));
  const bound = Math.max(Math.ceil(times.reduce((a, b) => a + b, 0) / 3), ...times);
  expect(queued).toEqual({wall: bound, walked: crossings});
  expect(bound).toBe(9);
  // The fixed split this replaces: the first walker's five slow crossings alone take 15.
  const fixed = await run(each => Promise.all(smokeBatches(crossings).map(async batch => { for (const index of batch) await each(index); })).then(() => undefined));
  expect(fixed.wall).toBe(15);
  // No walker for an empty queue, and never more walkers than crossings.
  const lanes = new Set<number>();
  await walkQueue([1, 2], 3, async (_item, walker) => { lanes.add(walker); });
  expect([...lanes].sort()).toEqual([0, 1]);
  await walkQueue([], 3, () => Promise.reject(new Error('no crossing')));
});

test('a loopback batch in CI keeps its fixed split: one walker walks smokeBatches\' slice', () => {
  const crossings = Array.from({length: 16}, (_, index) => index);
  expect(smokeBatches(crossings).map(batch => batch.length)).toEqual([5, 5, 6]);
  const source = readFileSync('src/scripts/zone-entry-tour.mjs', 'utf8');
  expect(source).toContain('const route = batchId === undefined ? draw : smokeBatches(draw)[batchId];');
  expect(source).toContain('await walkQueue(pending, batchId === undefined ? walkers : 1, async (index, lane) => {');
});
