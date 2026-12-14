import { BRAIN_VERBS, brainChannels, brainEntries, brainFields, type Brain } from '@wildshard/format/encounterBrain';
import type { RoamingEncounterRow } from '@wildshard/format/bossEncounter';

/**
 * HOST-AUDIT HA18 (lane pine-boss-2): the generated half of the Antler King's AssemblyScript ground law
 * (`kingLaw.as`, Pine's `behaviour/kingLaw.as`): the brain's names (`kingLawNames`, the module's binding aliases) and
 * `kingLawRows.as`, the row's numbers and the brain's slots as constants, so the hand-written law holds no number of
 * its own. Pine's generator (`src/generators/kingLaw.ts`) is this file, verbatim below its imports.
 */

/** A lane strike's numbers, as the lane law reads them (StrikeSpec's `motion`, shape and timings). */
export interface KingLane {
  /** the lane's length is the target's distance (`motion.track` lead, or a shape that is no lane) */
  readonly lead: boolean;
  readonly length: number;
  readonly width: number;
  readonly overshoot: number;
  readonly speed: number;
  readonly delay: number;
  /** `motion.skid`, else the recover */
  readonly skid: number;
  readonly active: number;
  readonly cooldown: number;
  /** a cooldown the lane runs itself (`cooldown` > 0 and not `independentCooldown`) */
  readonly cools: boolean;
}

/** What the law's constants are made of. */
export interface KingLawInputs {
  readonly row: RoamingEncounterRow;
  /** the weak point's radius (`binding.weakPoint.radius`) */
  readonly weak: number;
  readonly lanes: { readonly boss: KingLane; readonly add: KingLane };
}

const ARGS = 'abcde';
const ident = (name: string): string => name.replaceAll(/\.(\w)/g, (_m, c: string) => c.toUpperCase()).replaceAll(/[^A-Za-z0-9_]/g, '_');

/** The brain's frame names by the aliases its module's binding carries: memory `m<i>`, marks `mark<i>`, verb channels
 *  `v<i>` and `v<i>a`..`v<i>e`, the rest camel-cased (`add.0.alive` is `add0Alive`). */
export function kingLawNames(brain: Brain): { fields: Record<string, string>; channels: Record<string, string>; signals: Record<string, string> } {
  const memory = new Map(brain.memory.map((slot, i) => [slot.field, `m${String(i)}`] as const));
  const fields: Record<string, string> = {}, channels: Record<string, string> = {};
  for (const name of brainFields(brain)) fields[memory.get(name) ?? (name.startsWith('mark.') ? `mark${name.slice(5)}` : ident(name))] = name;
  for (const name of brainChannels(brain)) {
    const verb = /^verb\.(\d+)(?:\.(\d))?$/.exec(name);
    channels[memory.get(name) ?? (verb === null ? ident(name) : `v${verb[1] ?? ''}${verb[2] === undefined ? '' : ARGS[Number(verb[2]) - 1] ?? ''}`)] = name;
  }
  return { fields, channels, signals: Object.fromEntries(brainEntries(brain).map(name => [name, name])) };
}

/** `kingLawRows.as`: the row's numbers, the brain's memory, marks and add fields, by the brain's own layout. */
export function kingLawRowsSource(inputs: KingLawInputs, brain: Brain): string {
  const { row } = inputs, F = row.profile.fight, D = F.decision, N = F.names;
  const num = (n: number): string => Number.isInteger(n) ? `${String(n)}.0` : String(n);
  const f64s = (xs: readonly number[]): string => `memory.data<f64>([${xs.map(num).join(',')}])`;
  const i32s = (xs: readonly (number | string)[]): string => `memory.data<i32>([${xs.map(String).join(',')}])`;
  const at = new Map(brain.memory.map((slot, i) => [slot.field, i] as const));
  const slot = (field: string): number => { const i = at.get(field); if (i === undefined) throw new Error(`The King's memory has no ${field}`); return i; };
  const mark = (name: string): number => { const i = brain.marks.indexOf(name); if (i === -1) throw new Error(`The King has no mark ${name}`); return i; };
  const mode = (name: string): number => { const i = D.modes.indexOf(name); if (i === -1) throw new Error(`The King has no mode ${name}`); return i; };
  const action = (move: string): number => row.actions[move] ?? 0;
  const strike = (id: string): number => { const i = brain.strikes.indexOf(id); if (i === -1) throw new Error(`The King has no strike ${id}`); return i; };
  const rings = Math.max(...F.phases.map(phase => phase.rings)), adds = row.lanes.count, track = brain.track ?? 0;
  if (track !== adds) throw new Error('The King tracks one add a lane');
  const lines: string[] = ['// HA18 (pine-boss-2, generated from the rows): the Antler King\'s numbers and his brain\'s slots.',
    'import {Field as F,Channel as C} from \'./generated/kingLaw\';'];
  const out = (entries: Readonly<Record<string, string>>): void => { lines.push(`export const ${Object.entries(entries).map(([k, v]) => `${k}=${v}`).join(',')};`); };
  // the memory: every slot by name, its frame field and channel, its initial value
  lines.push(`export const MEMORY:i32=${String(brain.memory.length)},VERBS:i32=${String(brain.verbs)},MARKS:i32=${String(brain.marks.length)},ADDS:i32=${String(adds)},RINGS:i32=${String(rings)},HAZARDS:i32=${String(F.hazards.count)};`);
  lines.push(`export const ${brain.memory.map((s, i) => `M_${s.field.replaceAll(/[^A-Za-z0-9]/g, '_')}:i32=${String(i)}`).join(',')};`);
  lines.push(`export const MEM_F:usize=${i32s(brain.memory.map((_s, i) => `F.m${String(i)}`))},MEM_C:usize=${i32s(brain.memory.map((_s, i) => `C.m${String(i)}`))};`);
  lines.push(`export const MARK_F:usize=${i32s(brain.marks.map((_m, i) => `F.mark${String(i)}`))};`);
  lines.push(`export const VERB_C:usize=${i32s(Array.from({ length: brain.verbs }, (_v, i) => [`C.v${String(i)}`, ...[...ARGS].map(a => `C.v${String(i)}${a}`)]).flat())};`);
  const addF = (key: string): string => i32s(Array.from({ length: adds }, (_a, h) => `F.add${String(h)}${key}`));
  lines.push(`export const ADD_ALIVE:usize=${addF('Alive')},ADD_X:usize=${addF('X')},ADD_Y:usize=${addF('Y')},ADD_Z:usize=${addF('Z')};`);
  // the slots' blocks: rings (r, on, hit, delay, ringing), hazards (x, z, y, fallT, acc, inside), lanes (phase .. tell), adds
  out({ RING_M: `${String(slot('ring.0.r'))}`, RING_S: String(rings > 1 ? slot('ring.1.r') - slot('ring.0.r') : 5),
    HAZ_M: String(slot('haz.0.x')), HAZ_S: String(F.hazards.count > 1 ? slot('haz.1.x') - slot('haz.0.x') : 6),
    LANE_M: String(slot('lane.0.phase')), LANE_S: String(slot('lane.1.phase') - slot('lane.0.phase')),
    ADD_M: String(slot('add.0.handle')), ADD_S: String(adds > 1 ? slot('add.1.handle') - slot('add.0.handle') : 3) });
  lines.push(`export const ${Object.entries(BRAIN_VERBS).map(([name, id]) => `V_${name}:i32=${String(id)}`).join(',')};`);
  // the marks the law writes and reads
  out({ K_MODE: `<i32>${String(mark(D.mode))}`, K_REQUEST: `<i32>${String(mark(D.request))}`, K_RINGS: `<i32>${String(mark(D.rings))}`, K_ADDS: `<i32>${String(mark(D.adds))}`,
    K_LANE: `<i32>${String(mark(D.lane))}`, K_PHASE: `<i32>${String(mark(D.phase))}`, K_MODE_T: `<i32>${String(mark(D.modeT))}`, K_STRIKE_CD: `<i32>${String(mark(D.strikeCd))}`,
    K_BURST_CD: `<i32>${String(mark(D.burstCd))}`, K_SUMMON_CD: `<i32>${String(mark(D.summonCd))}`, K_CHAIN: `<i32>${String(mark(D.chain))}`, K_ACTION: `<i32>${String(mark(row.actionField))}` });
  // the modes by index, each one's damage; the actions' values
  out({ MODES: `<i32>${String(D.modes.length)}`, MODE_IDLE: `<f64>${String(mode(N.idle))}`, MODE_INTRO: `<f64>${String(mode(N.intro))}`, MODE_DEAD: `<f64>${String(mode(N.dead))}`,
    MODE_STRIKE: `<f64>${String(mode(N.strike))}`, MODE_BURST: `<f64>${String(mode(N.burst))}`, MODE_SUMMON: `<f64>${String(mode(N.summon))}`,
    MODE_OPEN: `<f64>${String(mode(F.opening.mode))}`, MODE_LANES_OPEN: `<f64>${String(mode(F.opening.lanesMode))}` });
  out({ MODE_DAMAGE: f64s(D.modes.map(name => F.modes[name]?.damage ?? 1)) });
  out({ ACT_STRIKE: `<f64>${String(action(F.strike.action))}`, ACT_BURST: `<f64>${String(action(F.burst.action))}`, ACT_SUMMON: `<f64>${String(action(F.summon.action))}`, ACT_LANES: `<f64>${String(action(F.lanes.action))}` });
  // the strikes by the brain's index
  out({ S_SWEEP: `<f64>${String(strike(`${row.strikePrefix}${F.strike.id}`))}`, S_ROOTS: `<f64>${String(strike(`${row.strikePrefix}${F.rings.strike}`))}`,
    S_LANTERN: `<f64>${String(strike(`${row.strikePrefix}${F.hazards.strike}`))}`, S_LANE_BOSS: `<f64>${String(strike(row.lanes.boss))}`, S_LANE_ADD: `<f64>${String(strike(row.lanes.add))}` });
  // the phases
  const phases = F.phases;
  out({ PHASE_AT: f64s(phases.map(p => p.at)), PHASE_RINGS: f64s(phases.map(p => p.rings)), PHASE_DARK: i32s(phases.map(p => p.darkness ? 1 : 0)), PHASES: `<i32>${String(phases.length)}`,
    ENTER: i32s(phases.map(p => p.enter === undefined ? 0 : 1)), ENTER_DROP: i32s(phases.map(p => p.enter?.drop === true ? 1 : 0)),
    ENTER_SUMMON: i32s(phases.map(p => p.enter?.summonDelay === undefined ? 0 : 1)), ENTER_SUMMON_T: f64s(phases.map(p => p.enter?.summonDelay ?? 0)),
    ENTER_MODE: f64s(phases.map(p => p.enter === undefined ? 0 : mode(p.enter.mode))), ENTER_RESET: i32s(phases.map(p => p.enter?.resetChain === true ? 1 : 0)) });
  // the fight's numbers
  const n = (entries: Readonly<Record<string, number>>): void => { out(Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, `<f64>${num(v)}`]))); };
  n({ OX: F.origin.x, OZ: F.origin.z, ENTER_D: row.presence.enter, LEAVE_D: row.presence.leave, WEAK: inputs.weak });
  n({ H_START: F.hazards.angleStart, H_STEP: F.hazards.angleStep, H_OFFSET: F.hazards.angleOffset, H_RADIUS: F.hazards.radius, H_RSTEP: F.hazards.radiusStep,
    H_FALL: F.hazards.fallSeconds, H_EVERY: F.hazards.every, H_DAMAGE: F.hazards.damage, H_FROM: F.hazards.fromPhase });
  n({ R_GLOW: F.reset.glow, R_STRIKE: F.reset.strikeCd, R_BURST: F.reset.burstCd, R_SUMMON: F.reset.summonCd });
  n({ I_ABSENT: F.intro.absentHeight, I_SHORT: F.intro.short, I_LONG: F.intro.long, I_GLOW0: F.intro.glowStart, I_GLOW1: F.intro.glowEnd, I_LOOK: F.intro.lookEnd,
    I_ROAR: F.intro.roarAt, I_CROSS: F.intro.crossingStep });
  n({ B_GLOW: F.begin.glow, B_SUMMON: F.begin.summonDelay, V_GLOW: F.victoryGlow });
  n({ D_INVULN: F.damage.invulnerable, D_OPENING: F.damage.opening, D_WEAK_OPEN: F.damage.weakOpen, D_WEAK_CLOSED: F.damage.weakClosed });
  n({ SEAL_IN: F.seal.inSeconds, SEAL_OUT: F.seal.outSeconds, DARK_IN: F.seal.darkIn, DARK_OUT: F.seal.darkOut });
  n({ ST_CLIP: F.strike.clip.duration, ST_RADIUS: F.strike.radius, BU_CLIP: F.burst.clip.duration, BU_RADIUS: F.burst.radius, SU_CLIP: F.summon.clip.duration, SU_COUNT: F.summon.count });
  out({ ST_TELL: f64s(F.strike.tell), BU_TELL: f64s(F.burst.tell) });
  n({ RG_GAP: F.rings.gap, RG_SPEED: F.rings.speed, LN_TELL: F.lanes.tell });
  n({ A_RADIUS: F.adds.radius, A_FAR: F.adds.far, A_NEAR: F.adds.near, A_FAST: F.adds.fast, A_SLOW: F.adds.slow, A_TURN: F.adds.turn, A_RANGE: F.adds.chargeRange,
    A_RATE: F.adds.rate, A_TELL: F.adds.tell, A_LEASH: F.adds.leashPad });
  const A = F.arena;
  n({ LEASH: A.leash, WALL: A.wall, SHOVE_BASE: A.shoveBase, SHOVE_GAIN: A.shoveGain, SHOVE_SPAN: A.shoveSpan, EPS: A.epsilon, FOG: A.fog, WALL_PAD: A.wallPad,
    CLAMP_PAD: A.clampPad, SHOVE_D: A.shoveDistance });
  n({ O_INACTIVE: F.opening.inactiveRate, O_IN: F.opening.inRate, O_OUT: F.opening.outRate });
  // the two lanes: 0 the King's, the rest his thralls'
  const lane = (key: keyof KingLane): string => f64s([inputs.lanes.boss, inputs.lanes.add].map(l => Number(l[key])));
  out({ L_LEAD: lane('lead'), L_LENGTH: lane('length'), L_WIDTH: lane('width'), L_OVER: lane('overshoot'), L_SPEED: lane('speed'), L_DELAY: lane('delay'),
    L_SKID: lane('skid'), L_ACTIVE: lane('active'), L_COOL: lane('cooldown'), L_COOLS: lane('cools') });
  return `${lines.join('\n')}\n`;
}
