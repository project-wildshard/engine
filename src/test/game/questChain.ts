// HOST-AUDIT HA19 (lane quest-chain): a zone's main quest chain, driven headless on its built product. The legs come from
// the product's own rows: the quest table's steps (what each step is done by), the interaction rows (what raises a flag
// and what it needs), the speakers (whose lines raise a flag), the guides, the kit's gates and the cable. There is no
// route between spots, so the driver places the player at each leg's spot, as a page's player would stand there; a
// talk is the page's own acts (`story:<flag>`, `<kind>.talked`) within the speaker's reach; the night a guide or a fight wants is a
// clock step; a flag nothing raises (the dawn after the fight) is time passing; a fight is a scripted weapon (god mode,
// blows on the boss's body), as the open-arena room tests drive one. HOST-AUDIT HA19 (lane dw-quests-2): a composition
// whose interactables are an interaction source (a chest's `contents`, a door's `opensWhen`) and whose spots are its own
// spot table (plates, a barrel) plans from those too: two plates hold a door open under the composition's barrel and the
// player; a kill of a kind with no ground brain is blows on that body; the acquisition its guard frees is taken after it.
// HOST-AUDIT HA19 (lane nal-quests): a story run by its chapter view (no quest host) plans from that view too: its
// speakers stand at their figures' feet, a flag a taming's bond raises is a `tame` leg and a flag the carried prop's round
// raises is a `carry` leg. Both are the zone's own riding, so the caller hands the driver their pilots (a page's inputs).
// oxlint-disable-next-line import/no-nodejs-modules -- A built product and Rapier are shipped bytes on disk.
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import * as v from 'valibot';
import type { NetTickAct } from '@wildshard/engine/net/acts';
import { STORY_ACT, TALKED_ACT } from '@wildshard/engine/net/acts';
import { lineFor } from '@wildshard/engine/quest/core';
import { questBooks } from '@wildshard/engine/quest/players';
import { actRoutes } from '@wildshard/engine/sim/actRoutes';
import { leadPlayer } from '@wildshard/engine/sim/leadPlayer';
import type { ShardFolder } from '@wildshard/engine/game/shardfile/shardFolder';
import type { SimHost } from '../../server/engine/sim';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../../server/host/headlessRuntime';
import { loadHeadlessFolder } from '../../server/host/headlessFolder';
import { loadRapier } from '../../shared/engine/physics/rapier';
import { outputDescriptor } from '../../shared/game/shardfile/outputDescriptor';
import { nativeQuestLead, nativeQuestSpots } from '../../server/game/quest/nativeComposition';
import { questSpeakers } from '../../server/game/quest/spokenFlags';
import { groundBrainOf } from '../../server/game/boss/groundBrain';
import { readAssemblyInput } from '../../server/game/shardfile/nativeAssemblyInput';
import { tableQuestHosts } from '../../shared/game/quest/tableServer';
import { nativeGroundBossObservation } from '../../server/game/boss/native';
import { prepareServerChapters } from '../../server/game/quest/serverChapters';
import { productChapterView } from '../../shared/game/quest/tablePageParts';
import type { HeadlessCommand } from '../../shared/host/tickProtocol';
import type { NpcDialogueRow } from '@wildshard/format/npcs';

/** What a leg does to raise its flag. */
export type ChainLegKind = 'talk' | 'interact' | 'gate' | 'plates' | 'cable' | 'follow' | 'fight' | 'acquire' | 'finale' | 'tame' | 'carry' | 'clock';
/** One leg of a chain: the quest step it serves, the flag it raises, and how. */
export interface ChainLeg { readonly step: string; readonly flag: string; readonly kind: ChainLegKind; readonly target: string }

const Cond = v.object({ all: v.optional(v.array(v.string())), none: v.optional(v.array(v.string())) });
type Cond = v.InferOutput<typeof Cond>;
/** The product rows a chain is planned from. */
export interface ChainSources {
  readonly quest: { readonly id: string; readonly startWhen?: Cond | undefined; readonly steps: readonly { readonly id: string; readonly done: Cond }[] };
  /** interaction rows: what each raises and needs */
  readonly rows: readonly { readonly id: string; readonly sets: readonly string[]; readonly needs?: readonly Cond[] | undefined }[];
  /** speakers, by every flag any of their lines raises; a chapter view's stand at their figures' feet */
  readonly speakers: readonly { readonly kind: string; readonly sets: readonly string[]; readonly at?: { readonly x: number; readonly z: number }; readonly npc?: NpcDialogueRow }[];
  readonly guides: readonly { readonly id: string; readonly sets: readonly string[] }[];
  /** the kit's gates: a flag the world raises itself once its needs hold (a door's `open:<id>`) */
  readonly gates: readonly { readonly flag: string; readonly needs: readonly string[] }[];
  readonly cables: readonly string[];
  /** the composition's held acquisition, which a dead guard of `kind` frees (taken after that fight) */
  readonly acquisition?: { readonly id: string; readonly kind: string } | undefined;
  /** the composition's own spot table (plates, a barrel), its barrel's spot and the step that saves the barrel's body */
  readonly places?: readonly { readonly id: string; readonly x: number; readonly y: number; readonly z: number }[] | undefined;
  readonly barrel?: { readonly id: string; readonly step: string } | undefined;
  /** the reward's seen flag, raised once the player stands where the spot table's reward looks from */
  readonly finale?: { readonly flag: string; readonly x: number; readonly y: number; readonly z: number } | undefined;
  /** the flags a taming's bond raises (the chapters' saved bond rows) */
  readonly bonds?: readonly string[] | undefined;
  /** the carried prop's quest and the flags its round raises */
  readonly carried?: { readonly quest: string; readonly flags: readonly string[] } | undefined;
}

/**
 * The chain's legs in order: the start's flags, then each step's `done` flags, each after the flags its provider needs.
 * A flag nothing raises (a `seen:` at dawn) is a clock leg: time passes.
 */
export function planChainLegs(src: ChainSources): ChainLeg[] {
  const legs: ChainLeg[] = [], planned = new Set<string>(), visiting = new Set<string>();
  const obtain = (flag: string, step: string): void => {
    if (planned.has(flag)) return;
    if (visiting.has(flag)) throw new Error(`Quest chain flag ${flag} needs itself`);
    visiting.add(flag);
    const leg = (kind: ChainLegKind, target: string): void => { legs.push({ step, flag, kind, target }); };
    const row = src.rows.find(r => r.sets.includes(flag)), gate = src.gates.find(g => g.flag === flag);
    const speaker = src.speakers.find(s => s.sets.includes(flag)), guide = src.guides.find(g => g.sets.includes(flag));
    if (row !== undefined) { for (const need of row.needs ?? []) for (const f of need.all ?? []) obtain(f, step); leg('interact', row.id); }
    else if (gate !== undefined && gate.needs.length > 0 && gate.needs.every(f => f.startsWith('plate:'))) leg('plates', gate.flag);
    else if (gate !== undefined) { for (const f of gate.needs) obtain(f, step); leg('gate', gate.flag); }
    else if (speaker !== undefined) leg('talk', speaker.kind);
    else if (guide !== undefined) leg('follow', guide.id);
    else if (flag.startsWith('dead:')) {
      leg('fight', flag.slice('dead:'.length));
      const held = src.acquisition;
      if (held?.kind === flag.slice('dead:'.length)) legs.push({ step, flag: `held:${held.id}`, kind: 'acquire', target: held.id });
    }
    else if (flag.startsWith('used:') && src.cables.length === 1) leg('cable', src.cables[0] ?? '');
    else if (flag === src.finale?.flag) leg('finale', 'reward');
    else if (src.bonds?.includes(flag) === true) leg('tame', flag);
    else if (src.carried?.flags.includes(flag) === true) leg('carry', src.carried.quest);
    else leg('clock', flag);
    visiting.delete(flag); planned.add(flag);
  };
  for (const f of src.quest.startWhen?.all ?? []) obtain(f, 'start');
  for (const step of src.quest.steps) for (const f of step.done.all ?? []) obtain(f, step.id);
  return legs;
}

const TableQuests = v.object({ quests: v.object({
  quests: v.array(v.object({ id: v.string(), completeFlag: v.optional(v.string()), startWhen: v.optional(Cond), steps: v.array(v.object({ id: v.string(), done: Cond })) })),
  guides: v.optional(v.array(v.object({ id: v.string(), done: v.object({ sets: v.array(v.string()) }) })), []),
  interactions: v.optional(v.array(v.object({ rows: v.array(v.unknown()) }))),
}) });
const KitRow = v.object({ id: v.string(), kind: v.string(), opensWhen: v.optional(Cond) });
const HostRows = v.object({ interactions: v.object({ rows: v.array(v.object({ id: v.string(), sets: v.array(v.string()), needs: v.optional(v.array(Cond)) })) }),
  observations: v.optional(v.array(v.object({ kind: v.string(), cable: v.optional(v.string()) })), []) });

/** The kit's door rows: the quest table's interactables (format 0.117; 0.120 deletes the runtime document). */
function kitGates(table: v.InferOutput<typeof TableQuests>): ChainSources['gates'] {
  const rows = table.quests.interactions?.[0]?.rows ?? [];
  return rows.flatMap(raw => { const row = v.parse(KitRow, raw); return row.kind === 'door' && row.opensWhen !== undefined ? [{ flag: `open:${row.id}`, needs: row.opensWhen.all ?? [] }] : []; });
}

type Read = Parameters<typeof readAssemblyInput>[1];
const SourceRows = v.object({ rows: v.array(v.object({ id: v.string(), kind: v.string(), contents: v.optional(v.array(v.object({ flag: v.optional(v.string()) }))),
  opensWhen: v.optional(Cond) })) });
const Frame = v.object({ step: v.string(), props: v.optional(v.object({ barrel: v.object({ id: v.string() }) })),
  acquisition: v.optional(v.object({ id: v.string(), kind: v.string() })), reward: v.optional(v.object({ seen: v.string() })) });
const XYZ = v.object({ x: v.number(), y: v.number(), z: v.number() });
const Places = v.object({ rows: v.array(v.object({ id: v.string(), x: v.number(), y: v.number(), z: v.number() })), reward: v.optional(XYZ) });
/** HOST-AUDIT HA19 (lane gaps): an older product's `server/quest` section. The format's quest-kinds delete unregisters it,
 *  so it is read by name, untyped; undefined when the product has none (an on build). */
export function legacyServerQuest(product: Pick<ShardFolder, 'has' | 'section'>): { readonly hosts: readonly Readonly<Record<string, unknown>>[] } | undefined {
  const name: string = 'server/quest';
  const has = product.has as (section: string) => boolean, read = product.section as (section: string) => unknown;
  return has.call(product, name) ? read.call(product, name) as { readonly hosts: readonly Readonly<Record<string, unknown>>[] } : undefined;
}
/** The quest family's composition row: the `server/quest` section's, else the one the quest table's frame stands. */
function compositionRow(product: ShardFolder): { readonly table?: Read; readonly rows: Read; readonly spots: Read; readonly readSpots?: boolean } | undefined {
  const hosts = legacyServerQuest(product)?.hosts ?? (product.has('quests/quests') ? tableQuestHosts(product.section('quests/quests')) ?? [] : []);
  return hosts.find(row => row['host'] === 'quest.composition') as ReturnType<typeof compositionRow>;
}
/** HOST-AUDIT HA19 (lane dw-quests-2): what a composition's own reads add: an interaction source's chest contents (raised
 *  by opening it) and doors, its spot table and barrel, and its held acquisition. */
async function compositionSources(product: ShardFolder): Promise<Pick<ChainSources, 'gates' | 'acquisition' | 'places' | 'barrel' | 'finale'> & { readonly contents: ReadonlyMap<string, readonly string[]> }> {
  const row = compositionRow(product);
  if (row === undefined) return { gates: [], contents: new Map() };
  const source = row.table === undefined ? undefined : v.safeParse(SourceRows, await readAssemblyInput(product, row.table));
  const rows = source?.success === true ? source.output.rows : [];
  const frame = v.parse(Frame, await readAssemblyInput(product, row.rows));
  const table = row.readSpots === true ? v.parse(Places, await readAssemblyInput(product, row.spots)) : undefined, places = table?.rows;
  const finale = frame.reward === undefined || table?.reward === undefined ? undefined : { flag: frame.reward.seen, x: table.reward.x, y: table.reward.y, z: table.reward.z };
  return { contents: new Map(rows.map(r => [r.id, (r.contents ?? []).flatMap(c => c.flag === undefined ? [] : [c.flag])])),
    gates: rows.flatMap(r => r.kind === 'door' && r.opensWhen !== undefined ? [{ flag: `open:${r.id}`, needs: r.opensWhen.all ?? [] }] : []),
    acquisition: frame.acquisition, places, finale, barrel: frame.props === undefined ? undefined : { id: frame.props.barrel.id, step: frame.step } };
}

const NO_HOST = { interactions: { rows: [] } };
const ChapterView = v.object({ npcs: v.record(v.string(), v.unknown()), figures: v.optional(v.object({ figures: v.optional(v.record(v.string(), v.object({ row: v.object({ feet: v.tuple([v.number(), v.number(), v.number()]) }) }))) })) });
const ChapterTalks = v.object({ talks: v.array(v.object({ id: v.string(), figure: v.optional(v.string()) })) });
const Carried = v.object({ quest: v.string(), events: v.array(v.object({ effects: v.array(v.object({ kind: v.string(), flag: v.optional(v.string()) })) })) });
const Bond = v.object({ bond: v.optional(v.object({ flags: v.array(v.object({ flag: v.string() })) })) });
/** HOST-AUDIT HA19 (lane nal-quests): a chapter view's speakers (at their figures' feet), the flags its taming bond raises
 *  and the flags its carried round raises; nothing where the product has no chapter view. */
async function chapterSources(product: ShardFolder): Promise<Required<Pick<ChainSources, 'speakers'>> & Pick<ChainSources, 'bonds' | 'carried'>> {
  const parts = await productChapterView(product);
  if (parts === undefined) return { speakers: [] };
  const view = v.parse(ChapterView, parts.content), story = v.parse(ChapterTalks, parts.story), carried = v.parse(Carried, parts.carried);
  const saved = product.hasFile('quests/persistence.json') ? v.parse(Bond, await product.json<unknown>('quests/persistence.json')) : {};
  const speakers = story.talks.flatMap(talk => {
    const npc = parts.content.npcs[talk.id], feet = view.figures?.figures?.[talk.figure ?? talk.id]?.row.feet;
    return npc === undefined || feet === undefined ? [] : [{ kind: talk.id, sets: npc.dialogue.flatMap(line => line.sets ?? []), at: { x: feet[0], z: feet[2] }, npc }];
  });
  return { speakers, bonds: saved.bond?.flags.map(row => row.flag), carried: { quest: carried.quest,
    flags: carried.events.flatMap(row => row.effects.flatMap(effect => effect.kind === 'flag' && effect.flag !== undefined ? [effect.flag] : [])) } };
}

/** A product's main chain (its quest table's first quest) and the sources the driver reads it from, on a live world. */
export async function chainSources(product: ShardFolder, host: SimHost): Promise<ChainSources> {
  const table = v.parse(TableQuests, product.section('quests/quests')), quest = table.quests.quests[0];
  if (quest === undefined) throw new Error('The quest table has no quest');
  const hosted = v.parse(HostRows, product.shardfile.questHost ?? NO_HOST), own = await compositionSources(product), chapters = await chapterSources(product);
  const kit = kitGates(table), gates = [...kit, ...own.gates.filter(g => !kit.some(k => k.flag === g.flag))];
  return { quest, rows: hosted.interactions.rows.map(r => ({ ...r, sets: [...r.sets, ...own.contents.get(r.id) ?? []] })),
    acquisition: own.acquisition, places: own.places, barrel: own.barrel, finale: own.finale, bonds: chapters.bonds, carried: chapters.carried,
    speakers: [...questSpeakers(host).map(s => ({ kind: s.kind, sets: s.npc.dialogue.flatMap(line => line.sets ?? []) })), ...chapters.speakers],
    guides: table.quests.guides.map(g => ({ id: g.id, sets: g.done.sets })), gates,
    cables: hosted.observations.flatMap(o => o.kind === 'cable' && o.cable !== undefined ? [o.cable] : []) };
}

/** What the chain stood at when a leg's flag went up. */
export interface ChainRecord { readonly leg: ChainLeg; readonly tick: number; readonly current: string | null; readonly complete: boolean; readonly flags: readonly string[] }
export interface ChainDrive { readonly legs: readonly ChainLeg[]; readonly records: ChainRecord[]; readonly complete: boolean }
/** A leg that never raised its flag: where and why. */
export class ChainLegStuck extends Error {
  readonly leg: ChainLeg; readonly tick: number;
  constructor(leg: ChainLeg, tick: number, why: string) { super(`Quest chain stuck at ${leg.step}/${leg.kind} ${leg.target} (${leg.flag}) on tick ${String(tick)}: ${why}`); this.leg = leg; this.tick = tick; }
}

/** The chain's quest as the driver records it: the world's first quest, or (a chapter view's story, which runs on each
 *  player's book) the table's first quest read from the lead's flags: its first step not done, complete on its flag. */
function questProgress(host: SimHost, product: ShardFolder, flags: { has(flag: string): boolean }): { readonly current: { readonly id: string } | null; readonly isComplete: boolean } {
  const first = host.quests[0];
  if (first !== undefined) return first;
  const row = v.parse(TableQuests, product.section('quests/quests')).quests.quests[0];
  if (row?.completeFlag === undefined || productChapterViewSync(product) === false) throw new Error('The world runs no quest');
  const done = (cond: Cond): boolean => (cond.all ?? []).every(f => flags.has(f)) && (cond.none ?? []).every(f => !flags.has(f));
  const complete = row.completeFlag;
  return { get current() { const step = row.steps.find(s => !done(s.done)); return step === undefined ? null : { id: step.id }; }, get isComplete() { return flags.has(complete); } };
}
/** Whether a product's story is a chapter view (its content file or the table's view row). */
function productChapterViewSync(product: ShardFolder): boolean {
  return (product.has('quests/quests') && ((product.section('quests/quests') as { readonly quests?: { readonly chapterViews?: readonly unknown[] } }).quests?.chapterViews?.length ?? 0) > 0);
}

const EYE = 1.68, NIGHT = 0.95;
/** Tick allowances per leg kind: a placed act lands in a tick or two, a ride or a walk takes its while. */
const LIMIT: Record<ChainLegKind, number> = { talk: 120, interact: 120, gate: 600, plates: 600, cable: 3600, follow: 7200, fight: 14_400, acquire: 120, finale: 3600, tame: 7200, carry: 7200, clock: 14_400 };
/** A barrel's half height, so a barrel stood on a plate rests on it. */
const BARREL_LIFT = 0.5;

/**
 * Drive `legs` (default: the product's planned chain) on a live resident, leg by leg, and record each; `until` stops after
 * the named step's last leg. Throws ChainLegStuck where a leg cannot raise its flag.
 */
/** HOST-AUDIT HA19 (lane nal-quests): a zone's own inputs for the legs it rides: a tame (to the bond) and a carry (the
 *  carried prop's round, from wherever the bond left the player). Each yields one tick's commands at a time. */
export type ChainPilots = Partial<Record<'tame' | 'carry', (host: SimHost) => Iterator<readonly HeadlessCommand[]>>>;
export async function driveQuestChain(live: NativeHeadlessResident, product: ShardFolder, options: { readonly until?: string; readonly legs?: readonly ChainLeg[]; readonly pilots?: ChainPilots } = {}): Promise<ChainDrive> {
  const { host } = live, lead = leadPlayer(host), book = questBooks(host).lead;
  const sources = await chainSources(product, host), legs = options.legs ?? planChainLegs(sources);
  const quest = questProgress(host, product, book.flags);
  const spots = new Map(nativeQuestSpots(host).map(s => [s.id, s]));
  // a held acquisition is no flag: the composition's saved `iron` role turns once the hand holds it
  const held = (): unknown => (host.adapters.get(sources.barrel?.step ?? '')?.snapshot() as Record<string, unknown> | undefined)?.['iron'];
  const unheld = JSON.stringify(held());
  const has = (flag: string): boolean => flag.startsWith('held:') ? JSON.stringify(held()) !== unheld : book.flags.has(flag) || host.flags.has(flag);
  let acts: NetTickAct[] = [], seq = 1, commands: readonly HeadlessCommand[] = [];
  const tick = (): void => { live.step(commands, undefined, acts.length === 0 ? undefined : new Map([[lead.id, acts]])); acts = []; commands = []; };
  const place = (x: number, y: number, z: number): void => { lead.resetPose({ x, y, z }, 0); lead.velocity.set(0, 0, 0); };
  const ground = (x: number, z: number): number => host.groundHeightAt(x, z) + 0.05;
  const records: ChainRecord[] = [];
  for (const leg of legs) {
    if (!has(leg.flag)) await runLeg(leg);
    records.push({ leg, tick: host.state.tick, current: quest.current?.id ?? null, complete: quest.isComplete, flags: [...book.flags.all].sort() });
    if (options.until !== undefined && leg === legs.findLast(l => l.step === options.until)) break;
  }
  return { legs, records, complete: quest.isComplete };

  async function runLeg(leg: ChainLeg): Promise<void> {
    const stuck = (why: string): ChainLegStuck => new ChainLegStuck(leg, host.state.tick, why);
    // a row the page's own program answers (a lantern) stands at the composition's signal of the same name
    const spot = (id: string) => { const s = spots.get(id) ?? spots.get(`signal.${id.slice(id.indexOf('.') + 1)}`); if (s === undefined) throw stuck(`no spot ${id} on the live world`); return s; };
    let each: () => void = () => { /* nothing between ticks */ };
    if (leg.kind === 'interact') {
      const s = spot(leg.target);
      each = () => { place(s.x, s.y - EYE, s.z); acts.push({ kind: 'interact', seq: seq++, id: leg.target }); };
    } else if (leg.kind === 'talk') {
      // a chapter speaker's talk opens on the page, which sends only what its reading raised (`story`)
      const hosted = questSpeakers(host).find(row => row.kind === leg.target), chapter = sources.speakers.find(row => row.kind === leg.target);
      const speaker = hosted ?? (chapter?.at === undefined || chapter.npc === undefined ? undefined : { kind: chapter.kind, at: chapter.at, npc: chapter.npc });
      if (speaker === undefined) throw stuck('no such speaker');
      each = () => {
        place(speaker.at.x, ground(speaker.at.x, speaker.at.z), speaker.at.z);
        for (const flag of lineFor(speaker.npc, book.flags)?.sets ?? []) acts.push({ kind: 'interact', seq: seq++, id: `${STORY_ACT}${flag}` });
        if (hosted !== undefined) acts.push({ kind: 'interact', seq: seq++, id: `${speaker.kind}${TALKED_ACT}` });
      };
    } else if (leg.kind === 'tame' || leg.kind === 'carry') {
      const pilot = options.pilots?.[leg.kind]?.(host); if (pilot === undefined) throw stuck(`no ${leg.kind} pilot`);
      each = () => { const next = pilot.next(); if (next.done === true) throw stuck(`the ${leg.kind} pilot ended`); commands = next.value; };
    } else if (leg.kind === 'cable') {
      const s = spot('quest.cable'); let sent = false;
      each = () => { if (sent) return; place(s.x, s.y - EYE, s.z); acts.push({ kind: 'interact', seq: seq++, id: leg.target }); sent = true; };
    } else if (leg.kind === 'follow') each = follow(leg, stuck);
    else if (leg.kind === 'fight') each = fight(leg, stuck);
    else if (leg.kind === 'plates') each = plates(leg, stuck);
    else if (leg.kind === 'finale') {
      const at = sources.finale; if (at === undefined) throw stuck('no reward spot');
      each = () => { place(at.x, ground(at.x, at.z), at.z); };
    } else if (leg.kind === 'acquire') {
      const s = spot(leg.target);
      each = () => { place(s.x, s.y - EYE, s.z); acts.push({ kind: 'interact', seq: seq++, id: leg.target }); };
    }
    for (let n = 0; n < LIMIT[leg.kind]; n++) {
      each(); tick();
      if (has(leg.flag)) return;
    }
    throw stuck(`flag not raised in ${String(LIMIT[leg.kind])} ticks; quest at ${quest.current?.id ?? 'none'}`);
  }
  /** A lone player's clock pick, as a page's Developer time does (the `day` act), or the clock itself. */
  function day(phase: number): void { const route = actRoutes(host).day; if (route !== undefined) route(phase); else if (host.dayClock !== undefined) host.dayClock.phase = phase; }
  /** At night where the guide walks by night, stand at the bend the server's lead waits at, as a follower keeps up. */
  function follow(leg: ChainLeg, stuck: (why: string) => ChainLegStuck): () => void {
    const table = v.parse(v.object({ quests: v.object({ guides: v.array(v.object({ id: v.string(), when: v.optional(v.object({ world: v.optional(v.object({ night: v.optional(v.boolean()) })) })) })) }) }), product.section('quests/quests'));
    const night = table.quests.guides.find(g => g.id === leg.target)?.when?.world?.night === true, guide = nativeQuestLead(host);
    if (guide === undefined) throw stuck('the world runs no server lead');
    return () => {
      if (night && (host.dayClock?.night ?? 1) < 1) day(NIGHT);
      const bend = guide.path[Math.min(guide.bend, guide.path.length - 1)];
      if (bend !== undefined) place(bend[0], ground(bend[0], bend[1]), bend[1]);
    };
  }
  /** HOST-AUDIT HA19 (lane dw-quests-2): a door its plates open: the composition's barrel on the first, the player on the
   *  second, as a page's player rolls the barrel on and stands on the other. */
  function plates(leg: ChainLeg, stuck: (why: string) => ChainLegStuck): () => void {
    const ids = sources.gates.find(g => g.flag === leg.flag)?.needs.map(f => f.slice('plate:'.length)) ?? [];
    const at = ids.map(id => sources.places?.find(p => p.id === id) ?? (() => { throw stuck(`no plate ${id} in the spot table`); })());
    const [first, second] = at; if (first === undefined || second === undefined || at.length > 2 || sources.barrel === undefined) throw stuck('a barrel and one player hold at most two plates');
    const saved = v.safeParse(v.object({ barrel: v.object({ handle: v.number() }) }), host.adapters.get(sources.barrel.step)?.snapshot());
    if (!saved.success) throw stuck('the composition saves no barrel body');
    const body = host.physics.world.getRigidBody(saved.output.barrel.handle);
    return () => {
      body.setTranslation({ x: first.x, y: first.y + BARREL_LIFT, z: first.z }, true); body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      place(second.x, second.y + 0.05, second.z);
    };
  }
  /** God mode and blows on the body, as the trophy room test lands them; the player stands at the fight's step marker. A kind
   *  no ground brain runs (lane dw-quests-2) is blows on its own body, the player beside it. */
  function fight(leg: ChainLeg, stuck: (why: string) => ChainLegStuck): () => void {
    const id = [...host.adapters.keys()].find(key => groundBrainOf(host, key) !== undefined);
    if (id === undefined) return blows(leg, stuck);
    const table = v.parse(v.object({ quests: v.object({ quests: v.array(v.object({ steps: v.array(v.object({ id: v.string(), markers: v.optional(v.array(v.object({ at: v.object({ x: v.number(), z: v.number() }) }))) })) })) }) }), product.section('quests/quests'));
    const at = table.quests.quests[0]?.steps.find(s => s.id === leg.step)?.markers?.[0]?.at; if (at === undefined) throw stuck('the fight step has no marker');
    host.combat.playerRules(host.scope, { bossGod: true }); actRoutes(host).god = true;
    return () => {
      if ((host.dayClock?.night ?? 1) < 1) day(NIGHT);
      place(at.x, ground(at.x, at.z + 2), at.z + 2);
      const seen = nativeGroundBossObservation(host, id), body = seen?.fight.body === null || seen === undefined ? undefined : host.entities.get(seen.fight.body);
      if (body === undefined || !body.alive || seen?.boss.state !== 'fight') return;
      host.combat.hit({ source: lead.health, sourceTags: ['actor.player'], target: body.combatActor(), amount: 200, point: body.position.clone(), dir: new Vector3(0, 0, 1) });
    };
  }
  function blows(leg: ChainLeg, stuck: (why: string) => ChainLegStuck): () => void {
    host.combat.playerRules(host.scope, { bossGod: true }); actRoutes(host).god = true;
    let n = 0;
    return () => {
      const body = [...host.entities.values()].find(row => row.kind === leg.target && row.alive);
      if (body === undefined) { if (n++ > LIMIT.fight - 2) throw stuck(`no live ${leg.target}`); return; }
      place(body.position.x + 1.2, ground(body.position.x + 1.2, body.position.z), body.position.z);
      if (n++ % 10 === 0) host.combat.hit({ source: lead.health, sourceTags: ['actor.player'], target: body.combatActor(), amount: 200, point: body.position.clone(), dir: new Vector3(0, 0, 1) });
    };
  }
}

/** A built folder's world as a room seats its one player (the open-arena room tests' resident), and its product. */
export async function openChainWorld(directory: string): Promise<{ readonly live: NativeHeadlessResident; readonly product: ShardFolder }> {
  const product = await loadHeadlessFolder(directory), descriptor = outputDescriptor(product.shardfile);
  if (descriptor === undefined) throw new Error(`${directory} has no output descriptor`);
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const rapier = await loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm')));
  // HOST-AUDIT HA19 (lane nal-quests): a world whose story is its chapter view runs its chapters as a room does (cellWorld)
  const chapters = await prepareServerChapters(product, product.shardfile);
  return { live: await createNativeHeadlessResident({ shard: product.shardfile, assets, rapier, product }, undefined,
    { room: true, ...(chapters === undefined ? {} : { install: (host: SimHost): void => { chapters(host, () => undefined); } }) }), product };
}
