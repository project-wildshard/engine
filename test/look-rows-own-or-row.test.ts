import { expect, test } from 'vitest';
import type { PaintedNumbers } from '@wildshard/format/paintedLook';
import type { ToonLookRow } from '@wildshard/format/toonLook';
import { paintedNumbers, paintedSkyClock, STYLE_PAINTER, type LoosePainted } from '../src/shared/game/looks/paintedRows';
import { DayCycle, type DayCycleSpec } from '../src/shared/engine/world/dayCycle';
import { toonSkyDay } from '../src/shared/game/looks/daySkyInput';
import type { WorldDayRow } from '../src/shared/game/looks/worldDay';

// HOST-AUDIT HA6, HA7 (format 0.110): a look's clock, day and light may leave its section for the `world/days` row and
// the `look/look` style. A look that names its own reads it; one that names none reads the row and the preset; one with
// neither is refused by name.
const CLOCK = { units: 'hour', start: 19, schedule: [{ phase: 'day', from: 0, to: 24, minutes: 1440 }], sun: { maxElevation: 20, azimuthOffset: -110 },
  fixed: { midday: 12, golden: 17.5, sunset: 18.5, night: 0 }, presets: { dawn: 6, noon: 12, dusk: 17.5, night: 0 } } as const;
const LIGHT = { bounce: [0.1, 0.1, 0.1], bounceLift: 0.2, rim: [0.3, 0.2, 0.1], floor: [0, 0, 0], prefix: 'own', optOut: 'OWN_OFF' } as const;
const LOOK = { fog: { color: 0, near: 1, far: 2 }, sun: { dir: { x: 0, y: 1, z: 0 }, colour: 1, intensity: 1 }, lightScope: 'page', sky: { kind: 'haze' } } as unknown as LoosePainted;
const ROW = { id: 'day', ...CLOCK, mode: 'fixed' } as unknown as WorldDayRow;
const PRESET = { preset: 'painted' as const, params: { bounce: [0.1, 0.1, 0.1], bounceLift: 0.2, rim: [0.3, 0.2, 0.1], floor: [0, 0, 0] } as Record<string, [number, number, number] | number> };

test('HA6/HA7: a painted look names its own clock and light, else the row\'s and the preset\'s', () => {
  const own = paintedNumbers({ ...LOOK, clock: CLOCK, light: LIGHT } as unknown as LoosePainted, ROW, PRESET);
  expect(own.clock).toEqual(CLOCK); expect(own.light).toEqual(LIGHT);
  const rows = paintedNumbers(LOOK, ROW, PRESET);
  expect(rows.light).toEqual({ ...LIGHT, ...STYLE_PAINTER });
  const clock = rows.clock as PaintedNumbers['clock'] & { mode?: string };
  expect([clock.units, clock.start, clock.sun, clock.mode]).toEqual(['hour', 19, CLOCK.sun, 'fixed']);
  expect(() => paintedNumbers(LOOK, undefined, PRESET)).toThrow('look/painted names no look.clock');
  expect(() => paintedNumbers(LOOK, ROW, { preset: 'toon' })).toThrow('look/painted names no look.light');
});

test('HA6: a toon sky names its own day, else the row\'s; neither is refused', () => {
  const sky = { day: { start: 0.5 }, cycleSeconds: 600 } as unknown as ToonLookRow['sky'];
  expect(toonSkyDay(sky, undefined)).toEqual(sky);
  const bare = {} as unknown as ToonLookRow['sky'];
  expect(() => toonSkyDay(bare, undefined)).toThrow('look/toon names no sky.day or sky.cycleSeconds');
  // a row without a toon sky cannot stand for one
  expect(() => toonSkyDay(bare, ROW)).toThrow('world/days sky: not a toon dome');
});

test('HA6: a painted sky runs its own clock, else the days row\'s, the same day; neither is refused', () => {
  const own = { ...CLOCK, pauseOnPin: true } as unknown as DayCycleSpec;
  expect(paintedSkyClock({ clock: own }, ROW)).toBe(own);
  const row = { id: 'day', ...CLOCK, pauseOnPin: true } as unknown as WorldDayRow;
  const [a, b] = [new DayCycle(own), new DayCycle(paintedSkyClock({}, row))];
  for (let i = 0; i < 600; i++) {
    expect([b.hour, b.dayPhase, b.sunElevation, b.paused]).toEqual([a.hour, a.dayPhase, a.sunElevation, a.paused]);
    a.update(7); b.update(7);
  }
  a.pin('dusk'); b.pin('dusk'); expect([b.hour, b.paused]).toEqual([a.hour, true]);
  expect(() => paintedSkyClock({}, undefined)).toThrow('the painted sky names no clock');
});
