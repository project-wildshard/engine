import type { Brain } from '@wildshard/format/encounterBrain';
import type { ArenaScriptData } from '@wildshard/format/arenaScriptRows';
import { arenaTieWord } from '../../src/shared/game/boss/arenaAnswers';

/**
 * HOST-AUDIT HA18 (lane titan-2): the Storm Titan's sequence (`OpenArenaFight`) as an in-step encounter brain, step 3
 * of the port. Its numbers stay Nalati's: the reference program's sub-calls are titan's existing projections (life,
 * clocks, the support couple, each rider's member, the whirl gate), each a `ProjectedState` whose state and accumulator
 * live in brain memory, restored before a sub-call and written back after it, so a continuation is the memory alone.
 * The engine keeps what is not law (the cloud body's pose matrices, the fire field's cells, the whirls' wander laws).
 *
 * This first cut is the brain row: its memory, laid out from the real rows, which fixes the frame Nalati's module must
 * declare (and checks the coordinator's 192 against the built product). The reference program (`titanLawReference`,
 * the old fight over brain memory) went with the old fight (HA18 step 4); the law is Nalati's module.
 */

/** A projected state's memory: each state key as `<group>.<key>`, then its decision accumulator `acc.<group>` (its own
 *  namespace: the clocks' state has an `elapsed` of its own). */
function projected(group: string, initial: Readonly<Record<string, number>>): { field: string; initial: number }[] {
  return [...Object.keys(initial).sort().map(key => ({ field: `${group}.${key}`, initial: initial[key] ?? 0 })), { field: `acc.${group}`, initial: 0 }];
}

/** The slots an update carries across its rounds. */
export const STEP_SLOTS = ['step.think', 'step.dt', 'step.hp', 'step.riders', 'step.mask', 'step.chains'] as const;
/** The arena's tells, the brain's views. */
export const TITAN_TELLS = ['spear', 'fork', 'chain', 'lane'] as const;
/** The strike rows the law lands contacts by. */
export const TITAN_STRIKES = ['spear', 'wind', 'chain', 'fire', 'whirl', 'wall'] as const;
/** What a think step's boundary answer leaves for the update's last rounds (titan-5): its prompt's reach, its hold, and a
 *  word of its label (bits 0-1) and its disarm, wall, clear and held x and z bits. */
/** The pose cells the view slot writes (format/arenaView `cells`), kept apart from the pose until the update takes them. */
export const VIEW_CELLS = ['bend', 'raise', 'castL'] as const;
export const BOUND_SLOTS = ['bound.radius', 'bound.x', 'bound.z', 'bound.word'] as const;
/** The tie prompt's labels by the boundary's `label` (0 on horseback, 1 on foot, 2 the wind quiet). */
export const titanPromptLabels = (data: ArenaScriptData): string[] => [data.lines.tie, data.lines.tieOnFoot, data.lines.tieQuiet];
/** The view a page hears a tie press's line by (the fight's `arenaTieWord`). */
export const titanTieView = (data: ArenaScriptData): string => arenaTieWord(data.definition.id);
/** A rider's break as the law feeds it, with `count` riders left (none: the last rider's line). */
export function riderBreakLine(data: ArenaScriptData, count: number): string {
  return count > 0 ? data.lines.riderBreaks + data.view.remaining.replace('{count}', String(count)) : data.lines.lastRider;
}
/** Every line the law speaks, each once. */
function titanLines(data: ArenaScriptData): string[] {
  const all = [...Object.values(data.lines), ...data.phaseLines, ...data.immuneLines, ...data.tieLines, ...data.supportSites.map((_site, i) => riderBreakLine(data, i))];
  return [...new Set(all)].filter(line => line.length > 0);
}

/** The Titan's brain row over his fight's rows (`readArenaScriptData`) and his geometry file (the posed body's specimen);
 *  `program` the module row it names. */
export function titanLawBrain(data: ArenaScriptData, geometry: string, program = 'titan-law'): Brain {
  const { support, whirls } = data;
  const member = { ...support.member, theta: 0 };
  const memory = [
    ...projected('life', data.script.fight.initial),
    ...projected('clocks', data.clocks.frame.initial),
    ...projected('support', support.initial),
    ...data.supportSites.flatMap((_site, i) => projected(`rider.${String(i)}`, member)),
    ...projected('gate', whirls.gate.law.initial),
    // the body's pose (the view slot writes bend, raise and castL back: brainSlot's cells), its looks, the spear
    ...Object.keys(data.pose).map(key => ({ field: `pose.${key}`, initial: data.pose[key as keyof typeof data.pose] })),
    ...['visible', 'alpha', 'flash', 'dome'].map(key => ({ field: `look.${key}`, initial: key === 'alpha' ? 1 : 0 })),
    ...['x', 'y', 'z'].map(key => ({ field: `spear.${key}`, initial: 0 })),
    // the riders the law still holds (a bit a site), the fire's two flags, the boundary's mask (the hazards' decision dt
    // is set and spent in one update, so it needs no slot)
    ...['riders.on', 'fire.on', 'fire.clear', 'boundary.mask'].map(field => ({ field, initial: 0 })),
    // what an update decided that its later rounds (`again`) still need: the life's decision seconds, the clocks' step
    // seconds and the target's health at that step, the riders the step saw, the couple's mask (with its broke and the
    // invulnerability), the chains' strikes and hurts (titan-3)
    ...STEP_SLOTS.map(field => ({ field, initial: 0 })),
    // the boundary answer a think step decided, applied after the update's other rounds as the fight's host did (titan-5)
    ...BOUND_SLOTS.map(field => ({ field, initial: 0 })),
    // the view slot's pose cells (its sim read eases them; the update takes them after the tell, as the fight did)
    ...VIEW_CELLS.map(key => ({ field: `view.${key}`, initial: data.pose[key] })),
  ];
  const actors = support.actors;
  if (actors === undefined) throw new Error('The Titan names no rider rows');
  return {
    program, think: 0.1,
    // the most verbs one call writes: memory and 6 x 13 channels fit the module's 256 (format 0.114 counts it; the
    // boundary's 4 slots took the 14th verb, titan-5)
    verbs: 13, memory,
    // the riders' steering reads their memory by the rows' names (addMark)
    marks: Object.keys(actors.memory).sort(),
    // the arena's tells, each called [index, call (ARENA_TELL_CALLS), its numbers]; every line the law speaks, a rider's
    // break with each count it can leave
    views: [...TITAN_TELLS, titanTieView(data)], lines: titanLines(data), strikes: [...TITAN_STRIKES],
    body: { kind: 'posed', specimen: geometry, pose: Object.keys(data.pose), hp: data.place.heartHp,
      closed: data.view.target.closed, open: data.view.target.open, lock: data.view.target.range },
    track: data.supportSites.length, mount: true, ground: true, weather: { strike: data.weather.strike, clearing: data.weather.clearing },
    field: { rows: 'arena/field', program: data.programs.wind.script.id }, movers: { rows: 'arena/whirls', program: data.programs.wind.script.id, count: whirls.laws.length },
    prompt: { labels: titanPromptLabels(data) },
  };
}
