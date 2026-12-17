// HOST-AUDIT HA3: the guard counts zone names in engine source, comments included, and nothing that only looks like one.
import { describe, expect, it } from 'vitest';
import { judge, zonePathOffenders, zoneWordCount, zoneWordOffenders } from '../src/scripts/zone-words-guard.mjs';

describe('zone-words guard', () => {
  it('counts a zone in code, strings and comments, in any casing', () => {
    expect(zoneWordCount("const pineWeather = false; // Nalati's sky")).toBe(2);
    expect(zoneWordCount("load('nine-dragon-stack'); load('far_reach'); const skyReach = 1;")).toBe(3);
    expect(zoneWordCount('/** Driftwood Isle and Mirror Salt */')).toBe(2);
  });
  it('does not count words that only contain a zone name', () => {
    expect(zoneWordCount('spine pineapple nine dragons farther reach')).toBe(0);
  });
  it('reads only engine source, never tests, scripts or generated tables', () => {
    const read = (): string => "'pine-hollow'";
    expect(zoneWordOffenders({ paths: ['src/client/a.ts', 'src/client/a.test.ts', 'src/scripts/b.mjs', 'test/c.ts',
      'src/client/d.generated.ts', 'src/shared/e.md'], read })).toEqual({ 'src/client/a.ts': 1 });
  });
  it('fails a new file or a grown count and asks to prune a shrunk one', () => {
    expect(judge({ 'a.ts': 2, 'b.ts': 1 }, { 'a.ts': 1 })).toEqual({ added: ['a.ts (2, baseline 1)', 'b.ts (1, baseline 0)'], shrunk: [] });
    expect(judge({}, { 'a.ts': 1 })).toEqual({ added: [], shrunk: ['a.ts'] });
  });
  it('names every tracked path outside project/ that names a zone (HA5)', () => {
    expect(zonePathOffenders(['test/pins/saves/far-reach.json', 'project/journal/pine.md', 'test/spine-curve.test.ts',
      'test/fixtures/corpus/mesa/shard.json', 'budgets/nalatiCeiling.json',
      'test/fixtures/corpus/mesa/mounts/shardfiles/brasscap-mesa/discovery.json', 'test/fixtures/brasscap/mounts/shardfiles/x/a.json'])).toEqual(['budgets/nalatiCeiling.json', 'test/fixtures/brasscap/mounts/shardfiles/x/a.json', 'test/pins/saves/far-reach.json']);
  });
});
