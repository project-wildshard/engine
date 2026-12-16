import { ENVIRONMENT_BRAIN, type EnvironmentProgram } from '../../src/server/game/population/environmentBrain';

// HOST-AUDIT HA17 (lane ha17-5): the environment brain's TS reference law, what Nalati's AS twin
// (behaviour/grassEnvironment.as, folded into its admission module) answers. Its numbers are Nalati's `riding.environment`
// row: the wind (-0.8, 0.6) at half strength, and a full trample flattens 85% of the grass.
export const NALATI_ENVIRONMENT = { wind: { x: -0.8, z: 0.6, strength: 0.5 }, flatten: 0.85 } as const;

/** The reference: `grassWind` answers the wind, `grassHeight` the standing grass less its trampled share, as the host's
 *  own expression has it (the same operations in the same order, so the same doubles). `seen` counts the reads. */
export function environmentReference(rows: { readonly wind: { readonly x: number; readonly z: number; readonly strength: number }; readonly flatten: number } = NALATI_ENVIRONMENT,
  seen: { winds: number; heights: number; trampled: number } = { winds: 0, heights: 0, trampled: 0 }): EnvironmentProgram {
  const { fields, channels } = ENVIRONMENT_BRAIN;
  return { project: (signal, observations) => {
    if (signal === ENVIRONMENT_BRAIN.wind) { seen.winds++; return { [channels.x]: rows.wind.x, [channels.z]: rows.wind.z, [channels.strength]: rows.wind.strength }; }
    if (signal !== ENVIRONMENT_BRAIN.height) throw new Error(`No environment entry ${signal}`);
    const base = observations[fields.base] ?? Number.NaN, amount = observations[fields.amount] ?? Number.NaN;
    seen.heights++; if (amount > 0) seen.trampled++;
    return { [channels.height]: base * (1 - rows.flatten * amount) };
  } };
}
