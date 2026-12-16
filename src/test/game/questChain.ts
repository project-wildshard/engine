// HOST-AUDIT HA19 (lane quest-chain): a zone's main quest chain, driven headless on its built product. The legs come from
// the product's own rows: the quest table's steps (what each step is done by), the interaction rows (what raises a flag
// and what it needs), the speakers (whose lines raise a flag), the guides, the kit's gates and the cable. There is no
// route between spots, so the driver places the player at each leg's spot, as a page's player would stand there; a
// talk is the page's own acts (`story:<flag>`, `<kind>.talked`) within the speaker's reach; the night a guide or a fight wants is a
// clock step; a flag nothing raises (the dawn after the fight) is time passing; a fight is a scripted weapon (god mode,
// blows on the boss's body), as the open-arena room tests drive one.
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
import { nativeGroundBossObservation } from '../../server/game/boss/native';

/** What a leg does to raise its flag. */
export type ChainLegKind = 'talk' | 'interact' | 'gate' | 'cable' | 'follow' | 'fight' | 'clock';
/** One leg of a chain: the quest step it serves, the flag it raises, and how. */
export interface ChainLeg { readonly step: string; readonly flag: string; readonly kind: ChainLegKind; readonly target: string }

const Cond = v.object({ all: v.optional(v.array(v.string())), none: v.optional(v.array(v.string())) });
type Cond = v.InferOutput<typeof Cond>;
/** The product rows a chain is planned from. */
export interface ChainSources {
  readonly quest: { readonly id: string; readonly startWhen?: Cond | undefined; readonly steps: readonly { readonly id: string; readonly done: Cond }[] };
  /** interaction rows: what each raises and needs */
  readonly rows: readonly { readonly id: string; readonly sets: readonly string[]; readonly needs?: readonly Cond[] | undefined }[];
  /** speakers, by every flag any of their lines raises */
  readonly speakers: readonly { readonly kind: string; readonly sets: readonly string[] }[];
  readonly guides: readonly { readonly id: string; readonly sets: readonly string[] }[];
  /** the kit's gates: a flag the world raises itself once its needs hold (a door's `open:<id>`) */
  readonly gates: readonly { readonly flag: string; readonly needs: readonly string[] }[];
  readonly cables: readonly string[];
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
    else if (gate !== undefined) { for (const f of gate.needs) obtain(f, step); leg('gate', gate.flag); }
    else if (speaker !== undefined) leg('talk', speaker.kind);
    else if (guide !== undefined) leg('follow', guide.id);
    else if (flag.startsWith('dead:')) leg('fight', flag.slice('dead:'.length));
    else if (flag.startsWith('used:') && src.cables.length === 1) leg('cable', src.cables[0] ?? '');
    else leg('clock', flag);
    visiting.delete(flag); planned.add(flag);
  };
  for (const f of src.quest.startWhen?.all ?? []) obtain(f, 'start');
  for (const step of src.quest.steps) for (const f of step.done.all ?? []) obtain(f, step.id);
  return legs;
}

const TableQuests = v.object({ quests: v.object({
  quests: v.array(v.object({ id: v.string(), startWhen: v.optional(Cond), steps: v.array(v.object({ id: v.string(), done: Cond })) })),
  guides: v.optional(v.array(v.object({ id: v.string(), done: v.object({ sets: v.array(v.string()) }) })), []),
  interactions: v.optional(v.array(v.object({ rows: v.array(v.unknown()) }))),
}) });
const KitRow = v.object({ id: v.string(), kind: v.string(), opensWhen: v.optional(Cond) });
const HostRows = v.object({ interactions: v.object({ rows: v.array(v.object({ id: v.string(), sets: v.array(v.string()), needs: v.optional(v.array(Cond)) })) }),
  observations: v.optional(v.array(v.object({ kind: v.string(), cable: v.optional(v.string()) })), []) });

/** The kit's door rows: the quest table's interactables (format 0.117), else the runtime document's. */
async function kitGates(product: ShardFolder, table: v.InferOutput<typeof TableQuests>): Promise<ChainSources['gates']> {
  const rows = table.quests.interactions?.[0]?.rows ?? (product.hasFile('quests/runtime.json')
    ? v.parse(v.object({ table: v.object({ rows: v.array(v.unknown()) }) }), JSON.parse(new TextDecoder().decode(await product.file('quests/runtime.json')))).table.rows : []);
  return rows.flatMap(raw => { const row = v.parse(KitRow, raw); return row.kind === 'door' && row.opensWhen !== undefined ? [{ flag: `open:${row.id}`, needs: row.opensWhen.all ?? [] }] : []; });
}

/** A product's main chain (its quest table's first quest) and the sources the driver reads it from, on a live world. */
export async function chainSources(product: ShardFolder, host: SimHost): Promise<ChainSources> {
  const table = v.parse(TableQuests, product.section('quests/quests')), quest = table.quests.quests[0];
  if (quest === undefined) throw new Error('The quest table has no quest');
  const hosted = v.parse(HostRows, product.shardfile.questHost);
  return { quest, rows: hosted.interactions.rows,
    speakers: questSpeakers(host).map(s => ({ kind: s.kind, sets: s.npc.dialogue.flatMap(line => line.sets ?? []) })),
    guides: table.quests.guides.map(g => ({ id: g.id, sets: g.done.sets })), gates: await kitGates(product, table),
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

const EYE = 1.68, NIGHT = 0.95;
/** Tick allowances per leg kind: a placed act lands in a tick or two, a ride or a walk takes its while. */
const LIMIT: Record<ChainLegKind, number> = { talk: 120, interact: 120, gate: 600, cable: 3600, follow: 7200, fight: 14_400, clock: 14_400 };

/**
 * Drive `legs` (default: the product's planned chain) on a live resident, leg by leg, and record each; `until` stops after
 * the named step's last leg. Throws ChainLegStuck where a leg cannot raise its flag.
 */
export async function driveQuestChain(live: NativeHeadlessResident, product: ShardFolder, options: { readonly until?: string; readonly legs?: readonly ChainLeg[] } = {}): Promise<ChainDrive> {
  const { host } = live, lead = leadPlayer(host), book = questBooks(host).lead, first = host.quests[0];
  if (first === undefined) throw new Error('The world runs no quest');
  const quest = first;
  const legs = options.legs ?? planChainLegs(await chainSources(product, host));
  const spots = new Map(nativeQuestSpots(host).map(s => [s.id, s]));
  const has = (flag: string): boolean => book.flags.has(flag);
  let acts: NetTickAct[] = [], seq = 1;
  const tick = (): void => { live.step([], undefined, acts.length === 0 ? undefined : new Map([[lead.id, acts]])); acts = []; };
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
      const speaker = questSpeakers(host).find(row => row.kind === leg.target); if (speaker === undefined) throw stuck('no such speaker');
      each = () => {
        place(speaker.at.x, ground(speaker.at.x, speaker.at.z), speaker.at.z);
        for (const flag of lineFor(speaker.npc, book.flags)?.sets ?? []) acts.push({ kind: 'interact', seq: seq++, id: `${STORY_ACT}${flag}` });
        acts.push({ kind: 'interact', seq: seq++, id: `${speaker.kind}${TALKED_ACT}` });
      };
    } else if (leg.kind === 'cable') {
      const s = spot('quest.cable'); let sent = false;
      each = () => { if (sent) return; place(s.x, s.y - EYE, s.z); acts.push({ kind: 'interact', seq: seq++, id: leg.target }); sent = true; };
    } else if (leg.kind === 'follow') each = follow(leg, stuck);
    else if (leg.kind === 'fight') each = fight(leg, stuck);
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
  /** God mode and blows on the body, as the trophy room test lands them; the player stands at the fight's step marker. */
  function fight(leg: ChainLeg, stuck: (why: string) => ChainLegStuck): () => void {
    const id = [...host.adapters.keys()].find(key => groundBrainOf(host, key) !== undefined); if (id === undefined) throw stuck('no ground fight on the world');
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
}

/** A built folder's world as a room seats its one player (the open-arena room tests' resident), and its product. */
export async function openChainWorld(directory: string): Promise<{ readonly live: NativeHeadlessResident; readonly product: ShardFolder }> {
  const product = await loadHeadlessFolder(directory), descriptor = outputDescriptor(product.shardfile);
  if (descriptor === undefined) throw new Error(`${directory} has no output descriptor`);
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const rapier = await loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm')));
  return { live: await createNativeHeadlessResident({ shard: product.shardfile, assets, rapier, product }, undefined, { room: true }), product };
}
