/**
 * HOST-AUDIT HA9: what a `world/weather` row adds for a climate's program (shard-format `weather-climate-program.ts`):
 * a `seed` for its chain's stream, a state's `first` length and the climate's `program`. Read loosely: the engine's
 * format pin may predate them, and its rows parse then never carries them.
 */
export type ClimateRef = string | number;
export interface ClimateProgramStep {
  readonly on: 'enter' | 'force' | 'step' | 'beat';
  readonly signal: string;
  readonly when?: ClimateRef;
  readonly random: boolean;
  readonly observe: readonly (readonly [string, ClimateRef])[];
  readonly probe?: { readonly x: ClimateRef; readonly z: ClimateRef; readonly radius: ClimateRef };
  readonly write: readonly (readonly [string, string])[];
  readonly emit: readonly { readonly event: string; readonly when: string; readonly fields: readonly (readonly [string, ClimateRef])[] }[];
}
export interface ClimateProgram {
  readonly file: string;
  readonly hz: number;
  readonly registers: Readonly<Record<string, number>>;
  readonly inputs?: Readonly<Record<string, number>>;
  readonly points?: readonly (readonly [number, number, number])[];
  readonly shelters?: { readonly circles: readonly (readonly [number, number, number])[]; readonly margin: number };
  readonly steps: readonly ClimateProgramStep[];
}
const own = (value: unknown, key: string): unknown => typeof value === 'object' && value !== null && Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined;
/** A plain row's climate program, if it names one. */
export function climateProgramOf(row: unknown): ClimateProgram | undefined { return own(own(row, 'climate'), 'program') as ClimateProgram | undefined; }
/** A plain row's chain seed, if it names one. */
export function weatherSeedOf(row: unknown): number | undefined { const seed = own(row, 'seed'); return typeof seed === 'number' ? seed : undefined; }
/** A state's first length, if it names one. */
export function weatherFirstOf(state: unknown): readonly [number, number] | undefined { return own(state, 'first') as readonly [number, number] | undefined; }
