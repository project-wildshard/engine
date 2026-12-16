/**
 * HOST-AUDIT HA18 (spawn-script elites): an elite whose fight was an admitted spawn-script guest (a camp shard's
 * `actors/elites` fights) run by an in-step encounter brain (format 0.116 `elite`, 0.118 `script`) in the guest's place. The fight's
 * SpawnScript keeps the body, its move runners, the strike runner, the cues and the save; EliteCore keeps the lair,
 * rule, leash, phase two and record; the module keeps the law. The guest's calls are the brain's entries: `begin` its
 * start, `act` a forced move (`arg` the signal), `update` its tick (`dt` the seconds since its last call; `flag` 1
 * engaged, 2 leashing, 4 phase two). The frame is the guest's own reads; the reads format 0.116 has no name for ride
 * format 0.118's `script` piece names (`SCRIPT_FRAME`, `script.*`). One law may answer
 * several bindings (the Imperial Bull's main and two rivals): the caller is `script.self`. Its draws are the guest's
 * own stream (each binding's), in program order. Its memory is the guest's state slots by name
 * (`<prefix>.<slot>`), so an old save's slots are its memory. Its verbs come back as the guest's commands, in order:
 * - `steer` [yaw, speed, turn]: the steer move's three fields and the move;
 * - `place` [x, z]: the relocate move's two fields and the move, facing the target;
 * - `hidden` [1 or 0], `look` [weight] (its look height 0), `cancel` (the guest's stop);
 * - the views: `strike` [index into the brain's strikes] at the target; the acts `rise` [x, z] (the caller's own spawn at
 *   x, z), `release` (its `scripted` field 0), `rally` [yaw, call] (the `callYaw` and `call` channels), `height` [h] (its
 *   look height); every other view is the guest's cue of its name.
 */
import { BRAIN_VERBS, type BRAIN_ENTRIES, type Brain } from '@wildshard/format/encounterBrain';
import type { ScriptCommand } from '@wildshard/format/scriptAbiIds';
import type { SpawnScriptRows } from '@wildshard/format/spawnScripts';
import type { BrainProgram } from '@wildshard/engine/ai/encounterBrain';
import type { SimHost } from '@wildshard/engine/sim';
import type { Rng } from '@wildshard/format/seededRng';
import type { DecisionBrain, DecisionBrainCall } from '@wildshard/engine/script/decision';

/** A spawn-script elite's brain: its row and its program (a test's reference, or the module the product names). */
export interface ScriptEliteBrainLoan { readonly brain: Brain; readonly program: BrainProgram }
const loans = new Map<string, (host: SimHost) => ScriptEliteBrainLoan>();
/** Lend the elite `id` its brain (a test's law, stood on the fight's host); the unlend. */
export function lendScriptEliteBrain(id: string, loan: (host: SimHost) => ScriptEliteBrainLoan): () => void {
  if (loans.has(id)) throw new Error(`Elite ${id} already has a lent brain`);
  loans.set(id, loan);
  return () => { loans.delete(id); };
}
/** The brain the elite `id` fights by, if one is lent. */
export function scriptEliteBrainLoan(id: string, host: SimHost): ScriptEliteBrainLoan | undefined { return loans.get(id)?.(host); }

/** The view every spawn-script elite's brain names: a strike at the target (its other views are its cues and acts). */
export const SCRIPT_ELITE_VIEWS = ['strike'] as const;
/** The guest's acts beyond strikes and cues a brain may name as views (the Imperial Bull's). */
export const SCRIPT_ELITE_ACTS = ['rise', 'release', 'rally', 'height'] as const;
/** The guest's reads the frame had no names for: format 0.118's `script` piece names them (`script.<key>`). */
export const SCRIPT_FRAME = { strikeTime: 'script.strikeTime', seed: 'script.seed', lastHit: 'script.lastHit', targetYaw: 'script.targetYaw', self: 'script.self',
  target: 'script.target', distance: 'script.distance', clock: 'script.clock', call: 'script.call', callYaw: 'script.callYaw', dusk: 'script.dusk',
  night: 'script.night' } as const;
/** The guest's reads the frame carries (format `scriptAbiIds` read ops). */
const READ = { x: 1, z: 3, yaw: 4, hpShare: 5, alive: 6, field: 7, distance: 8, nearestPlayer: 9, random: 12, strikeState: 16, spawnGroupAlive: 18 } as const;
const OP = { move: 1, strike: 2, stop: 3, field: 4, spawn: 5, cue: 12, channel: 13 } as const;
const ENTRY = { start: 1, tick: 2, signal: 13 } as const;

/** The guest's rows a brain's verbs name, by id: fields, moves, strikes, cues (each 1-based, as the guest's commands). */
function catalogue(rows: SpawnScriptRows): { readonly field: (id: string) => number; readonly move: (id: string) => number; readonly strike: (id: string) => number; readonly cue: (id: string) => number } {
  const find = (list: readonly string[], kind: string) => (id: string): number => {
    const at = list.indexOf(id);
    if (at === -1) throw new Error(`A spawn-script elite's brain names no ${kind} ${id}`);
    return at + 1;
  };
  return { field: find(rows.fields.map(row => row.id), 'field'), move: find(rows.moves.map(row => row.id), 'move'),
    strike: find((rows.strikes ?? []).map(row => row.id), 'strike'), cue: find([...rows.cues], 'cue') };
}

/** The brain in the guest's place: its calls by the guest's events and tick, its verbs back as the guest's commands. */
export function scriptEliteBrain(loan: ScriptEliteBrainLoan, rows: SpawnScriptRows): DecisionBrain {
  const { brain, program } = loan, ids = catalogue(rows), V = BRAIN_VERBS;
  if (brain.elite !== true || !SCRIPT_ELITE_VIEWS.every(name => brain.views.includes(name))) throw new Error('A spawn-script elite\'s brain is an elite one with its views');
  if (brain.script?.bank !== 'guest') throw new Error('A spawn-script elite\'s brain reads its guest and draws its stream (`script.bank` guest)');
  const prefix = brain.memory[0]?.field.split('.')[0] ?? '';
  const slotOf = (field: string): string => field.slice(prefix.length + 1);
  for (const slot of rows.script.state) if (!brain.memory.some(row => slotOf(row.field) === slot.name)) throw new Error(`A spawn-script elite's brain keeps no memory for its slot ${slot.name}`);
  const F = { heading: ids.field('heading'), speed: ids.field('speed'), turn: ids.field('turn'), x: ids.field('x'), z: ids.field('z'), hidden: ids.field('hidden'),
    lookHeight: ids.field('lookHeight'), lookWeight: ids.field('lookWeight'), engaged: ids.field('engaged'), leashing: ids.field('leashing'), phase2: ids.field('phase2'),
    strikeTime: ids.field('strikeTime'), seed: ids.field('seed'), lastHit: ids.field('lastHit') };
  const M = { steer: ids.move('steer'), relocate: ids.move('relocate') };
  // the Bull's reads and acts (each 0 when the program has no such row)
  const optional = (list: readonly string[], id: string): number => list.indexOf(id) + 1, fieldIds = rows.fields.map(row => row.id);
  const B = { call: optional(fieldIds, 'call'), callYaw: optional(fieldIds, 'callYaw'), clock: optional(fieldIds, 'clock'), dusk: optional(fieldIds, 'dusk'),
    night: optional(fieldIds, 'night'), scripted: optional(fieldIds, 'scripted'), channelCall: optional(rows.channels, 'call'), channelYaw: optional(rows.channels, 'callYaw') };
  /** the caller's own spawn: the one whose site is its slot */
  const ownSpawn = (self: number): number => {
    const slot = rows.slots.find(row => row.handle === self)?.id, at = rows.spawns.findIndex(row => rows.sites.find(site => site.id === row.site)?.slot === slot);
    if (at === -1) throw new Error(`A spawn-script elite's body ${String(self)} has no spawn of its own`);
    return at + 1;
  };
  const acts: readonly string[] = SCRIPT_ELITE_ACTS;
  const strikes = brain.strikes.map(name => ids.strike(name)), strike = brain.views.indexOf('strike');
  const cues = brain.views.map(name => name === 'strike' || acts.includes(name) ? 0 : ids.cue(name));
  const act = (name: string): number => brain.views.indexOf(name);
  return { decide: (call: DecisionBrainCall) => {
    const { self, read } = call, commands: ScriptCommand[] = [];
    const memory: Record<string, number> = {};
    for (const row of brain.memory) { const value = call.slots[slotOf(row.field)]; memory[row.field] = typeof value === 'boolean' ? Number(value) : value ?? row.initial; }
    const field = (id: number): number => read(READ.field, self, id), maybe = (id: number): number => id === 0 ? 0 : field(id);
    // the guest asks for its target first (the read observes it), as every elite guest does
    const P = read(READ.nearestPlayer, self, 0), draws = { next: () => read(READ.random, 0, 0), ground: call.ground, guest: call.stream } as unknown as Rng;
    const frame = (arg: number, dt: number): Record<string, number> => {
      const x = read(READ.x, self, 0), z = read(READ.z, self, 0), px = read(READ.x, P, 0), pz = read(READ.z, P, 0);
      const S = SCRIPT_FRAME;
      return { ...memory, arg, flag: (field(F.engaged) > 0 ? 1 : 0) + (field(F.leashing) > 0 ? 2 : 0) + (field(F.phase2) > 0 ? 4 : 0), dt, stage: 0,
        present: 1, bodyX: x, bodyZ: z, bodyYaw: read(READ.yaw, self, 0), hp: read(READ.hpShare, self, 0), alive: read(READ.alive, self, 0),
        hidden: field(F.hidden), attackPhase: read(READ.strikeState, self, 0), playerX: px, playerZ: pz, addsAlive: read(READ.spawnGroupAlive, rows.spawns.length + 1, 0),
        [S.strikeTime]: field(F.strikeTime), [S.seed]: field(F.seed), [S.lastHit]: field(F.lastHit), [S.targetYaw]: read(READ.yaw, P, 0), [S.self]: self, [S.target]: P,
        [S.distance]: P === 0 ? 0 : read(READ.distance, self, P), [S.clock]: maybe(B.clock), [S.call]: maybe(B.call), [S.callYaw]: maybe(B.callYaw),
        [S.dusk]: maybe(B.dusk), [S.night]: maybe(B.night) };
    };
    const run = (entry: keyof typeof BRAIN_ENTRIES, arg: number, dt: number): void => {
      const { values, accept } = program.prepare(entry, frame(arg, dt), draws);
      accept();
      for (const row of brain.memory) { const value = values[row.field]; if (value !== undefined) memory[row.field] = value; }
      for (let i = 0; i < brain.verbs; i++) {
        const verb = values[`verb.${String(i)}`] ?? 0;
        if (verb === 0) break;
        const [a = 0, b = 0, c = 0] = [1, 2, 3].map(n => values[`verb.${String(i)}.${String(n)}`]);
        const put = (id: number, n: number): void => { commands.push([OP.field, self, id, n, 0]); };
        if (verb === V.steer) { put(F.heading, a); put(F.speed, b); put(F.turn, c); commands.push([OP.move, self, M.steer, 0, 0]); }
        else if (verb === V.place) { put(F.x, a); put(F.z, b); commands.push([OP.move, self, M.relocate, P, 0]); }
        else if (verb === V.hidden) put(F.hidden, a);
        else if (verb === V.look) { put(F.lookHeight, 0); put(F.lookWeight, a); }
        else if (verb === V.cancel) commands.push([OP.stop, self, 0, 0, 0]);
        else if (verb === V.view && a === strike) commands.push([OP.strike, self, strikes[c] ?? -1, P, 0]);
        else if (verb === V.view && a === act('rise')) { put(F.x, b); put(F.z, c); commands.push([OP.spawn, 0, ownSpawn(self), 0, 0]); }
        else if (verb === V.view && a === act('release') && B.scripted > 0) put(B.scripted, 0);
        else if (verb === V.view && a === act('rally') && B.channelYaw > 0 && B.channelCall > 0) { commands.push([OP.channel, 0, B.channelYaw, b, 0], [OP.channel, 0, B.channelCall, c, 0]); }
        else if (verb === V.view && a === act('height')) put(F.lookHeight, b);
        else if (verb === V.view && (cues[a] ?? 0) > 0) commands.push([OP.cue, self, cues[a] ?? 0, 0, 0]);
        else throw new Error(`A spawn-script elite's brain wrote verb ${String(verb)}, which its guest never could`);
      }
    };
    for (const event of call.events) {
      if (event[0] === ENTRY.start) run('begin', 0, 0);
      else if (event[0] === ENTRY.signal) run('act', event[2] ?? 0, 0);
      else if (event[0] === ENTRY.tick) run('update', 0, call.dt);
      else throw new Error(`A spawn-script elite's brain hears no event ${String(event[0])}`);
    }
    const slots: Record<string, number | boolean> = {};
    for (const slot of rows.script.state) { const n = memory[`${prefix}.${slot.name}`] ?? 0; slots[slot.name] = slot.type === 'bool' ? n === 1 : n; }
    return { commands, slots };
  } };
}
