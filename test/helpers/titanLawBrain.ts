import type { ArenaScriptData } from '@wildshard/format/arenaScriptRows';
import type { Brain } from '@wildshard/format/encounterBrain';
import type { ProjectedSnapshot } from '../../src/shared/game/population/returnProgram';
import type { OpenArenaFightSnapshot } from '../../src/shared/game/boss/openArenaFight';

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

/** The slots an update carries across its rounds. */
export const STEP_SLOTS = ['step.think', 'step.dt', 'step.hp', 'step.riders', 'step.mask', 'step.chains'] as const;
/** The arena's tells, the brain's views. */
export const TITAN_TELLS = ['spear', 'fork', 'chain', 'lane'] as const;
/** The strike rows the law lands contacts by. */
export const TITAN_STRIKES = ['spear', 'wind', 'chain', 'fire', 'whirl'] as const;
/** A rider's break as the law feeds it, with `count` riders left (none: the last rider's line). */
export function riderBreakLine(data: ArenaScriptData, count: number): string {
  return count > 0 ? data.lines.riderBreaks + data.view.remaining.replace('{count}', String(count)) : data.lines.lastRider;
}
/** Every line the law speaks, each once. */
function titanLines(data: ArenaScriptData): string[] {
  const all = [...Object.values(data.lines), ...data.phaseLines, ...data.immuneLines, ...data.supportSites.map((_site, i) => riderBreakLine(data, i))];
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
  ];
  const actors = support.actors;
  if (actors === undefined) throw new Error('The Titan names no rider rows');
  return {
    program, think: 0.1,
    // the most verbs one call writes: memory and 6 x 14 channels fill the module's 256 (format 0.114 counts it)
    verbs: 14, memory,
    // the riders' steering reads their memory by the rows' names (addMark)
    marks: Object.keys(actors.memory).sort(),
    // the arena's tells, each called [index, call (ARENA_TELL_CALLS), its numbers]; every line the law speaks, a rider's
    // break with each count it can leave
    views: [...TITAN_TELLS], lines: titanLines(data), strikes: [...TITAN_STRIKES],
    body: { kind: 'posed', specimen: geometry, pose: Object.keys(data.pose), hp: data.place.heartHp,
      closed: data.view.target.closed, open: data.view.target.open, lock: data.view.target.range },
    track: data.supportSites.length, mount: true, weather: { strike: data.weather.strike, clearing: data.weather.clearing },
    field: { rows: 'arena/field', program: data.programs.wind.script.id }, movers: { rows: 'arena/whirls', program: data.programs.wind.script.id, count: whirls.laws.length },
    prompt: { labels: ['tie'] },
  };
}

/** The law's part of the old fight's continuation: what the brain's memory holds (the field's cells, the whirls' wander
 *  laws and draws, the burnt queue, the boundary's pending effect, the heart target and the view cells stay the host's). */
export interface TitanLawState {
  readonly life: ProjectedSnapshot; readonly clocks: ProjectedSnapshot; readonly support: ProjectedSnapshot; readonly gate: ProjectedSnapshot;
  readonly riders: readonly { readonly site: number; readonly law: ProjectedSnapshot }[];
  readonly pose: Readonly<Record<string, number>>; readonly spear: readonly [number, number, number];
  readonly body: { readonly visible: boolean; readonly alpha: number; readonly flash: number; readonly dome: boolean };
  readonly fireOn: boolean; readonly fireClear: boolean; readonly mask: number;
}
/** The law's part of an old continuation. */
export function titanLawState(saved: OpenArenaFightSnapshot): TitanLawState {
  return { life: saved.life, clocks: saved.clocks, support: saved.support, gate: saved.whirls.gate, riders: saved.riders, pose: saved.pose, spear: saved.spear,
    body: saved.body, fireOn: saved.fireOn, fireClear: saved.fireClear, mask: saved.boundary.mask };
}

/** Memory columns by name for a brain row: read with a default-free get, written whole. */
function columns(brain: Brain): { readonly get: (field: string) => number; readonly set: (field: string, value: number) => void; readonly values: number[] } {
  const at = new Map(brain.memory.map((slot, i) => [slot.field, i] as const)), values = brain.memory.map(slot => slot.initial);
  const index = (field: string): number => { const i = at.get(field); if (i === undefined) throw new Error(`Titan memory has no ${field}`); return i; };
  return { values, get: field => values[index(field)] ?? Number.NaN, set: (field, value) => { values[index(field)] = value; } };
}
/** The groups' state keys, as the memory lays them out (its `<group>.<key>` slots). */
function keysOf(brain: Brain, group: string): string[] {
  const prefix = `${group}.`;
  return brain.memory.filter(slot => slot.field.startsWith(prefix) && !slot.field.slice(prefix.length).includes('.')).map(slot => slot.field.slice(prefix.length));
}
const flag = (on: boolean): number => on ? 1 : 0;

/** The law's state as the brain's memory columns (a restore's `memory`), every slot written. */
export function packTitan(brain: Brain, law: TitanLawState): number[] {
  const memory = columns(brain);
  const put = (group: string, snap: ProjectedSnapshot): void => {
    const keys = keysOf(brain, group);
    if (Object.keys(snap.state).length !== keys.length) throw new Error(`Titan memory lays out ${group} differently`);
    for (const key of keys) { const value = snap.state[key]; if (value === undefined) throw new Error(`Titan ${group} has no ${key}`); memory.set(`${group}.${key}`, value); }
    memory.set(`acc.${group}`, snap.elapsed);
  };
  put('life', law.life); put('clocks', law.clocks); put('support', law.support); put('gate', law.gate);
  let on = 0;
  for (const rider of law.riders) { put(`rider.${String(rider.site)}`, rider.law); on |= 1 << rider.site; }
  memory.set('riders.on', on);
  for (const key of keysOf(brain, 'pose')) memory.set(`pose.${key}`, law.pose[key] ?? Number.NaN);
  const { body } = law;
  memory.set('look.visible', flag(body.visible)); memory.set('look.alpha', body.alpha); memory.set('look.flash', body.flash); memory.set('look.dome', flag(body.dome));
  ['x', 'y', 'z'].forEach((key, i) => { memory.set(`spear.${key}`, law.spear[i] ?? Number.NaN); });
  memory.set('fire.on', flag(law.fireOn)); memory.set('fire.clear', flag(law.fireClear)); memory.set('boundary.mask', law.mask);
  return memory.values;
}

/** The brain's memory columns as the law's state: `packTitan` undone. */
export function unpackTitan(brain: Brain, values: readonly number[]): TitanLawState {
  const memory = columns(brain);
  values.forEach((value, i) => { const slot = brain.memory[i]; if (slot !== undefined) memory.set(slot.field, value); });
  const take = (group: string): ProjectedSnapshot => ({ state: Object.fromEntries(keysOf(brain, group).map(key => [key, memory.get(`${group}.${key}`)])), elapsed: memory.get(`acc.${group}`) });
  const on = memory.get('riders.on'), sites = brain.track ?? 0, riders: { site: number; law: ProjectedSnapshot }[] = [];
  for (let site = 0; site < sites; site++) if ((on & (1 << site)) !== 0) riders.push({ site, law: take(`rider.${String(site)}`) });
  return { life: take('life'), clocks: take('clocks'), support: take('support'), gate: take('gate'), riders,
    pose: Object.fromEntries(keysOf(brain, 'pose').map(key => [key, memory.get(`pose.${key}`)])),
    spear: [memory.get('spear.x'), memory.get('spear.y'), memory.get('spear.z')],
    body: { visible: memory.get('look.visible') === 1, alpha: memory.get('look.alpha'), flash: memory.get('look.flash'), dome: memory.get('look.dome') === 1 },
    fireOn: memory.get('fire.on') === 1, fireClear: memory.get('fire.clear') === 1, mask: memory.get('boundary.mask') };
}
