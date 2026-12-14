import { BRAIN_ENTRIES, BRAIN_VERBS as V, type Brain } from '@wildshard/format/encounterBrain';
import { fnv1a32, Rng } from '@wildshard/format/seededRng';
import type { RoamingEncounterRow } from '@wildshard/format/bossEncounter';
import type { StrikeSpec } from '../../src/shared/engine/ai/strikes';
import type { BrainProgram } from '../../src/server/engine/ai/encounterBrain';
import { ROAMING_HAZARD_EVENTS, ROAMING_VIEW } from '../../src/shared/game/shardfile/wirePrompts';

/**
 * HOST-AUDIT HA18 (lane pine-boss): the ground law (`phasedBossRoaming.ts`'s RoamingGoals and RoamingCore, the lane
 * charge runner of `lane.ts` over `StrikeRunner`, the two seeded streams of `roaming.ts`, the presence bands) as an
 * in-step encounter brain: the reference program Pine's AssemblyScript module twins. Its state is the brain's memory
 * alone; the host lends bodies, contact (`touch`), the target's shove, the decision's control and the views. A step's
 * law is cut into rounds (`again`), each a fixed stretch of the old `update`, so no call writes past its verbs.
 */

/** The law's numbers as the ground host read them: the row, the weak point and the lane strike rows. */
export interface GroundLawRows {
  readonly row: RoamingEncounterRow;
  /** the weak point's radius (`binding.weakPoint.radius`) */
  readonly weak: number;
  /** the boss lane's and the thralls' lane strike rows */
  readonly lanes: { readonly boss: StrikeSpec; readonly add: StrikeSpec };
  /** the level's seed: the streams are seeded from it */
  readonly seed: number;
  /** the ground's height (the projection's ground query) */
  readonly ground: (x: number, z: number) => number;
}

const VIEWS = [ROAMING_VIEW.light, ROAMING_VIEW.roar, ROAMING_VIEW.burst, ROAMING_VIEW.hazard, ROAMING_VIEW.add, ROAMING_VIEW.ring, ROAMING_VIEW.tell,
  ROAMING_VIEW.tellOff, ROAMING_VIEW.lane, ROAMING_VIEW.room, ROAMING_VIEW.rig] as const;
const view = (name: (typeof VIEWS)[number]): number => VIEWS.indexOf(name);
const LANE_FIELDS = ['phase', 'elapsed', 'hit', 'x0', 'z0', 'x1', 'z1', 'yaw', 'length', 'tell'] as const;
const CORE = ['here', 'sealed', 'sealK', 'darkK', 'glow', 'invuln', 'lockHp', 'won', 'phase', 'mode', 'modeT', 'strikeCd', 'burstCd', 'summonCd', 'chain',
  'open', 'light', 'telling', 'tellTime', 'sealWas', 'darkWas', 'rib.x', 'rib.y', 'rib.z', 'rng.call', 'rng.charge', 'adds.n'] as const;
/** The runner's states: idle, windup, active, recover, cooldown. */
const IDLE = 0, WINDUP = 1, ACTIVE = 2, RECOVER = 3, COOLDOWN = 4;
/** The strikes the law lands, by the brain's `strikes` index. */
const SWEEP = 0, ROOTS = 1, LANTERN = 2, LANE_BOSS = 3, LANE_ADD = 4;
/** The most verbs one call writes: 18 at most in the compares (lane pine-boss-2); 20 leaves room and keeps the King's
 *  frame inside Pine's life module's (his module shares it, `shares`), whose channels 24 verbs overflow. */
const MAX_VERBS = 20;

/** The decision fields' marks, then the action field. */
function marksOf(row: RoamingEncounterRow): string[] {
  const f = row.profile.fight.decision;
  return [f.mode, f.request, f.rings, f.adds, f.lane, f.phase, f.fight, f.modeT, f.strikeCd, f.burstCd, f.summonCd, f.chain, row.actionField];
}
const rings = (row: RoamingEncounterRow): number => Math.max(...row.profile.fight.phases.map(phase => phase.rings));

/** The brain row the law runs as (program `program`, the module row it names). */
export function groundLawBrain(rows: GroundLawRows, program = 'ground-law'): Brain {
  const { row } = rows, fight = row.profile.fight, seeded = (name: string): number => fnv1a32(`${String(rows.seed)}:${name}`) >>> 0;
  const initial: Record<string, number> = { mode: 0, strikeCd: fight.initial.strikeCd, burstCd: fight.initial.burstCd, summonCd: fight.initial.summonCd,
    'rng.call': seeded(row.streams.call), 'rng.charge': seeded(row.streams.charge) };
  const memory = [
    ...CORE.map(field => ({ field, initial: initial[field] ?? 0 })),
    ...Array.from({ length: rings(row) }, (_, i) => ['r', 'on', 'hit', 'delay', 'ringing'].map(key => ({ field: `ring.${i}.${key}`, initial: 0 }))).flat(),
    ...Array.from({ length: fight.hazards.count }, (_, i) => ['x', 'z', 'y', 'fallT', 'acc', 'inside'].map(key => ({ field: `haz.${i}.${key}`, initial: key === 'fallT' ? -1 : 0 }))).flat(),
    ...Array.from({ length: row.lanes.count + 1 }, (_, j) => LANE_FIELDS.map(key => ({ field: `lane.${j}.${key}`, initial: key === 'tell' ? 1 : 0 }))).flat(),
    ...Array.from({ length: row.lanes.count }, (_, k) => ['handle', 'lane', 'mode'].map(key => ({ field: `add.${k}.${key}`, initial: 0 }))).flat(),
  ];
  return { program, think: 1, verbs: MAX_VERBS, memory, marks: marksOf(row), views: [...VIEWS], lines: [],
    strikes: [`${row.strikePrefix}${fight.strike.id}`, `${row.strikePrefix}${fight.rings.strike}`, `${row.strikePrefix}${fight.hazards.strike}`, row.lanes.boss, row.lanes.add],
    // his add slots are his law's add list's (`add.k.*`): a thrall leaves the list as it falls
    track: row.lanes.count, slots: row.lanes.count, ground: true, presence: true, decision: true };
}

type Frame = Readonly<Record<string, number>>;
/** One call: the frame, the memory as it is written, and the verbs in order. */
class Call {
  readonly mem: Record<string, number>;
  readonly changed = new Set<string>();
  readonly verbs: number[][] = [];
  constructor(readonly frame: Frame, names: readonly string[]) { this.mem = Object.fromEntries(names.map(name => [name, frame[name] ?? 0])); }
  get(name: string): number { const value = this.mem[name]; if (value === undefined) throw new Error(`No memory ${name}`); return value; }
  set(name: string, value: number): void { if (!(name in this.mem)) throw new Error(`No memory ${name}`); if (this.mem[name] !== value) { this.mem[name] = value; this.changed.add(name); } }
  verb(...args: number[]): void { this.verbs.push(args); }
  /** a view of any count of numbers: three in the view verb, five in each `more` after it */
  view(index: number, numbers: readonly number[]): void {
    this.verb(V.view, index, numbers.length, numbers[0] ?? 0, numbers[1] ?? 0, numbers[2] ?? 0);
    for (let at = 3; at < numbers.length; at += 5) this.verb(V.more, ...numbers.slice(at, at + 5));
  }
  field(name: string): number { const value = this.frame[name]; if (value === undefined) throw new Error(`The frame has no ${name}`); return value; }
  out(): Record<string, number> {
    if (this.verbs.length > MAX_VERBS) throw new Error(`A ground law call wrote ${this.verbs.length} verbs`);
    const values: Record<string, number> = {};
    for (const name of this.changed) values[name] = this.get(name);
    this.verbs.forEach(([verb = 0, ...args], i) => { values[`verb.${i}`] = verb; args.forEach((value, k) => { if (value !== 0) values[`verb.${i}.${k + 1}`] = value; }); });
    if (Object.keys(values).length > 128) throw new Error(`A ground law call wrote ${Object.keys(values).length} outputs`);
    return values;
  }
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const headingTo = (ax: number, az: number, bx: number, bz: number): number => Math.atan2(bx - ax, bz - az);
function smoothstep(x: number, min: number, max: number): number { if (x <= min) return 0; if (x >= max) return 1; const u = (x - min) / (max - min); return u * u * (3 - 2 * u); }

/** The ground law as a brain program over `groundLawBrain`'s memory. */
export function groundLawReference(rows: GroundLawRows): BrainProgram {
  const { row } = rows, F = row.profile.fight, D = F.decision, brain = groundLawBrain(rows), names = brain.memory.map(slot => slot.field), marks = brain.marks;
  const mark = (name: string): number => marks.indexOf(name), modeOf = (name: string): number => D.modes.indexOf(name);
  const RINGS = rings(row), HAZARDS = F.hazards.count, ADD_LANES = row.lanes.count, N = F.names;
  const slot = (name: string): number => names.indexOf(name) + 1;

  return { prepare: (signal, observations) => {
    const c = new Call(observations, names), f = c.frame, m = (name: string): number => f[`mark.${mark(name)}`] ?? 0;
    const has = f['present'] === 1 && (f['alive'] !== undefined);
    let body = f['present'] === 1;
    const setMark = (name: string, value: number): void => { c.verb(V.mark, mark(name), value); };
    const action = (move: string): void => { setMark(row.actionField, row.actions[move] ?? 0); };
    const modeName = (): string => D.modes[c.get('mode')] ?? N.idle;
    const setMode = (name: string): void => { c.set('mode', modeOf(name)); c.set('modeT', 0); };
    const player = { x: f['playerX'] ?? 0, y: f['playerY'] ?? 0, z: f['playerZ'] ?? 0 };
    const draw = (stream: 'rng.call' | 'rng.charge'): number => {
      const rng = new Rng(0); rng.restore({ version: 1, state: c.get(stream), initial: 0, scrambledFork: false });
      const value = rng.next(); c.set(stream, rng.snapshot().state); return value;
    };
    // ── views ──
    const tellHide = (): void => { if (c.get('telling') === 1) c.verb(V.view, view(ROAMING_VIEW.tellOff), 0); c.set('telling', 0); };
    const ringView = (i: number, t: number, at: { x: number; z: number } | null): void => {
      const ringing = `ring.${i}.ringing`;
      if (at === null && c.get(ringing) !== 1) return;
      c.set(ringing, at === null ? 0 : 1);
      c.view(view(ROAMING_VIEW.ring), [i, t, at === null ? 0 : 1, at?.x ?? 0, at?.z ?? 0, c.get(`ring.${i}.r`)]);
    };
    const hazardView = (i: number, t: number, event: (typeof ROAMING_HAZARD_EVENTS)[number]): void => {
      const x = c.get(`haz.${i}.x`), y = c.get(`haz.${i}.y`), z = c.get(`haz.${i}.z`);
      c.view(view(ROAMING_VIEW.hazard), [i, ROAMING_HAZARD_EVENTS.indexOf(event), t, x, y, z, c.get(`haz.${i}.fallT`),
        body ? c.field('bodyX') : x, body ? c.field('bodyY') : y, body ? c.field('bodyZ') : z]);
    };
    const lightOn = (): void => { c.set('light', 1); };
    const lightOff = (): void => { if (c.get('light') === 1) c.view(view(ROAMING_VIEW.light), [0]); c.set('light', 0); };
    const hideTells = (): void => { tellHide(); for (let i = 0; i < RINGS; i++) { c.set(`ring.${i}.on`, 0); ringView(i, 0, null); } laneCancel(0); };
    // ── the lane runners (StrikeRunner's lane law, `Lane`) ──
    const lane = (j: number, key: (typeof LANE_FIELDS)[number]): string => `lane.${j}.${key}`;
    const laneSpec = (j: number): StrikeSpec => j === 0 ? rows.lanes.boss : rows.lanes.add;
    const laneBusy = (j: number): boolean => c.get(lane(j, 'phase')) !== IDLE;
    const laneState = (j: number): number => { const p = c.get(lane(j, 'phase')); return p === WINDUP ? 1 : p === ACTIVE ? 2 : p === RECOVER ? 3 : 0; };
    const laneCancel = (j: number): void => { c.set(lane(j, 'phase'), IDLE); c.set(lane(j, 'elapsed'), 0); };
    const lanePhase = (j: number, p: number): void => { c.set(lane(j, 'phase'), p); c.set(lane(j, 'elapsed'), 0); };
    /** who: 0 the body, h + 1 the add with handle h */
    const laneStart = (j: number, who: number, a: { x: number; z: number }, px: number, pz: number, tell: number): void => {
      const spec = laneSpec(j);
      c.set(lane(j, 'tell'), tell); c.set(lane(j, 'elapsed'), 0); c.set(lane(j, 'hit'), 0);
      c.set(lane(j, 'x0'), a.x); c.set(lane(j, 'z0'), a.z);
      const dx = px - a.x, dz = pz - a.z, d = Math.hypot(dx, dz) || 1;
      const length = (spec.motion?.track === 'lead' ? d : spec.shape.kind === 'lane' ? spec.shape.length : d) + (spec.motion?.overshoot ?? 0);
      c.set(lane(j, 'length'), length); c.set(lane(j, 'x1'), a.x + dx / d * length); c.set(lane(j, 'z1'), a.z + dz / d * length);
      c.set(lane(j, 'yaw'), Math.atan2(dx, dz)); c.set(lane(j, 'phase'), WINDUP);
      c.verb(V.who, who); c.verb(V.attack, tell); c.verb(V.who, 0);
    };
    const laneRecoverNow = (j: number): void => { if (c.get(lane(j, 'phase')) === ACTIVE) lanePhase(j, RECOVER); };
    /** one body-clock step of lane j on the body `who` (alive, at x, z) */
    const laneUpdate = (j: number, who: number, a: { alive: boolean; x: number; z: number }, dt: number): void => {
      if (c.get(lane(j, 'phase')) === IDLE) return;
      const spec = laneSpec(j), elapsed = c.get(lane(j, 'elapsed')) + dt; c.set(lane(j, 'elapsed'), elapsed);
      c.verb(V.who, who);
      const phase = c.get(lane(j, 'phase')), yaw = c.get(lane(j, 'yaw')), length = c.get(lane(j, 'length'));
      if (!a.alive) { laneCancel(j); c.verb(V.cancel); c.verb(V.who, 0); return; }
      if (phase === WINDUP) {
        c.verb(V.steer, yaw, 0, 6);
        if (elapsed >= c.get(lane(j, 'tell'))) { lanePhase(j, ACTIVE); c.verb(V.cancel); }
      } else if (phase === ACTIVE) {
        const speed = spec.motion?.speed ?? 0;
        c.verb(V.steer, yaw, speed, 0.35);
        if (c.get(lane(j, 'hit')) !== 1 && elapsed >= (spec.motion?.delay ?? 0)) {
          c.verb(V.touch, j === 0 ? LANE_BOSS : LANE_ADD, who, slot(lane(j, 'hit')), -1, 0);
          c.verb(V.more, c.get(lane(j, 'x0')), c.get(lane(j, 'z0')), c.get(lane(j, 'x1')), c.get(lane(j, 'z1')));
        }
        if (speed > 0) {
          const x0 = c.get(lane(j, 'x0')), z0 = c.get(lane(j, 'z0')), along = ((a.x - x0) * (c.get(lane(j, 'x1')) - x0) + (a.z - z0) * (c.get(lane(j, 'z1')) - z0)) / (length * length);
          if (along >= 1 || elapsed > length / Math.max(1, speed) + 1.2) lanePhase(j, RECOVER);
        } else if (elapsed >= spec.active) lanePhase(j, RECOVER);
      } else if (phase === RECOVER) {
        c.verb(V.steer, 0, 0, 1.5, 1);
        if (elapsed >= (spec.motion?.skid ?? spec.recover)) { if (spec.cooldown > 0 && spec.independentCooldown !== true) lanePhase(j, COOLDOWN); else laneCancel(j); }
      } else if (elapsed >= spec.cooldown) laneCancel(j);
      c.verb(V.who, 0);
    };
    // ── the adds (by list order; each holds its handle, its lane 1..n and its mode) ──
    const addsN = (): number => c.get('adds.n');
    const addRow = (k: number): { handle: number; lane: number; mode: number } => ({ handle: c.get(`add.${k}.handle`), lane: c.get(`add.${k}.lane`), mode: c.get(`add.${k}.mode`) });
    const setAdds = (list: readonly { handle: number; lane: number; mode: number }[]): void => {
      for (let k = 0; k < ADD_LANES; k++) { const r = list[k]; c.set(`add.${k}.handle`, r?.handle ?? 0); c.set(`add.${k}.lane`, r?.lane ?? 0); c.set(`add.${k}.mode`, r?.mode ?? 0); }
      c.set('adds.n', list.length);
    };
    const addList = (): { handle: number; lane: number; mode: number }[] => Array.from({ length: addsN() }, (_, k) => addRow(k));
    const addAlive = (h: number): boolean => f[`add.${h}.alive`] === 1;
    const addAt = (h: number): { x: number; y: number; z: number } => ({ x: f[`add.${h}.x`] ?? 0, y: f[`add.${h}.y`] ?? 0, z: f[`add.${h}.z`] ?? 0 });
    const aliveAdds = (): number => addList().filter(r => addAlive(r.handle)).length;
    const clearAdds = (): void => { for (const r of addList()) { laneCancel(r.lane); c.verb(V.retire, r.handle); } setAdds([]); };
    // ── the hazards ──
    const placeHazards = (on: boolean, yaw: number | null): void => {
      for (let i = 0; i < HAZARDS; i++) {
        const fall = yaw !== null;
        if (on) {
          const ang = (fall ? yaw : 0) + (i - F.hazards.angleStart) * F.hazards.angleStep + F.hazards.angleOffset, r = F.hazards.radius + i * F.hazards.radiusStep;
          const x = F.origin.x + Math.sin(ang) * r, z = F.origin.z + Math.cos(ang) * r;
          c.set(`haz.${i}.x`, x); c.set(`haz.${i}.z`, z); c.set(`haz.${i}.y`, rows.ground(x, z));
          if (fall) { c.set(`haz.${i}.fallT`, 0); c.set(`haz.${i}.acc`, 0); hazardView(i, 0, 'drop'); }
          else { c.set(`haz.${i}.fallT`, 1); hazardView(i, 0, 'placed'); }
        } else { c.set(`haz.${i}.fallT`, -1); hazardView(i, 0, 'out'); }
      }
    };
    const writeDecision = (): void => {
      if (!body) return;
      setMark(D.mode, c.get('mode')); setMark(D.modeT, c.get('modeT')); setMark(D.strikeCd, c.get('strikeCd')); setMark(D.burstCd, c.get('burstCd'));
      setMark(D.summonCd, c.get('summonCd')); setMark(D.chain, c.get('chain')); setMark(D.phase, c.get('phase'));
    };
    const glowTo = (value: number): void => { c.set('glow', value); };
    /** setPresent(true): stand a missing or fallen body, or show the parked one */
    const presentOn = (): void => {
      c.set('here', 1);
      if (!body || f['alive'] !== 1) c.verb(V.body, F.origin.x, F.origin.z); else c.verb(V.hidden, 0);
    };
    const presentOff = (): void => {
      c.set('here', 0);
      if (body) { if (f['alive'] === 1) c.verb(V.hidden, 1); else { c.verb(V.retire, -1); body = false; } }
      clearAdds(); hideTells(); placeHazards(false, null);
      c.set('sealed', 0); c.set('mode', modeOf(N.idle));
      lightOff();
    };
    const dt = f['dt'] ?? 0, t = f['arg'] ?? 0, stage = f['stage'] ?? 0, fighting = f['flag'] === 1;
    const again = (next: number): void => { c.verb(V.again, next); };
    void has;

    switch (signal) {
      case 'presence': {
        const d = Math.hypot(player.x - F.origin.x, player.z - F.origin.z), state = f['boss'] ?? 0, available = (f['night'] ?? 0) > 0.5;
        if (state === 0) { if (available && d < row.presence.enter) { if (c.get('here') !== 1) presentOn(); c.verb(V.arm, 1, 0); } }
        else if ((state === 1 || state === 5) && (d > row.presence.leave || !available)) { c.verb(V.arm, 0, 0); if (c.get('here') === 1) presentOff(); }
        break;
      }
      case 'seal': c.set('sealed', t === 1 ? 1 : 0); break;
      case 'guard': { const on = t === 1; c.set('invuln', on ? 1 : 0); c.verb(V.shield, on ? 1 : 0); if (on && body) c.set('lockHp', c.field('hp')); break; }
      case 'clamp': if (body) { const hp = Math.max(1, Math.round(c.field('maxHp') * t)); c.verb(V.hp, hp); c.set('lockHp', hp); } break;
      case 'hit': {
        let mul: number;
        const mode = modeName();
        if (c.get('invuln') === 1 || mode === N.idle) mul = F.damage.invulnerable;
        else {
          c.set('rib.x', c.field('headX')); c.set('rib.y', c.field('headY')); c.set('rib.z', c.field('headZ'));
          const near = Math.hypot(c.field('hitX') - c.field('headX'), c.field('hitY') - c.field('headY'), c.field('hitZ') - c.field('headZ')) < rows.weak * c.field('scale');
          mul = near ? (c.get('open') > F.damage.opening ? F.damage.weakOpen : F.damage.weakClosed) : F.modes[mode]?.damage ?? 1;
        }
        c.verb(V.multiplier, mul);
        break;
      }
      case 'reset': {
        const phase = t;
        if (stage === 0) {
          c.set('phase', phase); c.set('won', 0);
          if (c.get('here') !== 1) presentOn();
          else if (!body || f['alive'] !== 1) c.verb(V.body, F.origin.x, F.origin.z);
          again(1);
        } else if (stage === 1) {
          c.verb(V.decide, 1, 0); c.verb(V.decide, 0, 0); c.verb(V.decide, 2, phase);
          c.verb(V.hp, Math.max(1, Math.round(c.field('maxHp') * (F.phases[phase]?.at ?? 1))));
          c.verb(V.steer, 0, 0, 1); c.verb(V.look, 0, 0); c.verb(V.cancel);
          clearAdds(); hideTells();
          again(2);
        } else {
          placeHazards(phase >= F.hazards.fromPhase, null);
          glowTo(F.reset.glow); c.set('open', 0); c.set('darkK', 0); c.set('mode', modeOf(N.idle));
          c.set('strikeCd', F.reset.strikeCd); c.set('burstCd', F.reset.burstCd); c.set('summonCd', F.reset.summonCd);
          writeDecision();
        }
        break;
      }
      case 'intro': {
        const short = f['flag'] === 1;
        if (!body) { c.verb(V.focus, F.origin.x, rows.ground(F.origin.x, F.origin.z) + F.intro.absentHeight, F.origin.z); break; }
        const len = short ? F.intro.short : F.intro.long;
        if (modeName() !== N.intro) { c.set('mode', modeOf(N.intro)); c.set('modeT', 0); }
        c.set('modeT', t);
        glowTo(Math.max(F.reset.glow, smoothstep(t, F.intro.glowStart, len * F.intro.glowEnd)));
        c.verb(V.look, Math.min(1, t / (len * F.intro.lookEnd)), 1);
        if (t > len * F.intro.roarAt && t - F.intro.crossingStep <= len * F.intro.roarAt) c.view(view(ROAMING_VIEW.roar), [c.field('bodyX'), c.field('bodyY'), c.field('bodyZ')]);
        lightOn();
        break;
      }
      case 'begin': {
        const phase = t;
        c.set('phase', phase); glowTo(F.begin.glow);
        writeDecision(); if (body) { c.verb(V.decide, 2, phase); c.verb(V.decide, 1, 1); }
        lightOn();
        if (phase >= F.hazards.fromPhase && addsN() === 0) c.set('summonCd', F.begin.summonDelay);
        break;
      }
      case 'phase': {
        const phase = t;
        c.set('phase', phase); if (body) c.verb(V.decide, 2, phase);
        hideTells(); laneCancel(0);
        const enter = F.phases[phase]?.enter;
        if (enter !== undefined) {
          if (enter.drop === true && body) placeHazards(true, c.field('bodyYaw'));
          if (enter.summonDelay !== undefined) c.set('summonCd', enter.summonDelay);
          setMode(enter.mode);
          if (enter.resetChain === true) c.set('chain', 0);
        }
        break;
      }
      case 'victory': {
        if (stage === 0) {
          c.set('won', 1); c.set('mode', modeOf(N.dead));
          hideTells(); laneCancel(0);
          for (const r of addList()) { if (addAlive(r.handle)) { const at = addAt(r.handle); c.view(view(ROAMING_VIEW.add), [0, at.x, at.y, at.z]); c.verb(V.retire, r.handle); } else c.verb(V.retire, r.handle, 1); laneCancel(r.lane); }
          setAdds([]);
          again(1);
        } else { placeHazards(false, null); glowTo(F.victoryGlow); lightOff(); }
        break;
      }
      case 'update': update(); break;
      default: break;
    }
    const values = c.out();
    return { values, accept: () => undefined };

    // ── the step (RoamingCore.update and RoamingGoals.fight), in rounds ──
    function update(): void {
      if (stage === 0) {
        if (body) { c.verb(V.decide, 1, fighting ? 1 : 0); c.verb(V.decide, 2, c.get('phase')); }
        c.set('sealK', clamp01(c.get('sealK') + (c.get('sealed') === 1 ? dt / F.seal.inSeconds : -dt / F.seal.outSeconds)));
        c.set('darkK', clamp01(c.get('darkK') + ((F.phases[c.get('phase')]?.darkness === true && c.get('won') !== 1 && c.get('sealed') === 1) ? dt / F.seal.darkIn : -dt / F.seal.darkOut)));
        // the room's views (native.ts views.room)
        if (c.get('light') === 1 && body) {
          if (c.get('darkK') <= 0.5) { c.set('rib.x', c.field('headX')); c.set('rib.y', c.field('headY')); c.set('rib.z', c.field('headZ')); }
          c.view(view(ROAMING_VIEW.light), [1, c.get('rib.x'), c.get('rib.y'), c.get('rib.z'), c.get('glow'), c.get('open')]);
        }
        if (c.get('sealK') !== c.get('sealWas') || c.get('darkK') !== c.get('darkWas')) { c.set('sealWas', c.get('sealK')); c.set('darkWas', c.get('darkK')); c.view(view(ROAMING_VIEW.room), [c.get('sealK'), c.get('darkK')]); }
        for (let j = 0; j <= ADD_LANES; j++) {
          const state = laneState(j); if (state === 0) continue;
          const width = laneSpec(j).shape.kind === 'lane' ? (laneSpec(j).shape as { width: number }).width : 0;
          c.view(view(ROAMING_VIEW.lane), [j, state, c.get(lane(j, 'elapsed')), c.get(lane(j, 'tell')), c.get(lane(j, 'x0')), c.get(lane(j, 'z0')), c.get(lane(j, 'x1')), c.get(lane(j, 'z1')), width, t]);
        }
        if (c.get('here') === 1 && body) c.view(view(ROAMING_VIEW.rig), [c.get('glow'), c.get('open'), c.get('phase') < F.hazards.fromPhase ? 1 : 0]);
        again(1);
        return;
      }
      if (stage === 1) {
        // the hazards' fall and burn: each burning one asks its contact (an answer the next round reads)
        let asked = false;
        for (let i = 0; i < HAZARDS; i++) {
          const fallT = c.get(`haz.${i}.fallT`);
          if (fallT < 0) continue;
          if (fallT < 1) { const next = Math.min(1, fallT + dt / F.hazards.fallSeconds); c.set(`haz.${i}.fallT`, next); hazardView(i, t, next >= 1 ? 'land' : 'fall'); continue; }
          hazardView(i, t, 'burn');
          c.set(`haz.${i}.inside`, -1);
          if (fighting && c.get('won') !== 1 && body) {
            c.verb(V.touch, LANTERN, 0, slot(`haz.${i}.inside`), -1, 4 | 8); c.verb(V.more, c.get(`haz.${i}.x`), c.get(`haz.${i}.y`), c.get(`haz.${i}.z`)); asked = true;
          }
        }
        if (asked || body) again(2);
        return;
      }
      if (stage === 2) {
        for (let i = 0; i < HAZARDS; i++) {
          const inside = c.get(`haz.${i}.inside`);
          if (inside === -1 || c.get(`haz.${i}.fallT`) < 1) continue;
          c.set(`haz.${i}.inside`, 0);
          if (inside !== 1) { c.set(`haz.${i}.acc`, 0); continue; }
          let acc = c.get(`haz.${i}.acc`) + dt, bites = 0; while (acc >= F.hazards.every) { acc -= F.hazards.every; bites++; }
          c.set(`haz.${i}.acc`, acc);
          if (bites > 0) c.verb(V.touch, -1, 0, 0, F.hazards.damage * bites, 1);
        }
        if (!body) return;
        if (c.get('invuln') === 1 && c.field('hp') < c.get('lockHp')) c.verb(V.hp, c.get('lockHp'));
        if (c.get('sealed') === 1) softWall();
        if (!fighting || f['alive'] !== 1) { c.set('open', Math.max(0, c.get('open') - dt * F.opening.inactiveRate)); return; }
        fightA();
        again(3);
        return;
      }
      if (stage === 3) { fightB(); again(4); return; }
      if (stage === 4) { tickAdds(0, 2); again(5); return; }
      tickAdds(2, ADD_LANES);
      const kx = c.field('bodyX'), kz = c.field('bodyZ'), kd = Math.hypot(kx - F.origin.x, kz - F.origin.z);
      if (kd > F.arena.leash) { c.verb(V.position, F.origin.x + (kx - F.origin.x) / kd * F.arena.leash, F.origin.z + (kz - F.origin.z) / kd * F.arena.leash); laneRecoverNow(0); }
    }
    function softWall(): void {
      const dx = player.x - F.origin.x, dz = player.z - F.origin.z, d = Math.hypot(dx, dz), A = F.arena;
      const push = d <= A.wall ? 0 : A.shoveBase + A.shoveGain * Math.min(1, (d - A.wall) / A.shoveSpan);
      if (push > 0 && d > A.epsilon) c.verb(V.player, 1, F.origin.x + dx / d * (d + A.shoveDistance), F.origin.z + dz / d * (d + A.shoveDistance), push);
      // the clamp moves the target now: the rest of this call reads it where it was put
      if (d > A.fog - A.wallPad) { player.x = F.origin.x + dx / d * (A.fog - A.clampPad); player.z = F.origin.z + dz / d * (A.fog - A.clampPad); c.verb(V.player, 2, player.x, player.z); }
    }
    /** fight(), up to the waves: the guest's mode and request, the look, the opening */
    function fightA(): void {
      const next = D.modes[m(D.mode)];
      if (next === undefined) throw new Error('Invalid guest encounter mode');
      if (next !== modeName()) {
        setMode(next);
        if (next === N.strike) { action(F.strike.action); c.verb(V.attack, F.strike.clip.duration); }
        if (next === N.burst) { action(F.burst.action); c.verb(V.attack, F.burst.clip.duration); }
        if (next === N.summon) { action(F.summon.action); c.verb(V.attack, F.summon.clip.duration); }
      }
      c.set('modeT', m(D.modeT)); c.set('strikeCd', m(D.strikeCd)); c.set('burstCd', m(D.burstCd)); c.set('summonCd', m(D.summonCd)); c.set('chain', m(D.chain));
      const request = m(D.request);
      if (!Number.isInteger(request) || request < 0 || request > 4) throw new Error('Invalid guest arena request');
      setMark(D.request, 0);
      if (request === 1) { tellHide(); c.verb(V.touch, SWEEP, 0, 0, -1, 0); }
      if (request === 2) {
        tellHide();
        c.view(view(ROAMING_VIEW.burst), [c.field('bodyX'), c.field('bodyY'), c.field('bodyZ')]);
        const n = F.phases[c.get('phase')]?.rings ?? 1;
        for (let i = 0; i < RINGS; i++) { c.set(`ring.${i}.on`, i < n ? 1 : 0); c.set(`ring.${i}.r`, F.burst.radius); c.set(`ring.${i}.hit`, 0); c.set(`ring.${i}.delay`, i * F.rings.gap); }
      }
      if (request === 3) callAdds(F.summon.count);
      if (request === 4 && !laneBusy(0)) {
        action(F.lanes.action); laneStart(0, 0, { x: c.field('bodyX'), z: c.field('bodyZ') }, player.x, player.z, F.lanes.tell);
        c.view(view(ROAMING_VIEW.roar), [c.field('bodyX'), c.field('bodyY'), c.field('bodyZ')]);
      }
      c.set('tellTime', t); c.verb(V.look, 1, 1);
      const mode = modeName(), wantOpen = mode === F.opening.mode || (mode === F.opening.lanesMode && laneState(0) === 3) ? 1 : 0;
      c.set('open', clamp01(c.get('open') + (wantOpen > c.get('open') ? dt * F.opening.inRate : -dt * F.opening.outRate)));
    }
    /** fight(), the waves on: the rings, the boss's lane, the tell, the guest's fields written back */
    function fightB(): void {
      const k = { x: c.field('bodyX'), z: c.field('bodyZ') };
      const pd = Math.hypot(player.x - F.origin.x, player.z - F.origin.z) < F.arena.fog ? Math.hypot(player.x - k.x, player.z - k.z) : Infinity;
      for (let i = 0; i < RINGS; i++) {
        if (c.get(`ring.${i}.on`) !== 1) { ringView(i, t, null); continue; }
        const delay = c.get(`ring.${i}.delay`);
        if (delay > 0) { c.set(`ring.${i}.delay`, delay - dt); continue; }
        const r = c.get(`ring.${i}.r`) + dt * F.rings.speed; c.set(`ring.${i}.r`, r);
        ringView(i, t, k);
        if (c.get(`ring.${i}.hit`) !== 1 && pd !== Infinity) { c.verb(V.touch, ROOTS, 0, slot(`ring.${i}.hit`), -1, 1 | 2); c.verb(V.more, r); }
        if (r > F.arena.fog) { c.set(`ring.${i}.on`, 0); ringView(i, t, null); }
      }
      if (laneBusy(0)) laneUpdate(0, 0, { alive: f['alive'] === 1, x: k.x, z: k.z }, dt);
      const mode = modeName(), telling = mode === N.strike ? F.strike : mode === N.burst ? F.burst : undefined;
      if (telling !== undefined) {
        const u = Math.min(1, c.get('modeT') / telling.clip.duration), tell = telling.tell;
        c.set('telling', 1);
        c.view(view(ROAMING_VIEW.tell), [k.x, k.z, telling.radius, tell[0] + tell[1] * u * (tell[2] + tell[3] * Math.sin(t * tell[4])), c.get('tellTime')]);
      }
      let ringsOn = 0; for (let i = 0; i < RINGS; i++) if (c.get(`ring.${i}.on`) === 1) ringsOn = 1;
      setMark(D.rings, ringsOn); setMark(D.adds, aliveAdds()); setMark(D.lane, laneBusy(0) ? 1 : 0);
    }
    function callAdds(n: number): void {
      // an add stood this call is alive, though the frame (read before the call) does not know it yet
      const born = new Set<number>(), alive = (h: number): boolean => born.has(h) || addAlive(h);
      for (let i = 0; i < n; i++) {
        const list = addList();
        let free = -1; for (let j = 1; j <= ADD_LANES; j++) if (!list.some(r => r.lane === j && alive(r.handle))) { free = j; break; }
        if (free < 0) break;
        const ang = draw('rng.call') * Math.PI * 2, x = F.origin.x + Math.sin(ang) * F.adds.radius, z = F.origin.z + Math.cos(ang) * F.adds.radius;
        // the lane's fallen add is forgotten first, so the new one takes the lowest handle
        const kept = list.filter(r => { if (r.lane !== free) return true; c.verb(V.retire, r.handle, 1); return false; });
        let handle = 0; while (kept.some(r => r.handle === handle)) handle++;
        c.verb(V.add, i, x, z, headingTo(x, z, player.x, player.z));
        setAdds([...kept, { handle, lane: free, mode: 0 }]); born.add(handle);
        c.view(view(ROAMING_VIEW.add), [1, x, rows.ground(x, z), z]);
      }
    }
    /** tickAdds over the list's adds [from, to) */
    function tickAdds(from: number, to: number): void {
      const list = addList();
      for (let k = from; k < Math.min(to, list.length); k++) {
        const r = list[k]; if (r === undefined) continue;
        const who = r.handle + 1;
        if (!addAlive(r.handle)) { laneCancel(r.lane); continue; }
        const a = addAt(r.handle);
        c.verb(V.who, who); c.verb(V.look, 1, 1); c.verb(V.who, 0);
        if (r.mode === 1) { laneUpdate(r.lane, who, { alive: true, ...a }, dt); if (!laneBusy(r.lane)) c.set(`add.${k}.mode`, 0); }
        else {
          const d = Math.hypot(player.x - a.x, player.z - a.z);
          c.verb(V.who, who); c.verb(V.steer, headingTo(a.x, a.z, player.x, player.z), d > F.adds.far ? F.adds.fast : d > F.adds.near ? F.adds.slow : 0, F.adds.turn); c.verb(V.who, 0);
          if (d < F.adds.chargeRange && draw('rng.charge') < dt * F.adds.rate) { laneStart(r.lane, who, a, player.x, player.z, F.adds.tell); c.set(`add.${k}.mode`, 1); }
        }
        const ad = Math.hypot(a.x - F.origin.x, a.z - F.origin.z), leash = F.arena.wall + F.adds.leashPad;
        if (ad > leash) { c.verb(V.who, who); c.verb(V.position, F.origin.x + (a.x - F.origin.x) / ad * leash, F.origin.z + (a.z - F.origin.z) / ad * leash); c.verb(V.who, 0); }
      }
    }
  } };
}

/** The entries the law answers, by id (the reference program's signal names). */
export const GROUND_LAW_ENTRIES: readonly string[] = Object.keys(BRAIN_ENTRIES);
