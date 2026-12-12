/** Renderer-free chapter clock binding shared by the actual native quest entries. */
import * as v from 'valibot';
import type { SimHost } from '@wildshard/engine/sim';
import type { Scope } from '@wildshard/engine/app/scope';
import { isJsonData } from '@wildshard/format/json';
import { ChapterDirectorSchema, parseChapterDirector } from '@wildshard/format/chapterDirector';
import { WakeEncounterSchema, parseWakeEncounter } from '@wildshard/format/bossEncounter';
import type { DirectorScriptStageLane, readDirectorDocument } from '../../../shared/game/shard/director';
import { installNativeQuestChannels } from './nativeInputs';
import { ChapterClock } from '../../../shared/game/quest/chapterClock';
import { questBooks, type QuestBook } from '@wildshard/engine/quest/players';

const finite = v.pipe(v.number(), v.finite());
const chapterName = v.pipe(v.string(), v.minLength(1), v.maxLength(256));
const nativeChapter = v.strictObject({ id: chapterName, rows: ChapterDirectorSchema, reward: v.exactOptional(chapterName),
  wake: v.exactOptional(v.strictObject({ population: v.exactOptional(chapterName), encounter: WakeEncounterSchema,
    placement: v.strictObject({ pool: v.object({ x: finite, z: finite }), arena: finite }),
    cues: v.pipe(v.array(v.strictObject({ id: chapterName, operation: v.picklist(['restore', 'wake', 'effects']) })), v.maxLength(64)) })) });

/**
 * ONE-FORMAT OF22c1: a wake whose row names a declared spawn with a `boss` encounter on it. Its wake cue summons that
 * fight (which waits out of the world until then); its win files the wake row's death flag, which clears once the body
 * stands again. No population body and no wake shell stand for it. `summon` is the declared host's, installed after the
 * chapter, so it is read when a cue runs.
 */
export interface DeclaredWake { readonly encounter: string; readonly entity: string; readonly summon: () => void;
  /** HOST-AUDIT HA18: what the fight's own row names (`flags`): its wake flag (the wake row summons nothing), its won flag
   *  (the wake row files no death flag). Each half stays the wake row's while the fight names none. */
  readonly own?: OwnWakeFlags;
  /** Codex HA18 r3: the won flags the shard's fights name (`flags.won`); the wake row's own death flag stays apart from them. */
  readonly wonFlags?: ReadonlySet<string> }
/** HA18: which of a wake row's two jobs the fight's own `flags` took over: the flags it names, absent where it names none. */
export interface OwnWakeFlags { readonly wake?: string; readonly won?: string }
/** Renderer-free chapter entry. Closed rows borrow the declared wake fight
 * and reward owners; the caller retains its existing step and save envelope. */
export function installNativeChapterDirector(host: SimHost, director: Awaited<ReturnType<typeof readDirectorDocument>>, input: unknown, restoring = false, declared?: DeclaredWake): {
  readonly clock: DirectorScriptStageLane; readonly fast: ChapterClock['fast'];
  /** One tick: `step` is the lead's chapter step, and `quest` names the chapter, so each other player's clock reads its own. */
  readonly update: (dt: number, step?: string, quest?: string) => void;
} {
  const books = questBooks(host);
  if (host.scope.disposed || !isJsonData(input)) throw new Error('Native chapter requires live JSON rows');
  const policy = v.parse(nativeChapter, input), rows = parseChapterDirector(policy.rows);
  const cues = new Map(policy.wake?.cues.map(cue => [cue.id, cue]));
  if (cues.size !== (policy.wake?.cues.length ?? 0)) throw new Error('Duplicate native chapter cue');
  for (const effects of Object.values(rows.actions)) for (const effect of effects) {
    // HOST-AUDIT HA19: with no wake row a cue is the page's alone (its director's presentation): the server has nothing to run
    if (effect.kind === 'cue' && policy.wake !== undefined && !cues.has(effect.id)) throw new Error('Missing native chapter cue');
    if (effect.kind === 'reward' && policy.reward === undefined) throw new Error('Missing native chapter reward owner');
    if (!['flag', 'phase', 'cue', 'reward'].includes(effect.kind)) throw new Error('Native chapter requires closed native effects');
  }
  // A wake is a declared fight (OF22c1, one zone from r12, FP16b); FORMAT-PRUNE FP53 retired the mixed population's wake shell
  if (policy.wake !== undefined && declared === undefined) throw new Error('A chapter wake needs its declared fight (FORMAT-PRUNE FP53)');
  const declaredWake = policy.wake === undefined || declared === undefined ? null : bindDeclaredWake(host, policy.wake.encounter, declared);
  const reward = policy.reward === undefined ? null : installNativeQuestChannels(host, policy.reward, { started: false, completed: false });
  const leadBody = host.players.get(books.lead.player); if (leadBody === undefined) throw new Error('Native chapter requires its player');
  const timeline = new ChapterClock(host.scope, director, rows, host.flags,
    { get day() { return host.dayClock ?? null; }, player: leadBody.position, reward: rows.reward ?? null, finish: 'assign' }, effect => {
      if (effect.kind === 'reward' && reward !== null) reward[effect.state] = true;
      else if (effect.kind === 'cue' && declaredWake !== null) declaredWake(effect.id, cues);
    }, restoring);
  timeline.lane.registerNative(host, policy.id);
  books.claim(Object.values(rows.actions).flatMap(effects => effects.flatMap(effect => effect.kind === 'flag' ? [effect.flag] : [])));
  /** J106: a chapter is each player's own: its clock over that player's book. The day and the reward stay the world's and the lead's. */
  const seats = new Map<string, { readonly clock: ChapterClock; readonly book: QuestBook; readonly scope: Scope }>();
  const seen: { phase: number; readonly night: number; set: () => Promise<void> } = { get phase() { return host.dayClock?.phase ?? 0; }, set phase(_ignored: number) { /* a player's chapter does not turn the room's day */ },
    get night() { return host.dayClock?.night ?? 0; }, set: () => Promise.resolve() };
  books.install(book => {
    const body = host.players.get(book.player); if (body === undefined) throw new Error('Native chapter requires its player');
    seats.get(book.player)?.scope.dispose();
    const scope = host.scope.child(`chapter:${book.player}`);
    const clock = new ChapterClock(scope, director, rows, book.flags, { get day() { return host.dayClock === undefined ? null : seen; }, player: body.position, reward: rows.reward ?? null, finish: 'assign' }, effect => {
      if (effect.kind === 'cue' && declaredWake !== null) declaredWake(effect.id, cues);
    }, books.restoring);
    seats.set(book.player, { clock, book, scope });
    book.part(`chapter:${policy.id}`, { read: () => clock.lane.snapshot(), write: saved => { clock.lane.restore(saved); }, restart: () => { if (!clock.lane.begun) clock.lane.begin(); } });
  });
  books.lead.part(`chapter:${policy.id}`, { read: () => timeline.lane.snapshot(), write: saved => { timeline.lane.restore(saved); }, restart: () => { if (!timeline.lane.begun) timeline.lane.begin(); } });
  return { clock: timeline.lane, fast: timeline.fast, update: (dt, step, quest) => {
    timeline.update(dt, step);
    for (const [player, seat] of seats) {
      if (!host.players.has(player)) { seat.scope.dispose(); seats.delete(player); continue; }
      seat.clock.update(dt, seat.book.quests.find(entry => entry.def.id === quest)?.current?.id);
    }
  } };
}
/** OF22c1: the declared fight behind a wake row: its wake cue summons it (a restore cue has nothing to do: the fight keeps its
 *  own continuation), its win files the row's death flag, and its body standing again clears it. */
function bindDeclaredWake(host: SimHost, input: unknown, declared: DeclaredWake): (cue: string, cues: ReadonlyMap<string, { readonly operation: string }>) => void {
  const row = parseWakeEncounter(input);
  // Codex HA18 r2: a fight that wakes on the very flag only its own win would raise (through this row) never wakes
  if (declared.own?.wake !== undefined && declared.own.won === undefined && declared.own.wake === row.deadFlag) throw new Error(`Encounter ${declared.encounter} wakes on ${row.deadFlag}, which only its own win raises`);
  if (declared.own?.won === undefined && declared.wonFlags?.has(row.deadFlag) === true) throw new Error(`The wake row's death flag ${row.deadFlag} is another fight's won flag`);
  if (declared.own?.won === undefined) {
    host.events.on('boss.attempt', ({ boss, outcome }) => { if (boss === declared.encounter && outcome === 'won') host.flags.set(row.deadFlag); }, host.scope);
    host.onStep(`${row.step}.declared`, () => {
      if (host.flags.has(row.deadFlag) && host.entities.get(declared.entity)?.alive === true) host.flags.clear(row.deadFlag);
    });
  }
  return (id, cues) => {
    const cue = cues.get(id); if (cue === undefined) throw new Error('Unknown native chapter cue');
    if (cue.operation === 'wake' && declared.own?.wake === undefined) declared.summon();
  };
}
