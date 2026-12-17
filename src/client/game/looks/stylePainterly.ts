import type { PainterlyRow } from '../../../shared/game/shardfile/engineFeatureRow';
import type { LookStyle } from '@wildshard/format/lookStyle';

/*
 * HOST-AUDIT HA7 (G5; format 0.110): a painterly shard may name no `look.painterly` page row; its light is then the
 * `look/look` style's `painterly` lighting preset (the `ha7-look-style` repair writes the row's shade tint and rim colour
 * there as `shade` and `rim`). The preset installs as the row did. A plan that still names the row reads as before.
 */
type Lighting = NonNullable<LookStyle['lighting']>;
type Rgb = PainterlyRow['shadeTint'];

/** What the preset leaves to the engine. A colour it leaves out lights nothing (as the toon preset's). The wind is
 *  the world's: the page's painterly update writes the world wind into the shared uniform before every draw, so the
 *  old row's wind was never drawn and the preset names none. */
const NONE: Readonly<Rgb> = Object.freeze<Rgb>([0, 0, 0]);
const STILL = Object.freeze({ x: 1, z: 0, strength: 1 });
/** The params the engine reads today; the format also admits `warm`, `floor` and `wet`, which no shard writes yet. */
const READ = new Set(['shade', 'rim']);

const rgbOf = (value: unknown): Rgb => {
  if (value === undefined) return [NONE[0], NONE[1], NONE[2]];
  if (typeof value === 'number') return [value, value, value];
  if (Array.isArray(value) && value.length === 3 && value.every(part => typeof part === 'number')) return [value[0] as number, value[1] as number, value[2] as number];
  throw new Error('The painterly preset takes an RGB colour');
};

/** The `look.painterly` row a style's `painterly` preset stands for; none for any other lighting. */
export function stylePainterlyRow(lighting: Lighting | undefined): PainterlyRow | undefined {
  if (lighting === undefined || !('preset' in lighting) || lighting.preset !== 'painterly') return undefined;
  const params: Readonly<Record<string, unknown>> = lighting.params ?? {};
  for (const name of Object.keys(params)) if (!READ.has(name)) throw new Error(`The engine does not read the painterly preset param ${name} yet`);
  return { kind: 'look.painterly', shadeTint: rgbOf(params['shade']), rimColor: rgbOf(params['rim']), wind: { ...STILL } };
}

/** A plan with the style's painterly light. HA7's delete: the `look.painterly` page row is refused by name (the format
 *  mends an old copy into the style), so the preset is the light's one home. */
export function withStylePainterly<Row extends { readonly kind: string }>(features: readonly Row[], lighting: Lighting | undefined): readonly (Row | PainterlyRow)[] {
  if (features.some(row => row.kind === 'look.painterly')) throw new Error('The look.painterly page row is deleted (HA7): name look/look style.lighting preset painterly');
  const row = stylePainterlyRow(lighting);
  return row === undefined ? features : [...features, row];
}
