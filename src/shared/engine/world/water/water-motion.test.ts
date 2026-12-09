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
  it('reads depth over ground with the format\'s waterDepth', () => {
    const pool = declaredWaterBody({ id: 'pond', kind: 'pool', level: 2, shape: { kind: 'circle', x: 0, z: 0, radius: 10 } });
    expect(bodyDepth(pool, 0, 0, 0.5, 0)).toBe(1.5);
    expect(bodyDepth(pool, 50, 0, 0.5, 0)).toBe(0);
    expect(bodyDepth(pool, 0, 0, 3, 0)).toBe(0);
  });
});
