import type { Vector3 } from 'three';
import type { ShardRows } from '@wildshard/format/rows';
import { arcMoonAt, arcSunAt, DayCycle, type DayArc, type DayCycleSpec } from '@wildshard/engine/world/dayCycle';
import type { DayCurves } from './dayClock';

/**
 * HOST-AUDIT HA6 (G2): the one day clock. A shard's `world/days` row becomes the engine's clock spec: its units, start
 * and schedule, its `mode` (running, fixed, scripted), `rate`, named `times`, the phases it calls `night`, and its sun
 * and moon `path` when it draws one (else the row's `sun` arc).
 *
 * An hour clock's picks keep their old bound, 0 to 24, and 24 is the next day's 0 (the format's journal: "wrap an hour
 * pick of 24 to 0 before the director reads it"), so every pick here stands in [0, 24).
 *
 * A look section the format's `ha6-day-sky` repair read the row from still holds what the row has no field for (a
 * keyed or toon sky's night, dusk, dawn and lamps curves); until that shard rebuilds on the generic sky, those curves
 * ride on this clock (`curves`), so the clock is the row's and the light is the look's, as before.
 */
export type WorldDayRow = ShardRows['days'][number];

/** n into [0, period), as the clock's law wraps it. */
const wrapClock = (n: number, period: number): number => ((n % period) + period) % period;
/** The quarter of a day an hour clock's phase stands ahead of sunrise (06:00 is phase 0.25). */
const SUNRISE = 0.25;

/** A table of picks, each wrapped into the clock's units. */
function wrapped<T extends Readonly<Record<string, number>>>(table: T, period: number): T {
  return Object.fromEntries(Object.entries(table).map(([name, at]) => [name, wrapClock(at, period)])) as T;
}

/** The sun and moon a path draws, read at a clock's phase: a phase clock's day starts at phase 0, an hour clock's at
 *  06:00 with half the day lit. */
function pathSun(arc: DayArc, units: WorldDayRow['units'], dayFraction: number): DayCycleSpec['sun'] {
  if (units === 'phase') {
    return { path: (p: number, out: Vector3) => arcSunAt(arc, dayFraction, p, out), moon: (p: number, out: Vector3) => arcMoonAt(arc, dayFraction, p, out) };
  }
  return { path: (p: number, out: Vector3) => arcSunAt(arc, 0.5, wrapClock(p - SUNRISE, 1), out),
    moon: (p: number, out: Vector3) => arcMoonAt(arc, 0.5, wrapClock(p - SUNRISE, 1), out) };
}

/** One `world/days` row's clock spec; `curves` are a not-yet-rebuilt look's light curves (see above). */
export function worldDaySpec(row: WorldDayRow, curves?: DayCurves): DayCycleSpec {
  const period = row.units === 'phase' ? 1 : 24, dayFraction = row.dayFraction ?? 20 / 24;
  return {
    units: row.units, start: wrapClock(row.start, period), schedule: row.schedule,
    sun: row.path === undefined ? row.sun : pathSun(row.path, row.units, dayFraction),
    fixed: wrapped(row.fixed, period), presets: wrapped(row.presets, period),
    ...(row.dayFraction === undefined ? {} : { dayFraction: row.dayFraction }),
    ...(row.pauseOnPin === undefined ? {} : { pauseOnPin: row.pauseOnPin }),
    ...(row.times === undefined ? {} : { times: wrapped(row.times, period) }),
    ...(row.mode === undefined ? {} : { mode: row.mode }),
    ...(row.rate === undefined ? {} : { rate: row.rate }),
    ...(row.night === undefined ? {} : { night: row.night }),
    ...(curves === undefined ? {} : { curves }),
  };
}

/** Whether a clock's phase counts as night: the row's own `night` phases, else the reader's own default. */
export function worldNight(clock: { readonly dayPhase: string; readonly nightPhases?: readonly string[] | undefined } | undefined, fallback: readonly string[]): boolean {
  if (clock === undefined) return false;
  return (clock.nightPhases ?? fallback).includes(clock.dayPhase);
}

/** HOST-AUDIT HA10 (G4): a shard's day length in seconds (its first `world/days` row's schedule over its rate), the day a
 *  driven water level counts `per: 'days'` on both sides; undefined with no row. */
export function worldDaySeconds(rows: Partial<Pick<ShardRows, 'days'>> | undefined): number | undefined {
  const row = rows?.days?.[0];
  return row === undefined ? undefined : new DayCycle(worldDaySpec(row)).cycle;
}
