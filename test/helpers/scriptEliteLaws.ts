import { BRAIN_VERBS, type Brain } from '@wildshard/format/encounterBrain';
import type { BrainProgram } from '../../src/server/engine/ai/encounterBrain';
import { SCRIPT_ELITE_VIEWS, SCRIPT_FRAME } from '../../src/server/game/elites/scriptEliteBrain';
import { asAtan2 } from './asMath';

/**
 * HOST-AUDIT HA18 (lane pine-elites): Pine Hollow's elite laws (its `behaviour/elites/*.as` guests) written as in-step
 * encounter brains, line for line: the references their AS twins are held to. A law reads the frame (the guest's
 * reads) and its memory (the guest's state slots) and writes verbs (the guest's commands, `scriptEliteBrain.ts`).
 */

/** What a law's call can do: its memory, the frame, and the verbs its guest's commands become. */
export interface LawCall {
  readonly m: Record<string, number>;
  readonly f: Readonly<Record<string, number>>;
  readonly steer: (yaw: number, speed: number, turn: number) => void;
  readonly place: (x: number, z: number) => void;
  readonly hidden: (on: number) => void;
  readonly look: (weight: number) => void;
  readonly stop: () => void;
  readonly strike: (name: string) => void;
  readonly cue: (name: string) => void;
  /** one of the guest's other acts (`scriptEliteBrain.ts`'s acts: `rise`, `release`, `rally`, `height`) */
  readonly act: (name: string, ...args: number[]) => void;
  /** the guest's next draw (its own stream, in program order) */
  readonly random: () => number;
  /** the ground's height at x, z (the guest's `groundHeight`) */
  readonly ground: (x: number, z: number) => number;
}
/** A law's rows: its memory prefix and slots (the guest's state, with their defaults), its strikes and cues. */
export interface LawRows {
  readonly prefix: string; readonly slots: readonly { readonly name: string; readonly initial: number }[];
  readonly strikes: readonly string[]; readonly cues: readonly string[]; readonly verbs: number;
  /** its guest's acts beyond strikes and cues (views of these names, after its cues) */
  readonly acts?: readonly string[];
}

/** The brain row: an elite over a declared body, the guest's slots as memory, its strikes, the strike view and cues. */
export function lawBrain(rows: LawRows, program: string): Brain {
  return { program, think: 0.1, verbs: rows.verbs, memory: rows.slots.map(slot => ({ field: `${rows.prefix}.${slot.name}`, initial: slot.initial })),
    marks: [], views: [...SCRIPT_ELITE_VIEWS, ...rows.cues, ...rows.acts ?? []], lines: [], strikes: [...rows.strikes], elite: true, slots: 1,
    ground: true, script: { bank: 'guest' } };
}

/** A law as a brain program: `entries` answers `begin`, `act` and `update`. */
export function lawProgram(rows: LawRows, entries: Readonly<Record<'begin' | 'act' | 'update', (call: LawCall) => void>>): BrainProgram {
  const V = BRAIN_VERBS, views = [...SCRIPT_ELITE_VIEWS, ...rows.cues, ...rows.acts ?? []] as string[];
  return { prepare: (signal, o, draws) => {
    const lent = draws as unknown as { readonly next: () => number; readonly ground: (x: number, z: number) => number } | undefined;
    if (lent === undefined) throw new Error('A Pine elite law draws from its guest\'s stream');
    const m: Record<string, number> = Object.fromEntries(rows.slots.map(slot => [slot.name, o[`${rows.prefix}.${slot.name}`] ?? slot.initial]));
    const verbs: (readonly number[])[] = [];
    const say = (...numbers: number[]): void => { if (verbs.length >= rows.verbs) throw new Error(`Law past its ${String(rows.verbs)} verbs`); verbs.push(numbers); };
    const call: LawCall = { m, f: o,
      steer: (yaw, speed, turn) => { say(V.steer, yaw, speed, turn); }, place: (x, z) => { say(V.place, x, z); },
      hidden: on => { say(V.hidden, on); }, look: weight => { say(V.look, weight); }, stop: () => { say(V.cancel); },
      strike: name => { const at = rows.strikes.indexOf(name); if (at < 0) throw new Error(`No strike ${name}`); say(V.view, 0, 1, at); },
      cue: name => { const at = views.indexOf(name); if (at < 1) throw new Error(`No cue ${name}`); say(V.view, at, 0); },
      act: (name, ...args) => { const at = views.indexOf(name); if (at < 1 + rows.cues.length) throw new Error(`No act ${name}`); say(V.view, at, ...args); },
      random: () => lent.next(), ground: (x, z) => lent.ground(x, z) };
    const entry = entries[signal as 'begin' | 'act' | 'update'];
    if (entry === undefined) throw new Error(`Law answers no ${signal}`);
    entry(call);
    const values: Record<string, number> = Object.fromEntries(rows.slots.map(slot => [`${rows.prefix}.${slot.name}`, m[slot.name] ?? 0]));
    verbs.forEach((verb, i) => { values[`verb.${String(i)}`] = verb[0] ?? 0; for (let n = 1; n <= 5; n++) values[`verb.${String(i)}.${String(n)}`] = verb[n] ?? 0; });
    return { values, accept: () => undefined };
  } };
}

const heading = (x: number, z: number, tx: number, tz: number): number => asAtan2(tx - x, tz - z);
const distance = (x: number, z: number, tx: number, tz: number): number => { const dx = tx - x, dz = tz - z; return Math.sqrt(dx * dx + dz * dz); };
const ENGAGED = 1, LEASHING = 2, PHASE2 = 4;

/** Old Blackpaw's guest's numbers: the den mouth he lurks at and the burst point he roars from. */
export interface BlackpawParams { readonly mouthX: number; readonly mouthZ: number; readonly burstX: number; readonly burstZ: number }
/** Blackpaw's slots, as his guest declares them (common.as's wander slots ride along unused). */
export const BLACKPAW_ROWS: LawRows = { prefix: 'bp', verbs: 10,
  slots: [{ name: 'mode', initial: 0 }, { name: 'modeT', initial: 0 }, { name: 'wx', initial: 0 }, { name: 'wz', initial: 0 }, { name: 'wanderT', initial: 0 },
    { name: 'roarCd', initial: 0 }, { name: 'swipeT', initial: -1 }],
  strikes: ['charge', 'chargePhase2', 'roar', 'roarPhase2', 'swipe'], cues: ['burst', 'signature', 'growl'] };

/** Old Blackpaw (`behaviour/elites/blackpaw.as`), line for line. */
export function blackpawLaw(p: BlackpawParams): BrainProgram {
  const mode = (c: LawCall, value: number): void => { c.m['mode'] = value; c.m['modeT'] = 0; };
  const lurk = (c: LawCall): void => { c.place(p.mouthX, p.mouthZ); c.hidden(1); mode(c, 2); };
  const burst = (c: LawCall): void => { c.place(p.burstX, p.burstZ); c.hidden(0); c.cue('burst'); c.cue('signature'); mode(c, 3); };
  const roar = (c: LawCall, p2: boolean): void => { mode(c, 3); c.strike(p2 ? 'roarPhase2' : 'roar'); c.cue('growl'); };
  const n = (c: LawCall, name: string): number => c.m[name] ?? 0;
  return lawProgram(BLACKPAW_ROWS, {
    begin: c => { c.m['roarCd'] = 0; c.m['swipeT'] = -1; lurk(c); },
    act: c => {
      if ((c.f['hidden'] ?? 0) > 0) burst(c);
      const p2 = ((c.f['flag'] ?? 0) & PHASE2) !== 0;
      if (c.f['arg'] === 1) roar(c, p2); else { c.strike(p2 ? 'chargePhase2' : 'charge'); mode(c, 4); }
    },
    update: c => {
      const f = (name: string): number => c.f[name] ?? 0, flag = f('flag');
      if (f('alive') === 0) return;
      const dt = f('dt');
      c.m['modeT'] = n(c, 'modeT') + dt; c.m['roarCd'] = n(c, 'roarCd') - dt;
      const x = f('bodyX'), z = f('bodyZ'), px = f('playerX'), pz = f('playerZ');
      const d = distance(x, z, px, pz), yaw = heading(x, z, px, pz), p2 = (flag & PHASE2) !== 0;
      if ((flag & LEASHING) !== 0 || (flag & ENGAGED) === 0) {
        c.stop(); c.look(0);
        if (n(c, 'mode') === 2) return;
        const home = distance(x, z, p.mouthX, p.mouthZ);
        if (home > 2.5) { c.steer(heading(x, z, p.mouthX, p.mouthZ), 2.2, 2); return; }
        if (d > 35) lurk(c); return;
      }
      c.look(1);
      if (n(c, 'mode') === 2) { burst(c); roar(c, p2); return; }
      if (n(c, 'mode') === 3) {
        if (f('attackPhase') !== 0) return;
        c.m['roarCd'] = p2 ? 5.5 : 10;
        if (d > 5) { c.strike(p2 ? 'chargePhase2' : 'charge'); mode(c, 4); } else mode(c, 6);
        return;
      }
      if (n(c, 'mode') === 4 || n(c, 'mode') === 5) { if (f('attackPhase') === 0) mode(c, 6); return; }
      if (n(c, 'mode') !== 6) mode(c, 6);
      c.steer(yaw, d > 3 ? (p2 ? 4 : 3.2) : 0, 2.2);
      if (n(c, 'roarCd') <= 0 && d < 12) roar(c, p2);
      else if (d < 3.6) { c.strike('swipe'); mode(c, 5); }
      else if (d > 7 && d < 22 && n(c, 'modeT') > 2.2) { c.strike(p2 ? 'chargePhase2' : 'charge'); mode(c, 4); }
    },
  });
}

/** The lair a wandering elite keeps to, and how it sees. */
export interface LairParams { readonly lairX: number; readonly lairZ: number; readonly lairRadius: number; readonly awareRadius: number }
/** The wander every elite but Blackpaw shares (common to their guests): a new point in the lair every 7 to 15 s. */
function wander(c: LawCall, p: LairParams, x: number, z: number, d: number): void {
  const n = (name: string): number => c.m[name] ?? 0;
  c.m['wanderT'] = n('wanderT') - (c.f['dt'] ?? 0);
  if (n('wanderT') <= 0) {
    c.m['wanderT'] = 7 + c.random() * 8;
    const angle = c.random() * Math.PI * 2, r = c.random() * p.lairRadius * 0.6;
    c.m['wx'] = p.lairX + Math.cos(angle) * r; c.m['wz'] = p.lairZ + Math.sin(angle) * r;
  }
  c.steer(heading(x, z, n('wx'), n('wz')), distance(x, z, n('wx'), n('wz')) > 1.5 && n('wanderT') < 5 ? 1.1 : 0, 1.5);
  c.look(d < p.awareRadius ? 0.8 : 0);
}

/** Old Ironhide's slots and rows. */
export const IRONHIDE_ROWS: LawRows = { prefix: 'ih', verbs: 10,
  slots: [{ name: 'mode', initial: 0 }, { name: 'modeT', initial: 0 }, { name: 'wx', initial: 0 }, { name: 'wz', initial: 0 }, { name: 'wanderT', initial: 0 }, { name: 'again', initial: 0 }],
  strikes: ['again', 'charge', 'chargePhase2'], cues: ['squeal', 'grunt', 'signature'] };

/** Old Ironhide (`behaviour/elites/ironhide.as`), line for line: his strike clock and seed are `script.*`. */
export function ironhideLaw(p: LairParams): BrainProgram {
  const mode = (c: LawCall, value: number): void => { c.m['mode'] = value; c.m['modeT'] = 0; };
  const n = (c: LawCall, name: string): number => c.m[name] ?? 0;
  return lawProgram(IRONHIDE_ROWS, {
    begin: c => { mode(c, 0); c.m['wanderT'] = 0; c.m['again'] = 0; },
    act: c => { if (c.f['arg'] === 1) { c.strike('charge'); mode(c, 3); } },
    update: c => {
      const f = (name: string): number => c.f[name] ?? 0, flag = f('flag'), dt = f('dt');
      if (f('alive') === 0) return;
      c.m['modeT'] = n(c, 'modeT') + dt;
      const x = f('bodyX'), z = f('bodyZ'), px = f('playerX'), pz = f('playerZ');
      const d = distance(x, z, px, pz), yaw = heading(x, z, px, pz);
      if ((flag & LEASHING) !== 0) {
        c.stop(); c.m['again'] = 0; mode(c, 1);
        const home = distance(x, z, p.lairX, p.lairZ);
        c.steer(heading(x, z, p.lairX, p.lairZ), home > 3 ? 4 : 0, 2.5); c.look(0); return;
      }
      if ((flag & ENGAGED) === 0) { wander(c, p, x, z, d); return; }
      const p2 = (flag & PHASE2) !== 0;
      c.look(1);
      if (n(c, 'mode') === 3) {
        if (f('attackPhase') === 2 && f(SCRIPT_FRAME.strikeTime) < dt * 1.5) c.cue('squeal');
        if (f('attackPhase') === 0) {
          if (n(c, 'again') !== 0) { c.m['again'] = 0; c.strike('again'); return; }
          mode(c, 2);
        }
        return;
      }
      const side = Math.sin(f(SCRIPT_FRAME.seed) * 31) > 0 ? 1 : -1;
      const bend = Math.max(-1, Math.min(1, (d - 13) / 8)) * 0.9 * side;
      c.steer(yaw + side * Math.PI / 2 - bend, 4.2, 2.8);
      if (n(c, 'mode') === 0 || n(c, 'mode') === 1) mode(c, 2);
      if (n(c, 'modeT') > (p2 ? 1.4 : 2.6) && d < 30) {
        c.strike(p2 ? 'chargePhase2' : 'charge');
        c.m['again'] = p2 && c.random() < 0.55 ? 1 : 0;
        c.cue('grunt'); c.cue('signature'); mode(c, 3);
      }
    },
  });
}

/** The flee heading the ghost stag keeps (common.as's `fleeHeading`): away from the target, bent along the leash. */
function fleeHeading(x: number, z: number, px: number, pz: number, homeX: number, homeZ: number, leash: number): number {
  let ax = x - px, az = z - pz;
  const length = Math.max(1e-9, Math.sqrt(ax * ax + az * az)); ax /= length; az /= length;
  const lx = x - homeX, lz = z - homeZ, ld = Math.sqrt(lx * lx + lz * lz);
  if (ld > 1e-3) {
    const out = Math.min(1, ld / leash), k = out * out;
    let tx = -lz / ld, tz = lx / ld;
    if (tx * ax + tz * az < 0) { tx = -tx; tz = -tz; }
    ax = ax * (1 - k) + tx * k - lx / ld * k * 0.6;
    az = az * (1 - k) + tz * k - lz / ld * k * 0.6;
  }
  return asAtan2(ax, az);
}

/** The Ghost Stag's slots and rows. */
export const GHOST_ROWS: LawRows = { prefix: 'gs', verbs: 10,
  slots: [{ name: 'mode', initial: 0 }, { name: 'modeT', initial: 0 }, { name: 'wx', initial: 0 }, { name: 'wz', initial: 0 }, { name: 'wanderT', initial: 0 },
    { name: 'cd', initial: 3 }, { name: 'lastHit', initial: -1000000 }, { name: 'fadeT', initial: 0 }, { name: 'autoT', initial: 5 }],
  strikes: [], cues: ['fade', 'call', 'signature', 'reappear'] };
/** The ghost's numbers beyond its lair: the world's bound and its leash. */
export interface GhostParams extends LairParams { readonly bound: number; readonly leashRadius: number }

/** The Ghost Stag (`behaviour/elites/ghost.as`), line for line: his seed, last hit and the target's yaw are
 *  `script.*`. */
export function ghostLaw(p: GhostParams): BrainProgram {
  const mode = (c: LawCall, value: number): void => { c.m['mode'] = value; c.m['modeT'] = 0; };
  const n = (c: LawCall, name: string): number => c.m[name] ?? 0;
  const vanish = (c: LawCall): void => {
    c.hidden(1); c.stop(); c.cue('fade'); c.cue('call'); c.cue('signature');
    c.m['fadeT'] = 2; c.m['cd'] = ((c.f['flag'] ?? 0) & PHASE2) !== 0 ? 2.4 : 4.5; mode(c, 2);
  };
  const appear = (c: LawCall, x: number, z: number): void => { c.place(x, z); c.hidden(0); c.cue('reappear'); mode(c, 3); };
  const comeback = (c: LawCall): void => {
    const px = c.f['playerX'] ?? 0, pz = c.f['playerZ'] ?? 0, yaw = c.f[SCRIPT_FRAME.targetYaw] ?? 0;
    for (let i = 0; i < 8; i++) {
      const side = [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8, Math.PI][i] ?? 0;
      const r = 14 + c.random() * 4, x = px + Math.sin(yaw + side) * r, z = pz + Math.cos(yaw + side) * r;
      if (Math.abs(x) > p.bound || Math.abs(z) > p.bound || distance(x, z, p.lairX, p.lairZ) > p.leashRadius - 12) continue;
      const y = c.ground(x, z);
      if (Math.abs(y - c.ground(px, pz)) > 6) continue;
      appear(c, x, z); return;
    }
    appear(c, c.f['bodyX'] ?? 0, c.f['bodyZ'] ?? 0);
  };
  return lawProgram(GHOST_ROWS, {
    begin: c => { mode(c, 0); c.m['wanderT'] = 0; c.m['cd'] = 3; c.m['lastHit'] = -1000000; c.m['fadeT'] = 0; c.m['autoT'] = 5; },
    act: c => { vanish(c); },
    update: c => {
      const f = (name: string): number => c.f[name] ?? 0, flag = f('flag'), dt = f('dt');
      if (f('alive') === 0) return;
      c.m['modeT'] = n(c, 'modeT') + dt;
      const x = f('bodyX'), z = f('bodyZ'), px = f('playerX'), pz = f('playerZ');
      const d = distance(x, z, px, pz), yaw = heading(x, z, px, pz);
      if ((flag & LEASHING) !== 0) {
        c.stop(); c.hidden(0); mode(c, 1);
        const home = distance(x, z, p.lairX, p.lairZ);
        c.steer(heading(x, z, p.lairX, p.lairZ), home > 3 ? 4 : 0, 2.5); c.look(0); return;
      }
      if ((flag & ENGAGED) === 0) { wander(c, p, x, z, d); return; }
      const p2 = (flag & PHASE2) !== 0, hit = f(SCRIPT_FRAME.lastHit) > n(c, 'lastHit');
      c.m['cd'] = n(c, 'cd') - dt; if (hit) c.m['lastHit'] = f(SCRIPT_FRAME.lastHit);
      if (n(c, 'mode') === 2) { c.m['fadeT'] = n(c, 'fadeT') - dt; if (n(c, 'fadeT') <= 0) comeback(c); return; }
      if (n(c, 'cd') <= 0 && (hit || d < 12)) { vanish(c); return; }
      if (p2 && n(c, 'mode') === 4) { c.m['autoT'] = n(c, 'autoT') - dt; if (n(c, 'autoT') <= 0 && n(c, 'cd') <= 0) { c.m['autoT'] = 3.5 + c.random() * 1.5; vanish(c); return; } }
      if (n(c, 'mode') === 3) { c.steer(yaw, 0, 4); c.look(1); if (n(c, 'modeT') > (p2 ? 1.1 : 1.6) || hit) mode(c, 4); return; }
      if (n(c, 'mode') !== 4) mode(c, 4);
      c.steer(fleeHeading(x, z, px, pz, p.lairX, p.lairZ, p.leashRadius * 0.55), 7, 3.2); c.look(0);
      if (n(c, 'modeT') > 2.6 + (f(SCRIPT_FRAME.seed) % 1) * 1.4) mode(c, 3);
    },
  });
}

/** The Imperial Bull's slots and rows: one law for his three bodies (main, rival0, rival1), each its own memory. */
export const BULL_ROWS: LawRows = { prefix: 'ib', verbs: 10,
  slots: [{ name: 'mode', initial: 0 }, { name: 'modeT', initial: 0 }, { name: 'wx', initial: -40 }, { name: 'wz', initial: 78 }, { name: 'wanderT', initial: 0 },
    { name: 'bugledPhase', initial: -1 }, { name: 'call', initial: 0 }],
  strikes: ['charge', 'chargePhase2', 'rival'], cues: ['bugle', 'signature', 'call'], acts: ['rise', 'release', 'rally', 'height'] };
/** The Bull's numbers beyond his lair: his and his first rival's handles, and the world's bound. */
export interface BullParams extends LairParams { readonly main: number; readonly rival0: number; readonly bound: number }

/** The Imperial Bull (`behaviour/elites/imperial.as`), line for line, for whichever of his bodies calls (`script.self`):
 *  the main bugles at dusk and calls his rivals (`rally`), who rise around the lead at the call (`rise`). */
export function bullLaw(p: BullParams): BrainProgram {
  const S = SCRIPT_FRAME, mode = (c: LawCall, value: number): void => { c.m['mode'] = value; c.m['modeT'] = 0; };
  const n = (c: LawCall, name: string): number => c.m[name] ?? 0;
  const rival = (c: LawCall): void => {
    const f = (name: string): number => c.f[name] ?? 0, flag = f('flag'), self = f(S.self);
    if ((flag & ENGAGED) === 0 || (flag & LEASHING) !== 0) {
      c.m['call'] = f(S.call);
      if (f('alive') !== 0) { c.stop(); c.act('release'); } return;
    }
    if (f('alive') === 0) {
      if (f(S.call) <= n(c, 'call')) return;
      c.m['call'] = f(S.call);
      const side = self === p.rival0 ? 1 : -1, yaw = f(S.callYaw) + side * Math.PI / 2, px = f('playerX'), pz = f('playerZ');
      let x = px + Math.sin(yaw) * 55, z = pz + Math.cos(yaw) * 55;
      if (Math.abs(x) > p.bound || Math.abs(z) > p.bound) { x = px - Math.sin(yaw) * 40; z = pz - Math.cos(yaw) * 40; }
      c.act('rise', x, z); c.cue('bugle'); mode(c, 0); return;
    }
    const yaw = heading(f('bodyX'), f('bodyZ'), f('playerX'), f('playerZ'));
    if (n(c, 'mode') === 3) { if (f('attackPhase') === 0) mode(c, 0); return; }
    const d = f(S.distance);
    c.steer(yaw, d > 16 ? 7 : 1.5, 2.5); c.look(1);
    if (d < 20 && c.random() < f('dt') * 0.6) { c.strike('rival'); mode(c, 3); }
  };
  return lawProgram(BULL_ROWS, {
    begin: c => { mode(c, 0); c.m['wanderT'] = 0; c.m['bugledPhase'] = -1; c.m['call'] = 0; },
    act: c => {
      if (c.f['arg'] === 1) mode(c, 2);
      else { c.strike(((c.f['flag'] ?? 0) & PHASE2) !== 0 ? 'chargePhase2' : 'charge'); mode(c, 3); }
    },
    update: c => {
      const f = (name: string): number => c.f[name] ?? 0, flag = f('flag'), dt = f('dt');
      if (f(S.self) !== p.main) { rival(c); return; }
      if (f('alive') === 0 || f(S.target) === 0) return;
      c.m['modeT'] = n(c, 'modeT') + dt;
      const x = f('bodyX'), z = f('bodyZ'), px = f('playerX'), pz = f('playerZ');
      const d = distance(x, z, px, pz), yaw = heading(x, z, px, pz);
      if ((flag & LEASHING) !== 0) {
        c.stop(); c.m['bugledPhase'] = -1; mode(c, 1);
        const home = distance(x, z, p.lairX, p.lairZ);
        c.steer(heading(x, z, p.lairX, p.lairZ), home > 3 ? 4 : 0, 2.5); c.look(0); return;
      }
      if ((flag & ENGAGED) === 0) { wander(c, p, x, z, d); return; }
      const p2 = (flag & PHASE2) !== 0;
      c.look(1);
      if (n(c, 'mode') === 2) {
        c.steer(yaw, 0, 2); c.act('height', 12);
        if (n(c, 'modeT') > 0.2 && n(c, 'modeT') - dt <= 0.2) c.cue('bugle');
        if (n(c, 'modeT') >= 1.8) { c.act('rally', yaw, n(c, 'call') + 1); c.m['call'] = n(c, 'call') + 1; mode(c, 4); }
        return;
      }
      if (n(c, 'mode') === 3) { if (f('attackPhase') === 0) mode(c, 4); return; }
      if (n(c, 'mode') !== 4) mode(c, 4);
      const phase = p2 ? 1 : 0;
      if (n(c, 'bugledPhase') < phase && f('addsAlive') === 1 && (f(S.dusk) > 0.45 || f(S.night) > 0.45)) {
        c.m['bugledPhase'] = phase; mode(c, 2); c.cue('signature'); return;
      }
      const back = d < 18 ? -1 : d > 26 ? 1 : 0;
      const side = Math.sin(f(S.clock) * 0.7 + f(S.seed) * 9) > 0 ? 1 : -1;
      c.steer(back === 0 ? yaw + side * 1.2 : back > 0 ? yaw : yaw + Math.PI, back === 0 ? 1.2 : 3.5, 2.2);
      if (n(c, 'modeT') > (p2 ? 2 : 3.2)) { c.strike(p2 ? 'chargePhase2' : 'charge'); c.cue('call'); mode(c, 3); }
    },
  });
}
