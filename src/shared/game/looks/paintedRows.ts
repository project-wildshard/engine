import type { PaintedNumbers } from '@wildshard/format/paintedLook';
import type { LookStyle } from '@wildshard/format/lookStyle';
import type { DayCycleSpec } from '@wildshard/engine/world/dayCycle';
import { worldDaySpec, type WorldDayRow } from './worldDay';

/**
 * HOST-AUDIT HA6 and HA7 (G2, G5; format 0.110): a painted look's clock and light may leave its `look/painted` section.
 * The clock is then the shard's first `world/days` row (the format's `ha6-day-sky` repair writes the look's clock there,
 * the same clock), and the light the `look/look` style's `painted` lighting preset (`ha7-look-style` writes its params
 * there). A look that still names its own reads as before; the section's other numbers (fog, sun, hold, sky, scope)
 * stay its own.
 */

/** The GLSL names a style preset's painted light is drawn with: the old section named its own, the preset names none. */
export const STYLE_PAINTER: Readonly<{ prefix: string; optOut: string }> = Object.freeze({ prefix: 'painter', optOut: 'WS_NO_PAINTER' });

type PaintedClock = PaintedNumbers['clock'];
type PaintedLight = PaintedNumbers['light'];
/** A painted look's numbers read loosely: the pinned format may still say every look names its clock and light. */
export type LoosePainted = Omit<PaintedNumbers, 'clock' | 'light'> & { readonly clock?: PaintedClock; readonly light?: PaintedLight };
type Lighting = NonNullable<LookStyle['lighting']>;

/** The painted clock a `world/days` row stands for: the row's clock, its time picks and named presets, its sun path. */
export function paintedClockOf(row: WorldDayRow): PaintedClock {
  // the day spec is the painted clock's superset (it adds the row's times, mode, rate and night, which the clock reads the same)
  return worldDaySpec(row) as unknown as PaintedClock;
}

/** The painted light a style's `painted` preset stands for: its params over the preset's GLSL names. */
export function paintedLightOf(lighting: Lighting | undefined): PaintedLight | undefined {
  if (lighting === undefined || !('preset' in lighting) || lighting.preset !== 'painted') return undefined;
  // the preset's params are the painted light's (the format holds them to the painted param names and shapes)
  return { ...STYLE_PAINTER, ...lighting.params } as unknown as PaintedLight;
}

/** The look's numbers with its clock and light: its own, else the day row's and the style preset's. Neither refuses by
 *  name. */
export function paintedNumbers(look: LoosePainted, day: WorldDayRow | undefined, lighting: Lighting | undefined): PaintedNumbers {
  const clock = look.clock ?? (day === undefined ? undefined : paintedClockOf(day));
  if (clock === undefined) throw new Error('look/painted names no look.clock, and the shard has no world/days row');
  const light = look.light ?? paintedLightOf(lighting);
  if (light === undefined) throw new Error('look/painted names no look.light, and look/look has no painted lighting preset');
  return { ...look, clock, light };
}

/** HOST-AUDIT HA6 (lane w2-nalati; format plan/w2-format-nalati): a forest-weather painted sky's clock, its own, else the
 *  shard's first `world/days` row's (the page and the world then keep one day). Read loosely: the pinned format may
 *  still say every painted sky names its clock. */
export function paintedSkyClock(rows: { readonly clock?: DayCycleSpec }, day: WorldDayRow | undefined): DayCycleSpec {
  if (rows.clock !== undefined) return rows.clock;
  if (day === undefined) throw new Error('the painted sky names no clock, and the shard has no world/days row');
  return worldDaySpec(day);
}
