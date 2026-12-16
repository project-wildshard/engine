// HOST-AUDIT HA17 (lane ha17-5): a native world's environment as a brain. The `riding.environment` host held four
// numbers (the wind the world starts in, and `flatten`) and one law: the grass height the senses see is the standing
// grass less its trampled share. With the plan's `field.environment` (format 0.118) the zone's own module answers both:
// `grassWind` once, when the environment stands, and `grassHeight` on every read. It has no memory, so a save holds
// nothing of it, and the world's other owners (the weather's wind, the trail, the senses) stay where they were.

/** The brain's entries and their names: the signals, the height call's fields, the channels it answers. */
export const ENVIRONMENT_BRAIN = {
  wind: 'grassWind', height: 'grassHeight',
  fields: { base: 'grassBase', amount: 'grassAmount' },
  channels: { x: 'grassWindX', z: 'grassWindZ', strength: 'grassWindStrength', height: 'grassHeight' },
} as const;

/** The wind the world starts in (the weather writes it later) and the height the senses see over the field. */
export interface EnvironmentLaw {
  readonly wind: { readonly x: number; readonly z: number; readonly strength: number };
  readonly height: (base: number, amount: number) => number;
}
/** The old host's row: its wind and how much a full trample flattens the grass. */
export interface EnvironmentRows { readonly wind: { readonly x: number; readonly z: number; readonly strength: number }; readonly flatten: number }
/** What a brain is called through: a return projection (the zone's module), or a test's lent reference. */
export interface EnvironmentProgram {
  readonly project: (signal: string, observations: Readonly<Record<string, number>>) => Readonly<Record<string, number>>;
  readonly need?: (values: Readonly<Record<string, number>>, channel: string) => number;
}

/** The old host's law, from its row. */
export function rowEnvironmentLaw(rows: EnvironmentRows): EnvironmentLaw {
  const { flatten } = rows;
  return { wind: rows.wind, height: (base, amount) => base * (1 - flatten * amount) };
}

const answered = (values: Readonly<Record<string, number>>, channel: string): number => {
  const value = values[channel];
  if (value === undefined || !Number.isFinite(value)) throw new Error(`The environment brain left ${channel} unanswered`);
  return value;
};
/** The law a brain answers: its wind asked once, here; its height asked on every read, through one reused frame. */
export function brainEnvironmentLaw(program: EnvironmentProgram): EnvironmentLaw {
  const need = program.need === undefined ? answered : program.need.bind(program), { channels, fields } = ENVIRONMENT_BRAIN;
  const told = program.project(ENVIRONMENT_BRAIN.wind, {});
  const wind = { x: need(told, channels.x), z: need(told, channels.z), strength: need(told, channels.strength) };
  const frame: Record<string, number> = { [fields.base]: 0, [fields.amount]: 0 };
  return { wind, height: (base, amount) => {
    frame[fields.base] = base; frame[fields.amount] = amount;
    return need(program.project(ENVIRONMENT_BRAIN.height, frame), channels.height);
  } };
}

let lent: (() => EnvironmentProgram) | undefined;
/** A test lends the environment a brain: every environment that stands while it is lent asks it, in place of its row.
 *  Returns the call that takes it back. */
export function lendEnvironmentBrain(program: () => EnvironmentProgram): () => void {
  if (lent !== undefined) throw new Error('An environment brain is already lent');
  lent = program;
  return () => { lent = undefined; };
}
/** The law an environment stands with: a lent brain's, else its own (the host row's, or the plan's brain). */
export function standingEnvironmentLaw(own: EnvironmentLaw | (() => EnvironmentLaw)): EnvironmentLaw {
  if (lent !== undefined) return brainEnvironmentLaw(lent());
  return typeof own === 'function' ? own() : own;
}
