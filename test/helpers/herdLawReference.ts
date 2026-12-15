import { BRAIN_VERBS, type Brain } from '@wildshard/format/encounterBrain';
import type { BrainProgram } from '../../src/server/engine/ai/encounterBrain';
import { HERD_FLAGS, HERD_MEMORY, HERD_VIEWS } from '../../src/server/game/elites/eliteHerdBrain';
import { readAssemblyInput } from '../../src/server/game/shardfile/nativeAssemblyInput';
import { standingHosts } from '../../src/server/game/shardfile/nativeAssembly';
import type { ShardFolder } from '../../src/shared/game/shardfile/shardFolder';

/**
 * HOST-AUDIT HA18 (lane elites-4): argymaq's law (the roster's projection, NativeEliteProjection, over the admission
 * program's `argymaqTick`) as an in-step encounter brain over the herd leader its group keeps: the reference the AS law
 * (Nalati's `behaviour/argymaqBrain.as`) is held to. Its memory is the projection's ten-hertz clock, lane and run
 * clocks, last state and the lane's captured ends; its views are the roster's effects (signature, lead, adopt).
 */
/** Ten verb slots, as the other elites' (they share one module's verb channels); its busiest call writes three. */
export const HERD_VERBS = 10;
const VIEW = Object.fromEntries(HERD_VIEWS.map((name, i) => [name, i] as const)) as Readonly<Record<typeof HERD_VIEWS[number], number>>;
/** The projection's states (its row's `display`, `charge`, `beaten`), as the old program numbers them. */
const DISPLAY = 1, CHARGE = 2, BEATEN = 3;

/** What a herd elite's host reads beyond the brain: the projection row's states. */
export interface HerdRows { readonly states: Readonly<Record<string, number>> }

/** argymaq's rows a product carries (riding.elites' projection row). */
export async function productHerdRows(product: ShardFolder, id = 'argymaq'): Promise<HerdRows> {
  const elites = (await standingHosts(product)).find(row => row.host === 'riding.elites');
  if (elites === undefined) throw new Error('No elites');
  const { projections } = await readAssemblyInput<{ readonly projections?: Readonly<Record<string, { readonly states: Readonly<Record<string, number>> }>> }>(product, elites.rows);
  const row = projections?.[id];
  if (row === undefined) throw new Error(`No projection ${id}`);
  return { states: row.states };
}

/** The brain row: an elite over a borrowed body, no marks, three views, no strikes, its memory. */
export function herdBrain(program: string): Brain {
  return { program, think: 0.1, verbs: HERD_VERBS, memory: HERD_MEMORY.map(name => ({ field: `g.${name}`, initial: 0 })),
    marks: [], views: [...HERD_VIEWS], lines: [], strikes: [], elite: true, ground: true };
}

/** The reference program: the projection and its tick, line for line, as verbs. */
export function herdReference(): BrainProgram {
  const V = BRAIN_VERBS;
  return { prepare: (signal, o) => {
    const m: Record<string, number> = Object.fromEntries(HERD_MEMORY.map(name => [name, o[`g.${name}`] ?? 0]));
    const f = (name: string): number => o[name] ?? 0;
    const verbs: (readonly number[])[] = [];
    const view = (index: number): void => { verbs.push([V.view, index, 0]); };
    if (signal === 'update') {
      const flag = f('flag'), on = (bit: number): boolean => Math.floor(flag / bit) % 2 === 1;
      // the projection samples at ten hertz: the elapsed time is its tick's dt
      const elapsed = (m['el'] ?? 0) + f('dt');
      if (elapsed + 1e-9 < .1) m['el'] = elapsed;
      else {
        const dt = elapsed, state = f('arg');
        let lane = m['lane'] ?? 0, run = m['run'] ?? 0, capture = false, signature = false, lead = false;
        if (state !== m['last']) {
          if (state === DISPLAY) { lane = 1.2; capture = true; signature = true; }
          if (state === CHARGE) lane = Math.max(lane, 1.4);
        }
        if (lane > 0) lane -= dt;
        if (on(HERD_FLAGS.phase2) && on(HERD_FLAGS.engaged) && state !== BEATEN) {
          run -= dt; if (run <= 0) { run = 8; lead = true; }
        }
        const adopt = on(HERD_FLAGS.bonded) && !on(HERD_FLAGS.same);
        m['el'] = 0; m['last'] = state; m['lane'] = lane; m['run'] = run;
        if (capture) { m['fx'] = f('bodyX'); m['fy'] = f('bodyY'); m['fz'] = f('bodyZ'); m['tx'] = f('playerX'); m['ty'] = f('playerY'); m['tz'] = f('playerZ'); }
        if (signature) view(VIEW.signature);
        if (lead) view(VIEW.lead);
        if (adopt) view(VIEW.adopt);
      }
    }
    const values: Record<string, number> = {};
    for (const name of HERD_MEMORY) values[`g.${name}`] = m[name] ?? 0;
    verbs.forEach(([id = 0, ...args], i) => { values[`verb.${String(i)}`] = id; args.forEach((value, k) => { values[`verb.${String(i)}.${String(k + 1)}`] = value; }); });
    return { values, accept: () => undefined };
  } };
}
