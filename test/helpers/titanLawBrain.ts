import type { ArenaScriptData } from '@wildshard/format/arenaScriptRows';
import type { Brain } from '@wildshard/format/encounterBrain';

/**
 * HOST-AUDIT HA18 (lane titan-2): the Storm Titan's sequence (`OpenArenaFight`) as an in-step encounter brain, step 3
 * of the port. Its numbers stay Nalati's: the reference program's sub-calls are titan's existing projections (life,
 * clocks, the support couple, each rider's member, the whirl gate), each a `ProjectedState` whose state and accumulator
 * live in brain memory, restored before a sub-call and written back after it, so a continuation is the memory alone.
 * The engine keeps what is not law (the cloud body's pose matrices, the fire field's cells, the whirls' wander laws).
 *
 * This first cut is the brain row: its memory, laid out from the real rows, which fixes the frame Nalati's module must
 * declare (and checks the coordinator's 192 against the built product). The reference program comes next.
 */

/** A projected state's memory: each state key as `<group>.<key>`, then its decision accumulator `acc.<group>` (its own
 *  namespace: the clocks' state has an `elapsed` of its own). */
function projected(group: string, initial: Readonly<Record<string, number>>): { field: string; initial: number }[] {
  return [...Object.keys(initial).sort().map(key => ({ field: `${group}.${key}`, initial: initial[key] ?? 0 })), { field: `acc.${group}`, initial: 0 }];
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
    // the fire's two flags, the decision's seconds the hazards share, the boundary's mask
    ...['fire.on', 'fire.clear', 'hazardDt', 'boundary.mask'].map(field => ({ field, initial: 0 })),
  ];
  const actors = support.actors;
  if (actors === undefined) throw new Error('The Titan names no rider rows');
  return {
    program, think: 0.1,
    // the most verbs one call writes: memory and 6 x 15 channels fill the module's 256 (format 0.114 counts it)
    verbs: 15, memory,
    // the riders' steering reads their memory by the rows' names (addMark)
    marks: Object.keys(actors.memory).sort(),
    views: [], lines: [...Object.values(data.lines), ...data.phaseLines, ...data.immuneLines], strikes: ['spear', 'wind', 'chain', 'fire', 'whirl'],
    body: { kind: 'posed', specimen: geometry, pose: Object.keys(data.pose), hp: data.place.heartHp,
      closed: data.view.target.closed, open: data.view.target.open, lock: data.view.target.range },
    track: data.supportSites.length, mount: true, weather: { strike: data.weather.strike, clearing: data.weather.clearing },
    field: { rows: 'arena/field', program: data.programs.wind.script.id }, movers: { rows: 'arena/whirls', program: data.programs.wind.script.id, count: whirls.laws.length },
    prompt: { labels: ['tie'] },
  };
}
