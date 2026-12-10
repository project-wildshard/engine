/**
 * HOST-AUDIT HA9 (G3): one weather's climate, the plain `world/weather` row's `climate` (format weather-climate.ts) run
 * over the row's own state chain. Pure and seeded, no host and no three.js: the server steps it and applies what it
 * says (`server/game/weather/climate.ts`), the page reads the rows the server publishes.
 *
 * - **channels**: the five built-in channels are the chain's numbers; a declared one eases (`ease` per second, snaps
 *   without; `ease` units a second when its `easing` is `linear`) toward its state's value, else its rest. On the
 *   first step a held channel snaps to its hold, so a world entered with holds already holding starts there (as a page
 *   snapped its eased fields on entering). A strike's flash channel jumps to its top and eases back.
 * - **odds**: weighted next states, drawn from the weather's own stream (`climateOdds`, the profile's `nextOf`).
 * - **cells**: a cell stands while the global state is one of its `states` (always without), drifting from `at`
 *   (`bound` folds the drift back and forth along its velocity). Inside, weight 1 fades to 0 over `edge` metres in
 *   from the shape's border; a `height` band is hard. The state at a point is the heaviest cell's at half weight or
 *   more, else the global one.
 * - **holds**: each step the highest-priority hold whose condition holds forces the global state, a cell's state or a
 *   channel's value (the first listed wins a tie). A released global hold lets the chain run on from where it is.
 * - **strikes**: while some player stands in one of a strike's states its clock runs; when it rings it falls in a disc
 *   of `radius` round one of them, and reaches players within `reach` (cover stops it when `sheltered`).
 * - **wind**: the heading it blows toward (the world wind's convention: forward is (−sin, −cos)), its speed from the
 *   `wind` channel across `speed`, gusts that swell and fall over GUST_SECONDS, and the `push` share a player feels.
 *   A sail (a `world/vehicles` kind's `wind`) follows it on both sides (`climateSail`).
 * - **lifts**: upright columns of rising air in their states.
 * - **cover**: where rain and sheltered strikes stop, from `world/tags` volumes with the named tags and placed model
 *   shelter (`climateCover.ts` reads both), read per `cell`-metre cell and kept once read (the cover map). A volume that
 *   rides a moving anchor starts the map over when it moves.
 */
import type { Rng } from '@wildshard/format/seededRng';
import type { WeatherCell, WeatherClimate, WeatherCondition, WeatherHold, WeatherLift, WeatherStrike } from '@wildshard/format/weatherClimate';

declare module '../../../client/engine/events/maps' {
  interface EventMap {
    /** HOST-AUDIT HA9: a weather row's state changed (a cell's, when `cell` is given): the server's bus, and the page's as it hears it. */
    'weather:state': { row: string; state: string; cell?: string; players?: readonly string[] };
    /** HOST-AUDIT HA9: a climate's strike fell at (x, z). */
    'weather:strike': { row: string; strike: string; at: [number, number]; players?: readonly string[] };
  }
}

/** The chain's own channels, which its states' numbers carry. */
export const BUILT_IN_CHANNELS: readonly string[] = ['overcast', 'rain', 'wet', 'wind', 'fog'];
/** Seconds a gust takes to swell and fall. */
export const GUST_SECONDS = 2;
/** How fast a built-in channel's strike flash fades (1/s). */
const FLASH_FADE = 4;
/** A cell this heavy or more at a point names the state there. */
const CELL_HOLDS = 0.5;
/** Cover map cells kept before the map starts over (a bound on what a long walk can keep). */
const COVER_CELLS = 65_536;

/** The rows the server publishes a climate under: wind speed, the last few strikes, each cell. `weather_cl.` is outside the
 *  declared field grammar (`[a-z][a-z0-9.-]*`), so no shard field can share a row with them. */
export const CLIMATE_ROW = {
  wind: 'weather_cl.wind', strikeSerial: 'weather_cl.strike.#',
  /** The strike numbered `n` sits in ring slot `n % STRIKE_RING`, so a snapshot carries the last few, not only the last. */
  strikeIndex: (slot: number): string => `weather_cl.strike.${slot}.i`, strikeX: (slot: number): string => `weather_cl.strike.${slot}.x`,
  strikeZ: (slot: number): string => `weather_cl.strike.${slot}.z`,
  cellX: (id: string): string => `weather_cl.c.${id}.x`, cellZ: (id: string): string => `weather_cl.c.${id}.z`, cellState: (id: string): string => `weather_cl.c.${id}.s`,
} as const;
/** How many recent strikes the rows keep: a page that misses snapshots (or two rows falling in one tick) still hears each. */
export const STRIKE_RING = 4;

/** A point in the world (metres). */
export interface ClimatePoint { readonly x: number; readonly y: number; readonly z: number }
/** Whether a hold's condition holds: on a quest's flags when `quest` is given, else on declared `<scope>.<name>` bool
 *  fields. Its owner reads the whole condition against one flag book at a time, so two players' flags never add up. */
export type ClimateCondition = (condition: WeatherCondition, quest: string | undefined) => boolean;
/** The chain the climate runs over: the engine's `Weather`. */
export interface ClimateChain {
  readonly state: string;
  readonly n: Record<string, number>;
  /** A mode's hold, and the climate's own. */
  readonly hold: boolean;
  climateHold: boolean;
  /** The mode its hold pins, and where in the phase it stands. */
  readonly mode: string;
  phaseT: number;
  phaseLen: number;
  force: (state: string, at?: number) => void;
  setMode: (mode: string) => void;
}
/** A cell as it stands now. */
export interface ClimateCellNow { readonly row: WeatherCell; x: number; z: number; active: boolean; state: string }
/** A strike that fell this step. */
export interface ClimateStrikeFall { readonly strike: WeatherStrike; readonly x: number; readonly z: number }
/** A state change this step: the global state (`cell` undefined) or a cell's. */
export interface ClimateStateChange { readonly state: string; readonly cell?: string }
/** What one step leaves for its host to apply and tell; the climate reuses both lists on its next step. */
export interface ClimateStepOut { readonly changes: readonly ClimateStateChange[]; readonly strikes: readonly ClimateStrikeFall[] }
/** Where shelter stands: a placed model's footprint (a disc) and its share. */
export interface ClimateShelter { readonly x: number; readonly z: number; readonly radius: number; readonly share: number; readonly kind: 'roof' | 'crown' }
/** What cover reads: the tag volumes (`world/tags`) and placed model shelter. */
export interface ClimateCoverPorts {
  /** Whether (x, y, z) stands in a volume tagged `tag`. */
  readonly inVolume?: (tag: string, x: number, y: number, z: number) => boolean;
  readonly shelters?: readonly ClimateShelter[];
  /** Whether something a volume rides moved since the last ask (`climateCover.ts`): the cover map then starts over. */
  readonly moved?: () => boolean;
}

/** What a body reads of a climate's wind now: the heading it blows toward (radians, the world wind's convention), its speed
 *  (m/s, gusts in) and the top of its `speed` range. */
export interface ClimateWindNow { readonly dir: number; readonly speed: number; readonly top: number }
/** A sail's wind: the ground direction it blows toward and the m/s a full sail adds (format `VehicleWind`). */
export interface ClimateSailWind { toward: [number, number]; push: number }

/** A sail's wind that follows a climate while one blows (`now` is not null): the climate's heading, and the declared push
 *  in the share of its top speed the climate blows at (a gust past the top pushes harder, a calm not at all). Without a
 *  climate it is the declared wind, number for number. Reads `now` on each read and keeps one tuple: no allocation. */
export function climateSail(declared: Readonly<ClimateSailWind>, now: () => ClimateWindNow | null): ClimateSailWind {
  const toward: [number, number] = [0, 0];
  return {
    get toward() { const wind = now(); if (wind === null) return declared.toward; toward[0] = -Math.sin(wind.dir); toward[1] = -Math.cos(wind.dir); return toward; },
    get push() { const wind = now(); return wind === null ? declared.push : wind.top > 0 ? declared.push * wind.speed / wind.top : 0; },
  };
}
/** A vehicle's handling whose sail follows the climate (`climateSail`); one with no sail, the same object. */
export function climateHandling<H extends { readonly wind?: Readonly<ClimateSailWind> }>(handling: H, now: () => ClimateWindNow | null): H {
  return handling.wind === undefined ? handling : { ...handling, wind: climateSail(handling.wind, now) };
}

/** HOST-AUDIT HA9 (format 0.110, read loosely): a channel that eases `ease` units a second (`easing: 'linear'`). */
function linearEasing(channel: object): boolean { return Reflect.get(channel, 'easing') === 'linear'; }
/** A constant-speed step of at most `step` from `value` toward `target` (the eased fields' law). */
export function climateLinear(value: number, target: number, step: number): number {
  const delta = target - value;
  return value + Math.sign(delta) * Math.min(Math.abs(delta), step);
}
/** HOST-AUDIT HA9 (format 0.110, read loosely): the declared field a channel writes on the page, if it names one. */
export function climateChannelField(channel: object): string | undefined {
  const field: unknown = Reflect.get(channel, 'field');
  return typeof field === 'string' ? field : undefined;
}

/** Whether a hold's condition holds. */
export function climateConditionHolds(condition: WeatherCondition, set: (flag: string) => boolean): boolean {
  if (condition.all !== undefined && !condition.all.every(set)) return false;
  if (condition.any !== undefined && !condition.any.some(set)) return false;
  if (condition.none?.some(set) === true) return false;
  if (condition.count !== undefined) {
    let count = 0;
    for (const flag of condition.count.of) if (set(flag)) count++;
    if (count < condition.count.atLeast) return false;
  }
  return true;
}

/** The weighted next state after `state` (the odds rows leaving it), else undefined: the row's own `next`. */
export function climateOdds(climate: WeatherClimate): ((state: string, rng: Rng) => string | undefined) | undefined {
  const odds = climate.odds;
  if (odds === undefined || odds.length === 0) return undefined;
  const leaving = new Map<string, { to: string; weight: number }[]>();
  for (const row of odds) leaving.set(row.from, [...leaving.get(row.from) ?? [], { to: row.to, weight: row.weight }]);
  return (state, rng) => {
    const rows = leaving.get(state), total = rows?.reduce((sum, row) => sum + row.weight, 0) ?? 0;
    if (rows === undefined || total <= 0) return undefined; // the row's own `next`
    let left = rng.next() * total;
    for (const row of rows) { left -= row.weight; if (left < 0) return row.to; }
    return rows[rows.length - 1]?.to ?? state;
  };
}

/** How far a drift of `s` metres stands from its start when folded inside `bound` (0 out to bound, back, out the other side). */
function folded(s: number, bound: number): number {
  if (bound <= 0) return 0;
  const period = bound * 4, u = ((s % period) + period) % period;
  return u <= bound ? u : u <= bound * 3 ? bound * 2 - u : u - period;
}

/** A cell's weight at a point, 0 to 1. */
export function climateCellWeight(cell: ClimateCellNow, at: ClimatePoint): number {
  const { row } = cell;
  if (row.height !== undefined && (at.y < row.height[0] || at.y > row.height[1])) return 0;
  const dx = at.x - cell.x, dz = at.z - cell.z;
  let inner: number;
  if (row.shape.kind === 'circle') inner = row.shape.radius - Math.hypot(dx, dz);
  else {
    const yaw = row.shape.yaw ?? 0, c = Math.cos(yaw), s = Math.sin(yaw);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    inner = Math.min(row.shape.half[0] - Math.abs(lx), row.shape.half[1] - Math.abs(lz));
  }
  if (inner < 0) return 0;
  return row.edge <= 0 ? 1 : Math.min(1, inner / row.edge);
}

/** The cover map: tag volumes and model shelter, read per cell of `cell` metres and kept once read. */
export class ClimateCover {
  private readonly cells = new Map<string, number>();
  private readonly size: number;
  private readonly tags: readonly string[];
  private readonly ports: ClimateCoverPorts;
  /** The cell asked last and its share: a reader that stays in one cell (the page's camera) asks with no lookup. */
  private readonly last = { ix: Number.NaN, iy: Number.NaN, iz: Number.NaN, share: 0 };
  constructor(cover: WeatherClimate['cover'], ports: ClimateCoverPorts) {
    this.size = cover?.cell ?? 1; this.tags = cover?.volumes ?? [];
    const volumes = ports.inVolume === undefined ? {} : { inVolume: ports.inVolume, ...(ports.moved === undefined ? {} : { moved: ports.moved }) };
    this.ports = cover?.models === true ? ports : volumes;
  }
  /** Whether anything covers here at all. */
  get empty(): boolean { return this.tags.length === 0 && (this.ports.shelters?.length ?? 0) === 0; }
  /** The share of rain and sheltered strikes stopped at a point, 0 to 1. */
  at(x: number, y: number, z: number): number {
    if (this.empty) return 0;
    const { last } = this;
    // a volume that rides an anchor moved: what the map kept is stale
    if (this.ports.moved?.() === true) { this.cells.clear(); last.ix = Number.NaN; }
    const ix = Math.floor(x / this.size), iy = Math.floor(y / this.size), iz = Math.floor(z / this.size);
    if (ix === last.ix && iy === last.iy && iz === last.iz) return last.share;
    const key = `${String(ix)},${String(iy)},${String(iz)}`;
    let share = this.cells.get(key);
    if (share === undefined) {
      const cx = (ix + 0.5) * this.size, cy = (iy + 0.5) * this.size, cz = (iz + 0.5) * this.size;
      share = 0;
      for (const tag of this.tags) if (this.ports.inVolume?.(tag, cx, cy, cz) === true) { share = 1; break; }
      for (const shelter of this.ports.shelters ?? []) if (Math.hypot(cx - shelter.x, cz - shelter.z) <= shelter.radius) share = Math.max(share, shelter.share);
      if (this.cells.size >= COVER_CELLS) this.cells.clear();
      this.cells.set(key, share);
    }
    last.ix = ix; last.iy = iy; last.iz = iz; last.share = share;
    return share;
  }
}

/** One weather row's climate over its chain. */
export class ClimateModel {
  readonly row: string;
  readonly climate: WeatherClimate;
  readonly chain: ClimateChain;
  readonly cover: ClimateCover;
  /** Each declared channel's value now. */
  readonly values: Record<string, number> = {};
  /** HOST-AUDIT HA9: the declared channels a climate's program writes, which the climate no longer eases. */
  readonly written: Set<string> = new Set<string>();
  readonly cells: readonly ClimateCellNow[];
  /** The wind's speed now (m/s, gust included) and its heading (radians). */
  windSpeed = 0;
  readonly windDir: number;
  /** Seconds the climate has run: its drifts and gusts read it. */
  time = 0;
  private readonly rng: Rng;
  private readonly stateNumbers: ReadonlyMap<string, Readonly<Record<string, number>>>;
  private readonly strikeLeft = new Map<string, number>();
  private gustLeft = 0;
  private gustAt = -1;
  private lastState: string;
  /** Where the chain stood when a climate hold took it: its state, phase and mode. */
  private heldFrom: { state: string; t: number; len: number; mode: string } | undefined;
  private readonly flashChannels: ReadonlySet<string>;
  /** Each hold's channel ids, read once. */
  private readonly holdChannels = new Map<WeatherHold, readonly string[]>();
  private readonly forcedValues = new Map<string, number>();
  /** Built-in channels a strike flashed: the flash's level, which fades at FLASH_FADE and lifts the chain's number. */
  private readonly flashes = new Map<string, number>();
  private readonly out: { changes: ClimateStateChange[]; strikes: ClimateStrikeFall[] } = { changes: [], strikes: [] };
  private readonly standing: ClimatePoint[] = [];
  private readonly holds = { global: undefined as WeatherHold | undefined, cells: new Map<string, WeatherHold>(), values: new Map<string, WeatherHold>() };
  /** HOST-AUDIT HA9: whether the model has stepped; on its first step a held channel snaps to its hold. */
  private stepped = false;

  constructor(row: { readonly id: string; readonly climate: WeatherClimate; readonly states: readonly { readonly id: string; readonly numbers: Readonly<Record<string, number>> }[] },
    chain: ClimateChain, rng: Rng, cover: ClimateCoverPorts = {}) {
    this.row = row.id; this.climate = row.climate; this.chain = chain; this.rng = rng;
    this.stateNumbers = new Map(row.states.map(state => [state.id, state.numbers]));
    this.flashChannels = new Set((row.climate.strikes ?? []).flatMap(strike => strike.flash === undefined ? [] : [strike.flash]));
    this.cover = new ClimateCover(row.climate.cover, cover);
    for (const channel of row.climate.channels ?? []) this.values[channel.id] = this.target(channel.id, chain.state);
    this.cells = (row.climate.cells ?? []).map(cell => ({ row: cell, x: cell.at[0], z: cell.at[1], active: false, state: cell.state }));
    for (const strike of row.climate.strikes ?? []) this.strikeLeft.set(strike.id, rng.range(strike.every[0], strike.every[1]));
    const wind = row.climate.wind;
    this.windDir = wind?.direction ?? 0;
    if (wind?.gust !== undefined) this.gustLeft = rng.range(wind.gust.every[0], wind.gust.every[1]);
    this.lastState = chain.state;
    this.place();
  }

  /** A channel's value now: a declared one's, else the chain's number. */
  channel(id: string): number { return this.values[id] ?? this.chain.n[id] ?? 0; }

  /** The state at a point: the heaviest standing cell's at half weight or more, else the global state. */
  stateAt(at: ClimatePoint): string { return this.cellAt(at)?.state ?? this.chain.state; }

  /** A channel at a point: the global value, blended toward the cell's state by the cell's weight. */
  channelAt(id: string, at: ClimatePoint): number {
    const global = this.channel(id);
    let best: ClimateCellNow | undefined, weight = 0;
    for (const cell of this.cells) if (cell.active) { const w = climateCellWeight(cell, at); if (w > weight) { weight = w; best = cell; } }
    if (best === undefined) return global;
    return global + (this.stateValue(id, best.state) - global) * weight;
  }

  /** The wind's velocity (m/s) at full push, as {x, z}. */
  windVector(): { x: number; z: number } { return { x: -Math.sin(this.windDir) * this.windSpeed, z: -Math.cos(this.windDir) * this.windSpeed }; }

  /** The lifts rising at a point now, by their speed (m/s); 0 when none. */
  liftAt(at: ClimatePoint): number {
    let speed = 0;
    for (const lift of this.climate.lifts ?? []) if (this.liftStands(lift, at)) speed = Math.max(speed, lift.speed);
    return speed;
  }

  /** Before the chain's step: read the holds, and hold the chain in a held state (or let it go), so a hold never lets
   *  the chain draw a transition it would not keep. */
  hold(condition: ClimateCondition): void {
    const global = this.winningHolds(condition).global;
    if (global?.state === undefined) {
      // a mode that pinned a state before the hold gets it back
      const from = this.heldFrom;
      this.chain.climateHold = false; this.heldFrom = undefined;
      if (from !== undefined && this.chain.hold) {
        // the mode chosen during the hold pins its own state; the same mode gets back the state and phase it stood at
        if (this.chain.mode !== from.mode) this.chain.setMode(this.chain.mode);
        else if (this.chain.state !== from.state) { this.chain.force(from.state, 0); this.chain.phaseLen = from.len; this.chain.phaseT = from.t; }
      }
      return;
    }
    if (!this.chain.climateHold) this.heldFrom = { state: this.chain.state, t: this.chain.phaseT, len: this.chain.phaseLen, mode: this.chain.mode };
    if (this.chain.state !== global.state) this.chain.force(global.state, 0);
    this.chain.climateHold = true;
  }

  /** One fixed step after the chain's own (and after `hold`): cells, channels, strikes round `players`, wind. */
  step(dt: number, players: readonly ClimatePoint[]): ClimateStepOut {
    this.time += dt;
    const { changes, strikes } = this.out;
    changes.length = 0; strikes.length = 0;
    const holds = this.holds;
    if (this.chain.state !== this.lastState) { this.lastState = this.chain.state; changes.push({ state: this.chain.state }); }
    for (const cell of this.cells) {
      const before = cell.active ? cell.state : undefined;
      cell.active = cell.row.states === undefined || cell.row.states.includes(this.chain.state);
      cell.state = holds.cells.get(cell.row.id)?.state ?? cell.row.state;
      const after = cell.active ? cell.state : undefined;
      if (after !== before) changes.push({ state: after ?? this.chain.state, cell: cell.row.id });
    }
    this.place();
    this.forcedValues.clear();
    for (const [channel, hold] of holds.values) { const value = hold.values?.[channel]; if (value !== undefined) this.forcedValues.set(channel, value); }
    for (const channel of BUILT_IN_CHANNELS) {
      const own = this.ownValue(channel, this.chain.state); if (own !== undefined) this.chain.n[channel] = own;
      const forced = this.forcedValues.get(channel); if (forced !== undefined) this.chain.n[channel] = forced;
      const flash = this.flashes.get(channel);
      if (flash !== undefined) { this.chain.n[channel] = Math.max(this.chain.n[channel] ?? 0, flash); this.flashes.set(channel, flash * Math.exp(-FLASH_FADE * dt)); }
    }
    // HOST-AUDIT HA9: on the first step a held channel stands where its hold puts it
    const first = !this.stepped;
    this.stepped = true;
    for (const channel of this.climate.channels ?? []) {
      if (this.written.has(channel.id)) continue;
      const target = this.forcedValues.get(channel.id) ?? this.target(channel.id, this.chain.state), value = this.values[channel.id] ?? target;
      // a flash channel with no ease of its own fades at FLASH_FADE, so a flash outlives a snapshot
      const ease = channel.ease ?? (this.flashChannels.has(channel.id) ? FLASH_FADE : undefined);
      this.values[channel.id] = (first && this.forcedValues.has(channel.id)) || ease === undefined ? target : linearEasing(channel) ? climateLinear(value, target, ease * dt)
        : value + (target - value) * (1 - Math.exp(-ease * dt));
    }
    for (const strike of this.climate.strikes ?? []) {
      const standing = this.standing;
      standing.length = 0;
      for (const at of players) if (strike.states.includes(this.stateAt(at))) standing.push(at);
      if (standing.length === 0) continue;
      const left = (this.strikeLeft.get(strike.id) ?? 0) - dt;
      if (left > 0) { this.strikeLeft.set(strike.id, left); continue; }
      this.strikeLeft.set(strike.id, this.rng.range(strike.every[0], strike.every[1]));
      const round = standing[this.rng.int(0, standing.length - 1)] ?? standing[0];
      if (round === undefined) continue;
      const r = strike.radius * Math.sqrt(this.rng.next()), turn = this.rng.next() * Math.PI * 2;
      strikes.push({ strike, x: round.x + Math.sin(turn) * r, z: round.z + Math.cos(turn) * r });
      if (strike.flash !== undefined) {
        // a built-in flash lifts the chain's number (what the wire sends) and fades; a declared one eases back on its own
        if (BUILT_IN_CHANNELS.includes(strike.flash)) { this.flashes.set(strike.flash, 1); this.chain.n[strike.flash] = 1; }
        else this.values[strike.flash] = this.top(strike.flash);
      }
    }
    this.blow(dt);
    return this.out;
  }

  /** Whether a lift stands at a point in the state there. */
  private liftStands(lift: WeatherLift, at: ClimatePoint): boolean {
    if (at.y < lift.height[0] || at.y > lift.height[1] || Math.hypot(at.x - lift.at[0], at.z - lift.at[1]) > lift.radius) return false;
    return lift.states === undefined || lift.states.includes(this.stateAt(at));
  }
  /** The heaviest standing cell at a point at half weight or more. */
  private cellAt(at: ClimatePoint): ClimateCellNow | undefined {
    let best: ClimateCellNow | undefined, weight = CELL_HOLDS - Number.EPSILON;
    for (const cell of this.cells) if (cell.active) { const w = climateCellWeight(cell, at); if (w > weight) { weight = w; best = cell; } }
    return best;
  }
  /** Each cell's centre at the climate's time. */
  private place(): void {
    for (const cell of this.cells) {
      const drift = cell.row.drift;
      if (drift === undefined) continue;
      const [vx, vz] = drift.velocity, speed = Math.hypot(vx, vz);
      if (speed === 0) continue;
      const s = speed * this.time, d = drift.bound === undefined ? s : folded(s, drift.bound);
      cell.x = cell.row.at[0] + vx / speed * d; cell.z = cell.row.at[1] + vz / speed * d;
    }
  }
  /** A channel's value in a state: a declared channel's `values` (its rest without), a built-in one the state's number. */
  private stateValue(channel: string, state: string): number {
    if (BUILT_IN_CHANNELS.includes(channel)) return this.ownValue(channel, state) ?? this.stateNumbers.get(state)?.[channel] ?? this.channel(channel);
    return this.target(channel, state);
  }
  private target(channel: string, state: string): number {
    return this.ownValue(channel, state) ?? this.climate.channels?.find(channelRow => channelRow.id === channel)?.rest ?? 0;
  }
  /** A state's value for a channel in the climate's `values` (built-in ones too), own keys only: a state may be named
   *  like an object's own members (`toString`). */
  private ownValue(channel: string, state: string): number | undefined {
    const values = this.climate.values, row = values !== undefined && Object.hasOwn(values, state) ? values[state] : undefined;
    return row !== undefined && Object.hasOwn(row, channel) ? row[channel] : undefined;
  }
  private top(channel: string): number { return this.climate.channels?.find(row => row.id === channel)?.range?.[1] ?? 1; }
  /** The highest-priority holding hold per target: the global state, each cell, each channel. */
  private winningHolds(condition: ClimateCondition): { global: WeatherHold | undefined; cells: Map<string, WeatherHold>; values: Map<string, WeatherHold> } {
    const out = this.holds;
    out.global = undefined; out.cells.clear(); out.values.clear();
    const wins = (held: WeatherHold | undefined, hold: WeatherHold): boolean => held === undefined || hold.priority > held.priority;
    for (const hold of this.climate.holds ?? []) {
      if (!condition(hold.while, hold.quest)) continue;
      if (hold.cell !== undefined) { if (wins(out.cells.get(hold.cell), hold)) out.cells.set(hold.cell, hold); continue; }
      if (hold.state !== undefined && wins(out.global, hold)) out.global = hold;
      let channels = this.holdChannels.get(hold);
      if (channels === undefined) { channels = Object.keys(hold.values ?? {}); this.holdChannels.set(hold, channels); }
      for (const channel of channels) if (wins(out.values.get(channel), hold)) out.values.set(channel, hold);
    }
    return out;
  }
  /** The wind's speed from its channel and the gust swelling on it. */
  private blow(dt: number): void {
    const wind = this.climate.wind;
    if (wind === undefined) return;
    const share = Math.min(1, Math.max(0, this.channel('wind')));
    let gust = 0;
    if (wind.gust !== undefined) {
      this.gustLeft -= dt;
      if (this.gustLeft <= 0) { this.gustAt = this.time; this.gustLeft = this.rng.range(wind.gust.every[0], wind.gust.every[1]); }
      const t = this.gustAt < 0 ? GUST_SECONDS : this.time - this.gustAt;
      if (t < GUST_SECONDS) gust = wind.gust.strength * Math.sin(Math.PI * t / GUST_SECONDS);
    }
    this.windSpeed = (wind.speed[0] + (wind.speed[1] - wind.speed[0]) * share) * (1 + gust);
  }
}
