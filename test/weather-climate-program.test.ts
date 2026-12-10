import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseRows } from '@wildshard/format/rows';
import { Rng } from '@wildshard/format/seededRng';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { emptyShardfile } from '../src/shared/host/author';
import { createShardfileSim } from '../src/server/game/shard/simulation';
import { installDeclaredClimate } from '../src/server/game/shardfile/declaredClimate';
import { hostWeatherChannel } from '../src/server/game/weather/wire';
import { weatherInline } from './fixtures/weatherInlineWitness';
import '../src/server/game/weather/climateProgram';

// HOST-AUDIT HA9 (G3): a climate's program (server/game/weather/climateProgram.ts) runs a shard's decision program
// over the climate's chain: its steps read the chain and registers and write channels, registers and the state's time.
const calm = { overcast: 0, rain: 0, wet: 0, wind: 0, fog: 0 };
const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
/** The rows run only once the engine's format pin carries a climate's program (shard-format 0.110). */
const carried = (() => { try { rows(7); return true; } catch { return false; } })();

function rows(seed?: number, named?: string) {
  return parseRows({ days: [], compendiums: [], loot: [], strikes: [], looks: [], species: [], weather: [{ id: 'sky', initial: calm, soak: 0.1, dry: 0.1,
    ...(seed === undefined ? {} : { seed }), modes: [{ id: 'live', hold: null, at: 0, dry: false }],
    states: [{ id: 'clear', next: 'storm', length: [30, 40], first: [2, 3], numbers: calm }, { id: 'storm', next: 'clear', length: [30, 30], numbers: calm }],
    climate: { channels: [{ id: 'gust', rest: 0, range: [0, 30], ease: 5 }],
      program: { file: 'behaviour/sky-program.json', hz: 10, registers: { windSpeed: 6, windGustiness: 0.8, asked: -1 },
        inputs: { held: 0, calmSpeed: 1, calmDir: 0, calmGust: 0.5 },
        steps: [{ on: 'beat', ...(named === undefined ? {} : { program: named }), signal: 'wind', random: false,
          observe: [['titanHeld', 'input.held'], ['storm', 'state.storm'], ['gust', 'channel.wind'], ['building', 0], ['after', 0], ['phaseT', 'phaseT'],
            ['phaseLen', 'phaseLen'], ['asked', 'register.asked'], ['calmSpeed', 'input.calmSpeed'], ['calmDir', 'input.calmDir'],
            ['calmGust', 'input.calmGust'], ['windSpeed', 'register.windSpeed'], ['windGustiness', 'register.windGustiness']],
          write: [['asked', 'register.asked'], ['speed', 'channel.gust'], ['gustiness', 'channel.wind']],
          emit: [{ event: 'wind', when: 'speed', fields: [['speed', 'output.speed'], ['asked', 'register.asked']] }] }] } } }] });
}

test.skipIf(!carried)('a climate program writes its channels and registers at its beat, on the chain the row seeds', () => {
  const declared = rows(7), base = emptyShardfile({ slug: 'climate-program', name: 'Climate program', author: 'Test', revision: 1, seed: 9 });
  const sim = createShardfileSim({ ...base, rows: declared }, new Map(), { rapier });
  try {
    const heard: unknown[] = [];
    sim.host.events.on('weather:program', emit => { heard.push(emit); }, sim.host.scope);
    installDeclaredClimate(sim.host, declared, { program: { program: weatherInline } });
    expect(hostWeatherChannel(sim.host, 'gust')).toBe(0);
    for (let i = 0; i < 6; i++) sim.host.step();
    // one beat: the decision asked for its wind speed, wrote it to the declared channel (no ease back) and the built-in wind
    expect(hostWeatherChannel(sim.host, 'gust')).toBe(6);
    expect(hostWeatherChannel(sim.host, 'wind')).toBeCloseTo(0.8, 9);
    expect(heard).toEqual([{ row: 'sky', event: 'wind', fields: { speed: 6, asked: 6 } }]);
    for (let i = 0; i < 60; i++) sim.host.step();
    expect(hostWeatherChannel(sim.host, 'gust')).toBe(6);
    expect(heard).toHaveLength(11);
  } finally { sim.dispose(); }
});

test.skipIf(!carried)('a seeded row draws its first length from the world seed mixed with its own', () => {
  const declared = rows(7), base = emptyShardfile({ slug: 'climate-program', name: 'Climate program', author: 'Test', revision: 1, seed: 9 });
  const sim = createShardfileSim({ ...base, rows: declared }, new Map(), { rapier });
  try {
    installDeclaredClimate(sim.host, declared, { program: { program: weatherInline } });
    const expected = new Rng(sim.host.level.seed ^ 7).range(2, 3);
    const changes: string[] = [];
    sim.host.events.on('weather:state', change => { changes.push(change.state); }, sim.host.scope);
    const steps = Math.ceil(expected * 60);
    for (let i = 0; i < steps - 1; i++) sim.host.step();
    expect(changes).toEqual([]);
    sim.host.step(); sim.host.step();
    expect(changes).toEqual(['storm']);
  } finally { sim.dispose(); }
});

test.skipIf(!carried)('a climate program with no file refuses to stand', () => {
  const declared = rows(), base = emptyShardfile({ slug: 'climate-program', name: 'Climate program', author: 'Test', revision: 1, seed: 9 });
  const sim = createShardfileSim({ ...base, rows: declared }, new Map(), { rapier });
  try { expect(() => { installDeclaredClimate(sim.host, declared); }).toThrow('A climate program needs its file'); } finally { sim.dispose(); }
});

test.skipIf(!carried)('a program file holds its program, and its points are [x, z, top]', () => {
  for (const [file, message] of [[weatherInline, 'A climate program file holds its program'], [{ program: weatherInline, points: [[1, 2]] }, 'are [x, z, size] rows']] as const) {
    const declared = rows(), base = emptyShardfile({ slug: 'climate-program', name: 'Climate program', author: 'Test', revision: 1, seed: 9 });
    const sim = createShardfileSim({ ...base, rows: declared }, new Map(), { rapier });
    try { expect(() => { installDeclaredClimate(sim.host, declared, { program: file }); }).toThrow(message); } finally { sim.dispose(); }
  }
});

test.skipIf(!carried)('a step may call one of the file\'s named programs, and refuses a name the file lacks', () => {
  for (const [file, refusal] of [[{ program: {}, programs: { storm: weatherInline } }, undefined], [{ program: weatherInline }, 'has no program storm']] as const) {
    const declared = rows(7, 'storm'), base = emptyShardfile({ slug: 'climate-program', name: 'Climate program', author: 'Test', revision: 1, seed: 9 });
    const sim = createShardfileSim({ ...base, rows: declared }, new Map(), { rapier });
    try {
      if (refusal !== undefined) { expect(() => { installDeclaredClimate(sim.host, declared, { program: file }); }).toThrow(refusal); continue; }
      installDeclaredClimate(sim.host, declared, { program: { program: weatherInline, programs: file.programs } });
      for (let i = 0; i < 6; i++) sim.host.step();
      expect(hostWeatherChannel(sim.host, 'gust')).toBe(6);
    } finally { sim.dispose(); }
  }
});
