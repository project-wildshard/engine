import type { QuestData } from '@wildshard/format/quests';
import type { Board, Happening, QuestCondition, QuestWorld, StepFail, StepGoal } from '@wildshard/format/questTable';
import { fnv1a32 } from '@wildshard/format/seededRng';
import type { SimHost, SimValue } from '@wildshard/engine/sim';
import type { QuestBook } from '@wildshard/engine/quest/players';
import type { QuestState } from '@wildshard/engine/quest/core';
import { FIXED_STEP } from '@wildshard/engine/core/fixedStep';
import { test } from '@wildshard/engine/world/interact/flags';

/**
 * HOST-AUDIT HA19 (G11): the quest table's reader, beside the flag-only quest graph (`declared.ts`). Every new part is read
 * from the table's rows; no quest kind, host or zone file is named here.
 *
 * - **world conditions**: a condition's `world` part is lowered to a derived flag (`#world:<n>`, one per distinct part) that
 *   each player's book raises while the part holds for them (`QuestWorldPort`, the server's reads of the clock, sky,
 *   water, pages, ride, level and fights). The quest graph then reads flags only, as it always has, and moves the moment
 *   the world does.
 * - **a step's goal**: the matching events of its `kind` since the step began (in `where`'s tagged places when it names
 *   them); at `need` the goal raises `sets`.
 * - **a step's fail**: its `when` holding or its `after` seconds passing raises `sets`; a `retry` step begins again (its
 *   goal and clock start over), else the quest is given up (`#gaveup:<quest>` keeps it from starting).
 * - **happenings**: one world schedule (`every` plus a seeded `jitter`), started when `when` holds, a player is `near`,
 *   its `queue` is free and its `scope` allows; `active` is up while it runs; `won` or `lost` (or its `lasts` running out)
 *   ends it and its outcome sets or clears world flags. Its schedule rides the world save.
 * - **givers**: a quest with a `giver` starts only once the player has finished a conversation with that dialogue
 *   (`#given:<quest>`, added to its `startWhen`), so a giver with no `startWhen` waits for the talk, never starts at once.
 * - **collections**: a count of found flags pays each reward once (its flags and coins).
 * - **boards**: a seeded pick of `pick` offers per period of the board's reset key.
 *
 * Chapters are the page's chapter view (rows only here); a happening's beacon is drawn by the page.
 */

/** What a condition reads of the world, for one player, or the world's own parts with none (a player's parts then hold). */
export interface QuestWorldPort { readonly holds: (world: QuestWorld, player: string | undefined) => boolean }
/** What a goal counts besides kills, which the host's credit rule tells. */
export interface QuestGoalPorts {
  /** How many of an item a player holds (a `collect` goal counts each one gained). */
  readonly items?: (player: string, item: string) => number;
  /** The `world/tags` tags at a player's place (a `reach` goal, and every goal's `where`). */
  readonly placeTags?: (player: string) => readonly string[];
}

const WORLD_FLAG = '#world:', GAVE_UP = '#gaveup:', PAID = '#collected:', GIVEN = '#given:';
/** A quest's `giver` (format 0.98): the dialogue that hands it out. Read off the row, so it reads on either pin. */
const giverOf = (q: object): string | undefined => 'giver' in q && typeof q.giver === 'string' ? q.giver : undefined;
/** The table's world parts are read four times a second. */
const WORLD_EVERY = 15;

/** A condition with its world part. */
type Condition = QuestCondition;
const isCondition = (value: object): value is Condition => Object.keys(value).every(key => key === 'all' || key === 'any' || key === 'none' || key === 'world');

/** Whether a quest row reads the world anywhere (a `world` part, a step fail or goal). */
export function tableReadsWorld(data: QuestData): boolean {
  return JSON.stringify([data.quests, data.triggers, data.dialogue]).includes('"world":{') || data.quests.some(q => q.steps.some(step => step.fail !== undefined || step.goal !== undefined));
}

/** The quest rows with each condition's world part lowered to its derived flag, and the parts by flag. */
export function lowerQuestWorlds(data: QuestData): { readonly data: QuestData; readonly worlds: ReadonlyMap<string, QuestWorld> } {
  const keys = new Map<string, string>(), worlds = new Map<string, QuestWorld>();
  const lower = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(lower);
    if (typeof value !== 'object' || value === null) return value;
    if (isCondition(value) && value.world !== undefined) {
      const key = JSON.stringify(value.world);
      let flag = keys.get(key);
      if (flag === undefined) { flag = `${WORLD_FLAG}${String(keys.size)}`; keys.set(key, flag); worlds.set(flag, value.world); }
      const { world: _world, ...flags } = value;
      return { ...flags, all: [...flags.all ?? [], flag] };
    }
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, lower(item)]));
  };
  const quests = data.quests.map(q => {
    const lowered = lower(q) as QuestData['quests'][number];
    // a quest given up never starts again; one with a giver waits for the talk
    const given = giverOf(q) === undefined ? {} : { all: [...lowered.startWhen?.all ?? [], `${GIVEN}${q.id}`] };
    return { ...lowered, startWhen: { ...lowered.startWhen, ...given, none: [...lowered.startWhen?.none ?? [], `${GAVE_UP}${q.id}`] } };
  });
  return { data: { ...data, quests, triggers: lower(data.triggers) as QuestData['triggers'], dialogue: lower(data.dialogue) as QuestData['dialogue'] }, worlds };
}

/** The flags the table writes on a player's book (each player keeps their own). */
export function questTableFlags(data: QuestData, worlds: ReadonlyMap<string, QuestWorld>): string[] {
  return [...worlds.keys(), ...data.quests.flatMap(q => [`${GAVE_UP}${q.id}`, ...giverOf(q) === undefined ? [] : [`${GIVEN}${q.id}`], ...q.steps.flatMap(step => [...step.goal === undefined ? [] : [step.goal.sets], ...step.fail?.sets ?? []])]),
    ...(data.collections ?? []).flatMap(row => row.rewards.flatMap(reward => [`${PAID}${row.id}:${String(reward.count)}`, ...reward.sets ?? []]))];
}

/** A condition held by flags and the world, read directly (a happening's, read for the world). */
export function conditionHolds(condition: Condition | undefined, flags: { has: (flag: string) => boolean }, world: QuestWorldPort | undefined, player: string | undefined): boolean {
  if (condition === undefined) return true;
  if (!test(flags, condition)) return false;
  return condition.world === undefined || (world?.holds(condition.world, player) ?? false);
}

/** The offers on a board this period: `pick` of its offers, drawn from the board and the period. */
export function boardOffers(board: Board, period: number): readonly string[] {
  const order = board.offers.map((offer, at) => ({ offer, key: fnv1a32(`${board.id}:${String(period)}:${String(at)}`) })).sort((a, b) => a.key - b.key);
  return order.slice(0, board.pick).map(row => row.offer);
}

interface StepRun { quest: string; step: string; since: number; count: number; reached: boolean; held: Map<string, number> }
interface HappeningRun { next: number; until: number | null; runs: number }

/** One table's reader on a host: its world flags, goals, fails, happenings and collections. */
export class QuestTable {
  private readonly runs = new Map<string, Map<string, StepRun>>();
  private readonly happenings = new Map<string, HappeningRun>();
  private readonly data: QuestData;
  /** Each step's goal and fail, by quest and step id. */
  private readonly parts = new Map<string, { readonly goal?: StepGoal; readonly fail?: StepFail }>();
  private readonly host: SimHost;
  private readonly worlds: ReadonlyMap<string, QuestWorld>;
  private readonly states: (book: QuestBook) => readonly QuestState[];
  private readonly world: QuestWorldPort | undefined;
  private readonly goals: QuestGoalPorts;
  private readonly coins: ((amount: number, player: string) => void) | undefined;
  constructor(host: SimHost, data: QuestData, worlds: ReadonlyMap<string, QuestWorld>, states: (book: QuestBook) => readonly QuestState[],
    world: QuestWorldPort | undefined, goals: QuestGoalPorts, coins: ((amount: number, player: string) => void) | undefined) {
    this.host = host; this.data = data; this.worlds = worlds; this.states = states; this.world = world; this.goals = goals; this.coins = coins;
    for (const q of data.quests) for (const step of q.steps) if (step.goal !== undefined || step.fail !== undefined) this.parts.set(`${q.id}\n${step.id}`, { ...step.goal === undefined ? {} : { goal: step.goal }, ...step.fail === undefined ? {} : { fail: step.fail } });
    if (worlds.size > 0 && world === undefined) throw new Error('Quest conditions read the world, and this host has no world reads');
    for (const row of data.happenings ?? []) this.happenings.set(row.id, { next: this.first(row), until: null, runs: 0 });
  }
  /** Count one goal event of `kind` matching `match` for a player (kills come from the host's credit; a WASM row's named
   *  events and the dialogue's talks come through here). */
  count(player: string, kind: StepGoal['kind'], match: string, books: Iterable<QuestBook>): void {
    for (const book of books) if (book.player === player) {
      // a talk with a quest's giver hands the quest out
      if (kind === 'talk') for (const q of this.data.quests) if (giverOf(q) === match) book.flags.set(`${GIVEN}${q.id}`);
      for (const state of this.states(book)) {
        const goal = this.partsOf(state)?.goal; if (goal === undefined || goal.kind !== kind || goal.match !== match) continue;
        if (goal.where !== undefined && !goal.where.some(tag => (this.goals.placeTags?.(player) ?? []).includes(tag))) continue;
        const run = this.run(book, state); run.count++;
      }
    }
  }
  private partsOf(state: QuestState): { readonly goal?: StepGoal; readonly fail?: StepFail } | undefined {
    const step = state.current; return step === null ? undefined : this.parts.get(`${state.def.id}\n${step.id}`);
  }
  private run(book: QuestBook, state: QuestState): StepRun {
    let runs = this.runs.get(book.player);
    if (runs === undefined) { runs = new Map(); this.runs.set(book.player, runs); }
    const step = state.current?.id ?? '', known = runs.get(state.def.id);
    if (known !== undefined && known.step === step) return known;
    const fresh: StepRun = { quest: state.def.id, step, since: this.host.state.tick, count: 0, reached: false, held: new Map() };
    runs.set(state.def.id, fresh);
    return fresh;
  }
  /** One step for every book: world flags, goals, fails and collections; then the world's happenings. */
  step(books: readonly QuestBook[]): void {
    const tick = this.host.state.tick, read = tick % WORLD_EVERY === 0;
    for (const book of books) {
      if (read) for (const [flag, part] of this.worlds) { const on = this.world?.holds(part, book.player) ?? false; if (book.flags.has(flag) !== on) book.flags.set(flag, on); }
      for (const state of this.states(book)) this.stepQuest(book, state, tick);
      if (read) this.collect(book);
    }
    if (read) this.stepHappenings(tick);
  }
  private stepQuest(book: QuestBook, state: QuestState, tick: number): void {
    const parts = this.partsOf(state); if (parts === undefined) return;
    const run = this.run(book, state), { goal, fail } = parts;
    if (goal !== undefined) {
      const tags = goal.kind === 'reach' || goal.where !== undefined ? this.goals.placeTags?.(book.player) ?? [] : [];
      if (goal.kind === 'reach') { const there = tags.includes(goal.match); if (there && !run.reached) run.count++; run.reached = there; }
      if (goal.kind === 'collect' && (goal.where === undefined || goal.where.some(tag => tags.includes(tag)))) {
        const now = this.goals.items?.(book.player, goal.match) ?? 0, before = run.held.get(goal.match) ?? now;
        if (now > before) run.count += now - before;
        run.held.set(goal.match, now);
      }
      if (run.count >= goal.need && !book.flags.has(goal.sets)) book.flags.set(goal.sets);
    }
    if (fail !== undefined) {
      const late = fail.after !== undefined && (tick - run.since) * FIXED_STEP >= fail.after;
      if (late || (fail.when !== undefined && conditionHolds(fail.when, book.flags, this.world, book.player))) {
        for (const flag of fail.sets ?? []) book.flags.set(flag);
        if (fail.retry) { run.since = tick; run.count = 0; run.reached = false; run.held.clear(); if (goal !== undefined) book.flags.set(goal.sets, false); }
        else book.flags.set(`${GAVE_UP}${state.def.id}`);
      }
    }
  }
  private collect(book: QuestBook): void {
    for (const row of this.data.collections ?? []) {
      const found = row.finds.filter(flag => book.flags.has(flag)).length;
      for (const reward of row.rewards) {
        const paid = `${PAID}${row.id}:${String(reward.count)}`;
        if (found < reward.count || book.flags.has(paid)) continue;
        book.flags.set(paid);
        for (const flag of reward.sets ?? []) book.flags.set(flag);
        if ((reward.coins ?? 0) > 0) this.coins?.(reward.coins ?? 0, book.player);
      }
    }
  }
  /** A happening's first start: one period from the world's start, jittered. */
  private first(row: Happening): number { return this.wait(row, 0); }
  private wait(row: Happening, runs: number): number {
    const jitter = row.jitter ?? 0, spread = jitter === 0 ? 0 : ((fnv1a32(`${row.id}:${String(runs)}`) / 0xffffffff) * 2 - 1) * jitter;
    return Math.max(1, Math.round((row.every + spread) / FIXED_STEP));
  }
  private near(row: Happening): boolean {
    if (row.near === undefined) return true;
    const near = row.near;
    for (const player of this.host.players.values()) {
      if (row.at !== undefined && Math.hypot(player.position.x - row.at[0], player.position.z - row.at[2]) <= near) return true;
      if (row.tags !== undefined && row.tags.some(tag => (this.goals.placeTags?.(player.id) ?? []).includes(tag))) return true;
    }
    return false;
  }
  private scoped(row: Happening): boolean {
    const scope = row.scope; if (scope === undefined) return true;
    for (const player of this.host.players.values()) {
      if (scope.fights === false && (this.world?.holds({ fighting: true }, player.id) ?? false)) return false;
      if (scope.layers !== undefined && !(this.world?.holds({ layers: scope.layers }, player.id) ?? true)) return false;
    }
    return true;
  }
  private stepHappenings(tick: number): void {
    const busy = new Set<string>();
    for (const row of this.data.happenings ?? []) if (this.happenings.get(row.id)?.until !== null && row.queue !== undefined) busy.add(row.queue);
    for (const row of this.data.happenings ?? []) {
      const run = this.happenings.get(row.id); if (run === undefined) continue;
      if (run.until !== null) {
        const won = conditionHolds(row.won, this.host.flags, this.world, undefined);
        const lost = !won && (tick >= run.until || (row.lost !== undefined && conditionHolds(row.lost, this.host.flags, this.world, undefined)));
        if (!won && !lost) continue;
        const outcome = won ? row.outcome?.won : row.outcome?.lost;
        for (const flag of outcome?.sets ?? []) this.host.flags.set(flag);
        for (const flag of outcome?.clears ?? []) this.host.flags.set(flag, false);
        if (row.active !== undefined) this.host.flags.set(row.active, false);
        run.until = null; run.runs++; run.next = tick + this.wait(row, run.runs);
        if (row.queue !== undefined) busy.delete(row.queue);
        continue;
      }
      if (tick < run.next) continue;
      if ((row.queue !== undefined && busy.has(row.queue)) || !this.near(row) || !this.scoped(row) || !conditionHolds(row.when, this.host.flags, this.world, undefined)) continue;
      run.until = tick + Math.round(row.lasts / FIXED_STEP);
      if (row.active !== undefined) this.host.flags.set(row.active);
      if (row.queue !== undefined) busy.add(row.queue);
    }
  }
  /** Whether a happening runs now. */
  running(id: string): boolean { return this.happenings.get(id)?.until !== null && this.happenings.has(id); }
  /** The steps' runs and the happenings' schedule, for the world save (ticks as counts from now, so a restore resumes). */
  snapshot(): SimValue {
    const tick = this.host.state.tick;
    return { happenings: Object.fromEntries([...this.happenings].map(([id, run]) => [id, { next: run.next - tick, until: run.until === null ? null : run.until - tick, runs: run.runs }])),
      steps: [...this.runs].flatMap(([player, runs]) => [...runs.values()].map(run => ({ player, quest: run.quest, step: run.step, since: run.since - tick, count: run.count }))) };
  }
  restore(value: SimValue): void {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid quest table snapshot');
    const tick = this.host.state.tick, happenings = value['happenings'], steps = value['steps'];
    const whole = (input: SimValue | undefined): number => { if (typeof input !== 'number' || !Number.isSafeInteger(input)) throw new Error('Invalid quest table snapshot'); return input; };
    if (happenings !== undefined && happenings !== null && typeof happenings === 'object' && !Array.isArray(happenings)) for (const [id, saved] of Object.entries(happenings)) {
      const run = this.happenings.get(id); if (run === undefined || saved === null || typeof saved !== 'object' || Array.isArray(saved)) continue;
      run.next = tick + whole(saved['next']); run.until = saved['until'] === null ? null : tick + whole(saved['until']); run.runs = whole(saved['runs']);
    }
    this.runs.clear();
    if (Array.isArray(steps)) for (const saved of steps) {
      if (saved === null || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Invalid quest table snapshot');
      const text = (input: SimValue | undefined): string => { if (typeof input !== 'string') throw new Error('Invalid quest table snapshot'); return input; };
      const player = text(saved['player']), quest = text(saved['quest']), runs = this.runs.get(player) ?? new Map<string, StepRun>(); this.runs.set(player, runs);
      runs.set(quest, { quest, step: text(saved['step']), since: tick + whole(saved['since']), count: whole(saved['count']), reached: false, held: new Map() });
    }
  }
}
