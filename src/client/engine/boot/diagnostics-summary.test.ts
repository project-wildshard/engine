import { expect, it } from 'vitest';
import { compactBootDiagnostics, diagnosticBuild, diagnosticPath, diagnosticSummary, safeBootDiagnostics, DIAGNOSTIC_PRIVACY } from './diagnostics';
import type { BootTiming } from '../../../shared/engine/boot/timing';

// LD3 (J208): Jake's d91507e paste named its 34.6 s wait only as resource-N and operation-N.
const ORIGIN = 'https://play.wildshard.io';

it('accepts bare commit and legacy build stamps while refusing arbitrary labels',()=>{
  expect(diagnosticBuild('ad3996fc')).toBe('ad3996fc');
  expect(diagnosticBuild('ad3996fc139265a6c38f2c583bb11d0d0d0d0d0d')).not.toBe('unknown');
  expect(diagnosticBuild('d91507e-mw810im4')).toBe('d91507e-mw810im4');
  for(const value of ['PRIVATE','/b/ad3996fc/x.js','ad3996fc?token=PRIVATE',null])expect(diagnosticBuild(value)).toBe('unknown');
});

it('lists every request-free gap over 500 ms after merging overlapping page requests',()=>{
  const timing={entries:[{realm:'page',operation:'game-stage:home',start:0,end:12000}],resources:[
    {realm:'page',startTime:1000,responseEnd:6000}, {realm:'page',startTime:3000,responseEnd:8000},
    {realm:'page',startTime:10000,responseEnd:10500}, {realm:'page',startTime:11000,responseEnd:11499},
    {realm:'worker:1',startTime:0,responseEnd:12000},
  ]} as unknown as BootTiming;
  const line=compactBootDiagnostics(timing).timeline.at(-1);
  expect(line).toBe('request-free gaps >0.5 s (page clock, start+duration s): 0+1 (home), 8+2 (home), 11.499+0.501 (home)');
  // The worker's local clock is unrelated; only its measured translation can
  // fill the 8-to-10 second page-clock gap. Navigation fills the opening gap.
  const aligned={...timing,navigation:{requestStart:0,responseEnd:1000},resources:[...timing.resources,
    {realm:'worker:2',startTime:50000,responseEnd:52000,pageStart:8000,pageEnd:10000}]};
  expect(compactBootDiagnostics(aligned).timeline.at(-1)).toBe('request-free gaps >0.5 s (page clock, start+duration s): 11.499+0.501 (home)');
  expect(compactBootDiagnostics(undefined).timeline).toEqual(['timeline (LS1): unavailable']);
});

it('TP4: a request-free stretch names the load steps it ran, most time first',()=>{
  // Jake's 11-28 paste had no request for 3.7 s and nothing to say what the page did in it
  const timing={entries:[{realm:'page',operation:'game-stage:spawnDetail',start:1000,end:2400},
    {realm:'page',operation:'game-stage:shaders',start:2400,end:3200},{realm:'page',operation:'game-stage:firstFrame',start:3200,end:3900},
    {realm:'page',operation:'game-stage:audio',start:3900,end:3901},{realm:'page',operation:'wait:other',start:0,end:4000}],
  resources:[{realm:'page',startTime:0,responseEnd:1000}]} as unknown as BootTiming;
  expect(compactBootDiagnostics(timing).timeline.at(-1)).toBe('request-free gaps >0.5 s (page clock, start+duration s): 1+3 (spawnDetail shaders firstFrame audio)');
});

it('names this page\'s own files by path and keeps every other URL private', () => {
  expect(diagnosticPath(`${ORIGIN}/b/d91507e-mw810im4/control-0-0-startup-BrJ0bkDk.js`, ORIGIN)).toBe('/b/d91507e-mw810im4/control-0-0-startup-BrJ0bkDk.js');
  expect(diagnosticPath(`${ORIGIN}/shardfiles/driftwood-isle/discovery.json?v=dbeeb0ab&token=secret`, ORIGIN)).toBe('/shardfiles/driftwood-isle/discovery.json?v=dbeeb0ab');
  expect(diagnosticPath('/assets/spawn/a.json?v=not-hex', ORIGIN)).toBe('/assets/spawn/a.json');
  expect(diagnosticPath(`${ORIGIN}/api/saves/player-123`, ORIGIN)).toBeNull();
  expect(diagnosticPath(`${ORIGIN}/players/PRIVATE_PLAYER/save.bin`, ORIGIN)).toBeNull(); // same origin is not public
  expect(diagnosticPath('//evil.example/b/x.js', ORIGIN)).toBeNull();
  expect(diagnosticPath('/version.json', ORIGIN)).toBe('/version.json');
  expect(diagnosticPath(`${ORIGIN}/assets/a%20b/c.bin`, ORIGIN)).toBe('/assets/…/c.bin');
  expect(diagnosticPath('https://api.wildshard.io/v1/hello', ORIGIN)).toBeNull();
  expect(diagnosticPath(`https://user:pass@play.wildshard.io/x.js`, ORIGIN)).toBeNull();
  expect(diagnosticPath('blob:https://play.wildshard.io/123', ORIGIN)).toBeNull();
  expect(diagnosticPath('/x.js', 'null')).toBeNull(); // an opaque origin (file:, sandboxed) names nothing
});

it('leads with the slowest step, what ran inside it and the request gap (Jake\'s 52 s reload shape)', () => {
  const page = (operation: string, start: number, end: number) => ({ realm: 'page', operation, start, end });
  const lines = diagnosticSummary([
    page('app:entry-and-session-preparation', 321, 36481), page('app:selected-discovery', 456, 35084),
    page('download:cache-check', 1200, 33300), page('game-stage:server', 40000, 45100), page('game-stage:home', 37000, 41500),
    { realm: 'service-worker', operation: 'sw:request', start: 0, end: 60000 },
  ], [
    { realm: 'page', url: '/assets/spawn/driftwood-isle-grid-phone-9eaf1a898d98629d.json', startTime: 457 },
    { realm: 'page', url: '/version.json', startTime: 600 },
    { realm: 'page', url: '/shardfiles/driftwood-isle/shard.json?v=f102bc31', startTime: 33318 },
  ]);
  expect(lines[0]).toBe('summary: slowest step app:selected-discovery · 34.6 s (0.5 s → 35.1 s)');
  expect(lines[1]).toBe('  longest inside it: download:cache-check · 32.1 s (1.2 s → 33.3 s)');
  expect(lines[2]).toBe('  no page request started for 32.7 s (0.6 s → 33.3 s); the next was /shardfiles/driftwood-isle/shard.json?v=f102bc31');
  expect(lines[3]).toBe('  next slowest: game-stage:server 5.1 s · game-stage:home 4.5 s');
  expect(diagnosticSummary([], [])).toEqual(['summary: no completed page step']);
});

it('exports engine operation and wait names, paths for own files, and still hides free text', () => {
  const own = `${location.origin}/shardfiles/driftwood-isle/discovery.json?v=dbeeb0ab`;
  const timing = { version: 1, build: 'd91507e-mw810im4', attempt: '1', attemptCount: 1, timeOrigin: 1,
    entries: [
      { id: 1, build: null, attempt: '1', realm: 'page', operation: 'app:selected-discovery', start: 456, end: 35084, result: 'complete', detail: {} },
      { id: 2, build: null, attempt: '1', realm: 'page', operation: 'download:cache-check', start: 500, end: 33300, result: 'complete', detail: { files: 480 } },
      { id: 3, build: null, attempt: '1', realm: 'page', operation: `wait:GLTF decode ${own}`, start: 1, end: 2, result: 'complete', detail: {} },
      { id: 4, build: null, attempt: '1', realm: 'page', operation: 'wait:Player <script> name\nPRIVATE', start: 1, end: 2, result: 'complete', detail: {} },
      { id: 5, build: null, attempt: '1', realm: 'page', operation: `download:${own}`, start: 1, end: 2, result: 'complete', detail: { url: own } },
      ...['app:PRIVATE_PLAYER', 'download:PRIVATE_TOKEN', 'wait:Player Alice PRIVATE', 'wait:GLTF decode /x?token=PRIVATE',
        'wait:GLTF decode HTTPS://private.invalid/PRIVATE', 'wait:GLTF decode //private.invalid/PRIVATE', 'game-stage:PRIVATE'].map((operation, index) =>
        ({ id: 6 + index, build: null, attempt: '1', realm: 'page', operation, start: 1, end: 2, result: 'complete', detail: {} })),
      { id: 13, build: null, attempt: '1', realm: 'page', operation: 'wait:Link 29 shader programs', start: 1, end: 2, result: 'complete', detail: {} },
    ],
    resources: [{ url: own, realm: 'page', initiator: 'fetch', startTime: 33318 }, { url: 'https://private.invalid/x?t=PRIVATE', realm: 'page', startTime: 2 }],
    counters: {}, active: [],
  } as unknown as BootTiming;
  const out = safeBootDiagnostics(timing) as { exportPrivacy: string; summary: string[]; entries: { operation: string; detail: { resource?: string } }[]; resources: { url: string }[] };
  expect(out.exportPrivacy).toBe(DIAGNOSTIC_PRIVACY);
  expect(out.summary[0]).toContain('app:selected-discovery · 34.6 s');
  expect(out.entries.map(row => row.operation)).toEqual(['app:selected-discovery', 'download:cache-check',
    'wait:GLTF decode /shardfiles/driftwood-isle/discovery.json?v=dbeeb0ab', 'operation-4', 'download:/shardfiles/driftwood-isle/discovery.json?v=dbeeb0ab',
    'operation-6', 'download:resource-1', 'operation-8', 'operation-9', 'wait:GLTF decode resource-2', 'operation-11', 'operation-12', 'wait:Link 29 shader programs']);
  expect(out.entries[4]?.detail.resource).toBe('/shardfiles/driftwood-isle/discovery.json?v=dbeeb0ab');
  expect(out.resources.map(row => row.url)).toEqual(['/shardfiles/driftwood-isle/discovery.json?v=dbeeb0ab', 'resource-3']);
  expect(JSON.stringify(out)).not.toContain('PRIVATE');
});

it('keeps every counter when two of this page\'s files share one path (LS4: the fresh grid lost 5 of 506)', () => {
  // LD6's longest chunk names pass 96 characters, so each is elided to `/b/c/…`; a query keeps only `v`
  const long = (tail: string) => `${location.origin}/b/c/late-session-ui-clientBossFight-clientQuestPage-clientHeldMelee-sceneMotion-chapterDirector-${tail}-xpdLsmDR.js`;
  const files = [long('ga277qpn'), long('nqk26a5y'), long('ia6jzioh'), `${location.origin}/assets/spawn/a.json?x=1`, `${location.origin}/assets/spawn/a.json?x=2`];
  const counters = Object.fromEntries(files.map((file, index) => [`download:${file}`, { loaded: index + 1, total: null, unit: 'decoded-body-bytes', at: index, events: 1 }]));
  const timing = { version: 1, build: null, attempt: '1', attemptCount: 1, timeOrigin: 1, entries: [], counters, active: [],
    resources: [{ url: files[1], realm: 'page', startTime: 1 }, { url: files[0], realm: 'page', startTime: 2 }, { url: files[1], realm: 'page', startTime: 3 }] } as unknown as BootTiming;
  const out = safeBootDiagnostics(timing) as { counters: Record<string, { loaded: number }>; resources: { url: string }[] };
  expect(Object.keys(out.counters)).toEqual(['download:/b/c/…#2', 'download:/b/c/…', 'download:/b/c/…#3', 'download:/assets/spawn/a.json', 'download:/assets/spawn/a.json#2']);
  expect(Object.values(out.counters).map(row => row.loaded)).toEqual([1, 2, 3, 4, 5]);
  expect(out.resources.map(row => row.url)).toEqual(['/b/c/…', '/b/c/…#2', '/b/c/…']); // one file keeps one name
  // two producer names one export name (a GLTF wait label folds case): the second counter is kept, not overwritten
  const own = `${location.origin}/b/a.js`, waits = safeBootDiagnostics({ ...timing, resources: [], counters: {
    [`wait:GLTF decode ${own}`]: { loaded: 1, total: null, unit: 'units', at: 1, events: 1 }, [`wait:gltf decode ${own}`]: { loaded: 2, total: null, unit: 'units', at: 2, events: 1 } } }) as { counters: Record<string, { loaded: number }> };
  expect(Object.entries(waits.counters).map(([key, row]) => [key, row.loaded])).toEqual([['wait:GLTF decode /b/a.js', 1], ['wait:GLTF decode /b/a.js#2', 2]]);
});

it('QA row 27: a paste names image decodes by their file and the spawn view fence, and still hides other origins', () => {
  const paint = `${location.origin}/assets/nine-dragon/paint/leaf-atlas.phone.webp?v=0123abcd`;
  const timing = { version: 1, build: 'd91507e-mw810im4', attempt: '1', attemptCount: 1, timeOrigin: 1,
    entries: [`wait:Image decode ${paint}`, 'wait:Image decode https://private.invalid/PRIVATE.webp', 'wait:Spawn view'].map((operation, index) =>
      ({ id: index + 1, build: null, attempt: '1', realm: 'page', operation, start: 1, end: 2, result: 'complete', detail: {} })),
    resources: [], counters: {}, active: [],
  } as unknown as BootTiming;
  const out = safeBootDiagnostics(timing) as { entries: { operation: string }[] };
  expect(out.entries.map(row => row.operation)).toEqual(['wait:Image decode /assets/nine-dragon/paint/leaf-atlas.phone.webp?v=0123abcd',
    'wait:Image decode resource-1', 'wait:Spawn view']);
  expect(JSON.stringify(out)).not.toContain('PRIVATE');
});
