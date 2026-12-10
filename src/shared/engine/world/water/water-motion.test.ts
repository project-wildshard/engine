import { describe, expect, it } from 'vitest';
import { LAGOON_SWELL, shoreDamp, swellDisplace, swellHeight, swellTerms, type WaterSwell } from '@wildshard/format/waterMotion';
import { GERSTNER_TERMS, seaDamp, swellTermsOf, waveDisplace, waveHeight } from '../waves';
import { bodyDepth, declaredWaterBody } from './declared';

const POINTS = [[0, 0], [3.5, -12], [-40, 7.25], [120, 88], [-0.01, 249]] as const;
const ROUGH: WaterSwell = { waves: [{ direction: [0.6, 0.8], amplitude: 0.4, wavelength: 9, speed: 2, steepness: 0.5 }, { direction: [-1, 0], amplitude: 0.1, wavelength: 3, speed: 1, steepness: 0.2 }] };

describe('one swell (HOST-AUDIT HA10): the engine reads the format\'s swell function', () => {
  it('holds the lagoon terms to the format\'s swellTerms, bit for bit', () => {
    expect(GERSTNER_TERMS).toEqual(swellTerms(LAGOON_SWELL));
    expect(swellTermsOf(LAGOON_SWELL)).toBe(GERSTNER_TERMS);
    expect(swellTermsOf(ROUGH)).toBe(swellTermsOf(ROUGH));
  });
  it('displaces and lifts the surface exactly as swellDisplace and swellHeight do', () => {
    const out = { x: 0, y: 0, z: 0 };
    for (const terms of [GERSTNER_TERMS, swellTermsOf(ROUGH)]) for (const [x, z] of POINTS) for (const t of [0, 1.25, 600.5]) for (const damp of [1, 0.35]) {
      waveDisplace(x, z, t, damp, out, terms);
      expect(out).toEqual(swellDisplace(terms, { x, z }, { t, damp }));
      expect(waveHeight(x, z, t, damp, terms)).toBe(swellHeight(terms, { x, z }, { t, damp }));
    }
  });
  it('damps over the shore as the format\'s shoreDamp', () => {
    for (const depth of [-1, 0, 0.4, 1.5, 9]) expect(seaDamp(depth)).toBe(shoreDamp(LAGOON_SWELL, depth));
  });
});

describe('a declared body\'s swell and driven level (HA10)', () => {
  it('rides a sea\'s waves: true and its migrated swell the same', () => {
    const flag = declaredWaterBody({ id: 'sea', kind: 'sea', level: 0, waves: true });
    const migrated = declaredWaterBody({ id: 'sea', kind: 'sea', level: 0, waves: true, swell: structuredClone(LAGOON_SWELL) });
    const still = declaredWaterBody({ id: 'sea', kind: 'sea', level: 0, waves: false });
    for (const [x, z] of POINTS) for (const t of [0, 3, 41.5]) expect(migrated.swellAt?.(x, z, t)).toBe(flag.swellAt?.(x, z, t));
    expect(still.swellAt).toBeUndefined();
  });
  it('swells a pool that declares a swell', () => {
    const pool = declaredWaterBody({ id: 'pond', kind: 'pool', level: 2, shape: { kind: 'circle', x: 0, z: 0, radius: 10 }, swell: ROUGH });
    expect(pool.swellAt?.(1, 1, 2)).toBe(swellHeight(swellTerms(ROUGH), { x: 1, z: 1 }, { t: 2, damp: 1 }));
  });
  it('raises and lowers a tide on the clock it is handed', () => {
    let seconds = 0;
    const sea = declaredWaterBody({ id: 'sea', kind: 'sea', level: 0, waves: false, driver: { kind: 'tide', low: -1, high: 3, period: 100, per: 'seconds' } }, { seconds: () => seconds });
    expect(sea.restAt(0, 0)).toBe(-1);
    seconds = 50; expect(sea.restAt(0, 0)).toBeCloseTo(3);
    seconds = 25; expect(sea.restAt(0, 0)).toBeCloseTo(1);
    expect(sea.driver?.highest).toBe(3);
    expect(sea.driver?.move('high')).toBe(false);
  });
  it('moves a states level, easing, and retraces a move turned back', () => {
    let seconds = 0;
    const pool = declaredWaterBody({ id: 'pool', kind: 'pool', level: 5, shape: { kind: 'circle', x: 0, z: 0, radius: 4 },
      driver: { kind: 'states', states: [{ id: 'full', level: 5 }, { id: 'low', level: 1 }, { id: 'dry', level: -2 }], start: 'full', ease: 10, exponent: 2 } }, { seconds: () => seconds });
    expect(pool.restAt(0, 0)).toBe(5);
    expect(pool.driver?.move('low')).toBe(true);
    seconds = 5; const half = pool.restAt(0, 0) ?? 0;
    expect(half).toBeCloseTo(5 - 4 * (1 - 0.5 ** 2));
    expect(pool.driver?.move('full')).toBe(true);
    seconds = 7; expect(pool.restAt(0, 0)).toBeCloseTo(5 - 4 * (1 - 0.7 ** 2));
    seconds = 30; expect(pool.restAt(0, 0)).toBe(5);
    expect(pool.driver?.state()).toBe('full');
    pool.driver?.move('dry'); seconds = 40; expect(pool.restAt(0, 0)).toBe(-2);
    expect(pool.driver?.move('flooded')).toBe(false);
  });
  it('moves a states level by its states\' flag conditions, on the clock\'s flags (HA16)', () => {
    let seconds = 0; const flags = new Set<string>();
    // a `when` is format 0.105's; the engine reads it off the row
    const states = [{ id: 'full', level: 5 }, { id: 'low', level: 1, when: { all: ['open:gate'] } }, { id: 'dry', level: -2, when: { all: ['open:gate', 'open:drain'] } }];
    const driver = { kind: 'states' as const, states, start: 'full', ease: 10, exponent: 2 };
    const pool = declaredWaterBody({ id: 'pool', kind: 'pool', level: 5, shape: { kind: 'circle', x: 0, z: 0, radius: 4 }, driver }, { seconds: () => seconds, flags: flag => flags.has(flag) });
    expect(pool.restAt(0, 0)).toBe(5);
    flags.add('open:gate'); expect(pool.restAt(0, 0)).toBe(5);
    seconds = 5; expect(pool.restAt(0, 0)).toBeCloseTo(5 - 4 * (1 - 0.5 ** 2));
    seconds = 20; expect(pool.restAt(0, 0)).toBe(1); expect(pool.driver?.state()).toBe('low');
    flags.add('open:drain'); seconds = 40; expect(pool.restAt(0, 0)).toBe(1);
    seconds = 50; expect(pool.restAt(0, 0)).toBe(-2);
    flags.clear(); seconds = 70; expect(pool.restAt(0, 0)).toBe(-2); seconds = 80; expect(pool.restAt(0, 0)).toBe(5);
    // with no flags on its clock (a reader that lends none) no `when` holds
    const still = declaredWaterBody({ id: 'pool', kind: 'pool', level: 5, shape: { kind: 'circle', x: 0, z: 0, radius: 4 }, driver }, { seconds: () => seconds });
    seconds = 200; expect(still.restAt(0, 0)).toBe(5);
  });
  it('stands at once in the state its flags pick on the first read that knows them, then eases (HA16)', () => {
    let seconds = 0, known = false; const flags = new Set(['open:gate']);
    const driver = { kind: 'states' as const, states: [{ id: 'full', level: 5 }, { id: 'low', level: 1, when: { all: ['open:gate'] } }], start: 'full', ease: 10 };
    const pool = declaredWaterBody({ id: 'pool', kind: 'pool', level: 5, shape: { kind: 'circle', x: 0, z: 0, radius: 4 }, driver },
      { seconds: () => seconds, flags: flag => known ? flags.has(flag) : undefined });
    expect(pool.restAt(0, 0)).toBe(5);
    seconds = 3; known = true; expect(pool.restAt(0, 0)).toBe(1);
    flags.clear(); seconds = 4; expect(pool.restAt(0, 0)).toBe(1); seconds = 9; expect(pool.restAt(0, 0)).toBeCloseTo(3);
  });
  it('drives a stream\'s live level, ahead of a set one, and names levels by liveLevel (HA16)', () => {
    let seconds = 0; const flags = new Set<string>();
    const row = { id: 'creek', kind: 'stream' as const, width: 4, levels: { pond: -3 },
      points: [{ x: 0, z: 0, level: -4, under: 'pond' }, { x: 10, z: 0, level: -4, under: 'pond' }],
      drivers: { pond: { kind: 'states', states: [{ id: 'full', level: -3 }, { id: 'low', level: -3.68, when: { all: ['open:sluice'] } }], start: 'full', ease: 8, exponent: 2 } } };
    const creek = declaredWaterBody(row, { seconds: () => seconds, flags: flag => flags.has(flag) });
    expect(creek.restAt(5, 0)).toBe(-3); expect(creek.liveLevel?.('pond')).toBe(-3);
    flags.add('open:sluice'); creek.restAt(5, 0); seconds = 8;
    expect(creek.restAt(5, 0)).toBeCloseTo(-3.68); expect(creek.liveLevel?.('pond')).toBeCloseTo(-3.68);
    expect(creek.liveLevel?.('creek')).toBe(-4); expect(creek.liveLevel?.('lake')).toBeUndefined();
    const stray = { ...row, drivers: { lake: row.drivers.pond } };
    expect(() => declaredWaterBody(stray)).toThrow('names no live level');
  });
  it('reads depth over ground with the format\'s waterDepth', () => {
    const pool = declaredWaterBody({ id: 'pond', kind: 'pool', level: 2, shape: { kind: 'circle', x: 0, z: 0, radius: 10 } });
    expect(bodyDepth(pool, 0, 0, 0.5, 0)).toBe(1.5);
    expect(bodyDepth(pool, 50, 0, 0.5, 0)).toBe(0);
    expect(bodyDepth(pool, 0, 0, 3, 0)).toBe(0);
  });
});
