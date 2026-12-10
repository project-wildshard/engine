import { statesLevel, tideLevel, type WaterDriver, type WaterStates } from '@wildshard/format/waterMotion';

/**
 * HOST-AUDIT HA10 (G4): what moves a water body's level (`world/water` `driver`), read on the clock it is handed, so
 * the server, the page and a replay read the same level at the same second without stepping anything:
 *
 * - a `tide` stands at the format's `tideLevel` at the clock's seconds (or its days, `per: 'days'`, on the one day
 *   clock);
 * - `states` stand at the `start` state until moved; a move eases over `ease` seconds by the format's `statesLevel`, and
 *   a move back mid-way runs the same move backward, so the level retraces its curve. States that name a `when` (HA16)
 *   move it themselves, on the flags the clock reads.
 */

/** The clock a driven level reads: seconds on the fixed step, and the day clock's days when the shard has one. HOST-AUDIT
 *  HA16: `flags` is what a states driver's `when` reads on this side (the server the world's flags, the page its player's
 *  and the world's); absent, no state's `when` ever holds; undefined for a flag means the side does not know its flags yet
 *  (a page before its quests install), and the driver waits. */
export interface WaterClock { readonly seconds: () => number; readonly days?: () => number; readonly flags?: (flag: string) => boolean | undefined }

/**
 * The one clock the server and the page read a driven level on, so swimming (the server's body, the page's predicted
 * one) and the drawn surface agree: `seconds` is the fixed step's (`tick × FIXED_STEP`, the swell's own clock, P1-E5.3-A14:
 * the server's host tick, the page's player tick, which the predictor sets to the server's on every frame it adopts),
 * and a day is the shard's own day length (`world/days`), read from the same seconds on both sides. A day clock a tool
 * pauses or sets moves the sky, not the tide.
 */
export function stepWaterClock(seconds: () => number, daySeconds: number | undefined): WaterClock {
  const day = daySeconds !== undefined && Number.isFinite(daySeconds) && daySeconds > 0 ? daySeconds : undefined;
  return { seconds, days: () => day === undefined ? 0 : seconds() / day };
}

/** One move of a states driver: from, to, where it stood when it last turned, and which way it runs. */
interface StatesMove { from: string; to: string; progress: number; at: number; direction: 1 | -1 }

/** A body's driven level. */
export interface WaterLevel {
  /** The level now. */
  readonly level: () => number;
  /** The state a states driver stands in or heads for (undefined for a tide). */
  readonly state: () => string | undefined;
  /** Move a states driver to a named state; false for a tide or an unknown state. */
  readonly move: (state: string) => boolean;
  /** The highest the driver lifts the level (entry clearance reads it). */
  readonly highest: number;
}

function clampUnit(value: number): number { return Math.min(1, Math.max(0, value)); }

/** A state's `when` (format 0.105): quest flags all, any and none. */
interface StateWhen { readonly all?: readonly string[]; readonly any?: readonly string[]; readonly none?: readonly string[] }
const names = (value: unknown): readonly string[] | undefined => Array.isArray(value) && value.every(entry => typeof entry === 'string') ? value : undefined;
/** A state's `when`, read off the row so it reads on either pin; undefined when it names none. */
function stateWhen(state: object): StateWhen | undefined {
  const when: unknown = Reflect.get(state, 'when');
  if (when === undefined) return undefined;
  if (typeof when !== 'object' || when === null) throw new Error('Invalid water state condition');
  const all = names(Reflect.get(when, 'all')), any = names(Reflect.get(when, 'any')), none = names(Reflect.get(when, 'none'));
  return { ...all === undefined ? {} : { all }, ...any === undefined ? {} : { any }, ...none === undefined ? {} : { none } };
}
function holds(when: StateWhen, has: (flag: string) => boolean): boolean {
  return (when.all ?? []).every(has) && (when.any === undefined || when.any.length === 0 || when.any.some(has)) && !(when.none ?? []).some(has);
}

/** A states driver's level, moved by `move` and read at the clock's seconds. */
function statesDriver(row: Readonly<WaterStates>, clock: WaterClock): WaterLevel {
  if (!row.states.some(state => state.id === row.start)) throw new Error(`Water states start ${row.start} is not one of its states`);
  const ease = Math.max(row.ease, 1e-6);
  let move: StatesMove = { from: row.start, to: row.start, progress: 1, at: clock.seconds(), direction: 1 };
  const progress = (): number => clampUnit(move.progress + move.direction * (clock.seconds() - move.at) / ease);
  const moveTo = (state: string): boolean => {
    if (!row.states.some(entry => entry.id === state)) return false;
    const now = clock.seconds(), at = progress();
    const heading = move.direction === 1 ? move.to : move.from;
    if (state === heading) return true;
    // a move back to where this move came from runs it backward from where it stands
    if (state === (move.direction === 1 ? move.from : move.to)) { move = { ...move, progress: at, at: now, direction: move.direction === 1 ? -1 : 1 }; return true; }
    // a new state starts from the state it stands nearer
    const standing = at >= 0.5 ? move.to : move.from;
    move = { from: standing, to: state, progress: 0, at: now, direction: 1 };
    return true;
  };
  // HOST-AUDIT HA16: states that name a `when` move the driver themselves: to the last listed state whose `when` holds on
  // the clock's flags, else back to `start`; asked each time the level or state is read, so a move starts at the first read
  // after its flags change (a few flag lookups)
  // The first read that knows its flags stands in the state they pick at once, as a saved world loads; later changes ease.
  const conditions = row.states.map(state => ({ id: state.id, when: stateWhen(state) })).filter(entry => entry.when !== undefined);
  let settled = false;
  const steer = (): void => {
    if (conditions.length === 0) return;
    let unknown = false;
    const has = (flag: string): boolean => { const on = clock.flags === undefined ? false : clock.flags(flag); if (on === undefined) unknown = true; return on === true; };
    let want = row.start;
    for (const entry of conditions) if (entry.when !== undefined && holds(entry.when, has)) want = entry.id;
    if (unknown) return;
    if (!settled) { settled = true; move = { from: want, to: want, progress: 1, at: clock.seconds(), direction: 1 }; return; }
    if (want !== (move.direction === 1 ? move.to : move.from)) moveTo(want);
  };
  return {
    level: () => { steer(); return statesLevel(row, { from: move.from, to: move.to, progress: progress() }); },
    state: () => { steer(); return move.direction === 1 ? move.to : move.from; },
    move: moveTo,
    highest: Math.max(...row.states.map(state => state.level)),
  };
}

/** The driven level of a body declared at `rest`, or undefined when it names no driver (its level stands). */
export function waterLevelDriver(driver: Readonly<WaterDriver> | undefined, clock: WaterClock): WaterLevel | undefined {
  if (driver === undefined) return undefined;
  if (driver.kind === 'states') return statesDriver(driver, clock);
  const reading = driver.per === 'days' ? (): number => clock.days?.() ?? 0 : clock.seconds;
  return { level: () => tideLevel(driver, reading()), state: () => undefined, move: () => false, highest: Math.max(driver.low, driver.high) };
}
