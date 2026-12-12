import { MathUtils } from 'three';
import { BRAIN_VERBS as V, type Brain } from '@wildshard/format/encounterBrain';
import type { Hazard } from '@wildshard/format/bossArena';
import { Rng } from '@wildshard/format/seededRng';
import type { BrainProgram } from '../../src/server/engine/ai/encounterBrain';
import type { BossEffect, BossModeRow, BossViewCall, PhasedBossRow } from '../../src/server/game/boss/bossPhase';

/**
 * HOST-AUDIT HA18: the fixed-arena law (`bossPhase.ts` `fixedPhasedBossFight`) re-expressed as an in-step encounter
 * brain over the brain frame: memory slots in, memory and ordered verbs out, the shared stream borrowed. It is the
 * reference the compare holds against the old law, and the shape Nalati's AssemblyScript King module translates line
 * for line (flat numeric memory, no closures over bodies). Every port call of the law is a verb here, in the law's order;
 * the entries that write more verbs than one call holds are split with `again` at points where the law has no draw.
 */
export const LAW_ADD_SLOTS = 6;
const SCALARS = ['mode', 'phase', 'invuln', 'lockHp', 'modeT', 'comboLeft', 'comboCd', 'burstCd', 'glow', 'glint', 'plaques',
  'chestOpen', 'headHp', 'lastHp', 'lastHeadHit', 'waves', 'waveT', 'streamT', 'beamOn', 'beamA', 'beamDir', 'beamKingCd',
  'beamK', 'victoryT', 'shieldShown', 'addSeq'] as const;
type Scalar = typeof SCALARS[number];
type FrameField = 'arg' | 'flag' | 'dt' | 'stage' | 'present' | 'bodyX' | 'bodyY' | 'bodyZ' | 'bodyYaw' | 'hp' | 'maxHp' | 'alive' | 'hidden'
  | 'attackPhase' | 'scale' | 'headX' | 'headY' | 'headZ' | 'playerX' | 'playerY' | 'playerZ' | 'floorBody' | 'hitX' | 'hitY' | 'hitZ';
/** The call's fields by name (`BRAIN_FIELDS`), and the memory, marks and add slots by their generated names. */
type Frame = Readonly<Partial<Record<FrameField, number>>> & Readonly<Record<string, number>>;
/** The memory as the call works on it: the scalars by name, the rings, pours and add slots by their generated names. */
type Memory = Record<Scalar, number> & Record<string, number>;

/** The law's fields every effect, phase and reset writes on the body: its marks. */
function marksOf(row: PhasedBossRow): string[] {
  const names = new Set<string>(Object.values(row.fields));
  const add = (mem: Readonly<Record<string, number>> | undefined): void => { for (const key of Object.keys(mem ?? {})) names.add(key); };
  const effect = (e: BossEffect | undefined): void => { add(e?.mem); };
  add(row.reset.mem); add(row.begin.mem); names.add(row.crown.field); effect(row.crown.effect); effect(row.adds.cleared.effect);
  for (const mode of Object.values(row.modes)) { effect(mode.enter); for (const out of mode.timeouts ?? []) effect(out.effect); }
  for (const phase of row.phases) { add(phase.mem); add(phase.resume?.mem); if (phase.enter?.roar?.shed) names.add(phase.enter.roar.shed.field); }
  return [...names].sort();
}

/** The brain row, its driven hazards (a ring each, the pour, the sweep) and the reference program for a law row. */
export function phasedLawBrain(row: PhasedBossRow, program = 'phased-law'): { brain: Brain; hazards: Hazard[]; reference: BrainProgram } {
  const modes = Object.keys(row.modes), marks = marksOf(row);
  const rings = Array.from({ length: row.rings.count }, (_, i) => i), spots = row.pour.spots.map((_, i) => i);
  const initial: Record<string, number> = {
    mode: modes.indexOf(row.modeNames.rest), phase: 0, invuln: 0, lockHp: 0, modeT: 0, comboLeft: 0, comboCd: 1.5, burstCd: 6,
    glow: 0, glint: 0, plaques: 0, chestOpen: 0, headHp: row.crown.hp, lastHp: 0, lastHeadHit: 0, waves: 0, waveT: 0,
    streamT: row.pour.reset, beamOn: 0, beamA: row.sweep.start, beamDir: 1, beamKingCd: 0, beamK: 0, victoryT: -1, shieldShown: 0, addSeq: 0,
  };
  const memory = [...SCALARS.map(field => ({ field, initial: initial[field] ?? 0 })),
    ...rings.flatMap(i => ['r', 'delay', 'active', 'cx', 'cz'].map(key => ({ field: `ring${i}.${key}`, initial: 0 }))),
    ...spots.flatMap(i => ['st', 't'].map(key => ({ field: `pour${i}.${key}`, initial: 0 }))),
    ...Array.from({ length: LAW_ADD_SLOTS }, (_, h) => ['seq', 'niche', 'dead'].map(key => ({ field: `slot${h}.${key}`, initial: 0 }))).flat()];
  const R = row.rings, P = row.pour, W = row.sweep;
  const hazards: Hazard[] = [
    ...rings.map(i => ({ id: `ring.${i}`, shape: 'ring', drive: 'brain', strike: R.strike, band: R.band, jump: R.jump,
      push: { speed: R.push, seconds: R.pushTime }, once: true, damage: R.damage }) as Hazard),
    { id: 'pour', shape: 'disc', drive: 'brain', strike: P.strike, chance: P.hitRate, damage: P.damage } as Hazard,
    { id: 'sweep', shape: 'disc', drive: 'brain', strike: W.strike, every: W.every, damage: W.damage } as Hazard,
  ];
  const brain: Brain = { program, think: 0.1, verbs: 24, memory, marks, views: [...row.views], lines: [], strikes: [] };
  const lines: string[] = brain.lines;
  const lineOf = (text: string): number => { let i = lines.indexOf(text); if (i < 0) { i = lines.length; lines.push(text); } return i; };
  // Every line the law can speak, in a fixed order, so the row is whole before the first call
  for (const text of [row.attacks.burst.lines[0], row.attacks.burst.lines[1], row.hits.armour.line, row.sweep.boss.line, row.crown.effect.line,
    row.adds.cleared.effect.line, ...Object.values(row.modes).flatMap(m => [m.enter?.line, ...(m.timeouts ?? []).map(t => t.effect?.line)]),
    ...row.phases.map(p => p.enter?.line)]) if (text !== undefined) lineOf(text);
  const reference: BrainProgram = {
    prepare: (signal, observations, random) => {
      const draws = new Rng(0);
      if (random !== undefined) draws.restore(random.snapshot());
      const values = new LawCall(row, brain, modes, observations, () => draws.next()).run(signal);
      return { values, accept: () => { if (random !== undefined) random.restore(draws.snapshot()); } };
    },
  };
  return { brain, hazards, reference };
}

/** One call of the law: the memory and frame it read, the verbs it writes, the memory it leaves. */
class LawCall {
  private readonly verbs: number[][] = [];
  private readonly s = {} as Memory;
  private readonly mem: Record<string, number> = {};
  private readonly body: { x: number; z: number; yaw: number; hp: number; ap: number };
  private readonly R: PhasedBossRow['rings']; private readonly P: PhasedBossRow['pour']; private readonly W: PhasedBossRow['sweep'];
  constructor(private readonly row: PhasedBossRow, private readonly brain: Brain, private readonly modes: readonly string[],
    private readonly f: Frame, private readonly rng: () => number) {
    for (const slot of brain.memory) this.s[slot.field] = f[slot.field] ?? slot.initial;
    brain.marks.forEach((field, i) => { this.mem[field] = f[`mark.${i}`] ?? 0; });
    this.body = { x: f.bodyX ?? 0, z: f.bodyZ ?? 0, yaw: f.bodyYaw ?? 0, hp: f.hp ?? 0, ap: f.attackPhase ?? -1 };
    this.R = row.rings; this.P = row.pour; this.W = row.sweep;
  }

  run(signal: string): Record<string, number> {
    const f = this.f, stage = f.stage ?? 0;
    switch (signal) {
      case 'think': this.think(); break;
      case 'act': this.act(); break;
      case 'hit': this.hit(); break;
      case 'update': this.update(stage); break;
      case 'reset': this.reset(stage); break;
      case 'intro': this.intro(); break;
      case 'begin': this.begin(); break;
      case 'phase': this.enterPhase(); break;
      case 'victory': this.victory(); break;
      case 'clamp': this.clamp(); break;
      case 'guard': this.guard(); break;
      default: throw new Error(`phased law: no entry ${signal}`);
    }
    // The bar shimmers while the mode is shielded; the host keeps the flag between calls
    const shielded = this.modeRow().shielded ? 1 : 0;
    if (shielded !== this.s.shieldShown) { this.verb(V.shield, shielded); this.s.shieldShown = shielded; }
    if (this.verbs.length > this.brain.verbs) throw new Error(`phased law: ${signal} stage ${stage} wrote ${this.verbs.length} verbs`);
    const out: Record<string, number> = {};
    for (const slot of this.brain.memory) {
      const next = this.s[slot.field]!;
      if (!Object.is(next, this.f[slot.field] ?? slot.initial)) out[slot.field] = next;
    }
    this.verbs.forEach((verb, i) => { out[`verb.${i}`] = verb[0]!; verb.slice(1).forEach((value, k) => { out[`verb.${i}.${k + 1}`] = value; }); });
    return out;
  }

  // ---- verbs ----
  private verb(id: number, ...args: number[]): void { this.verbs.push([id, ...args]); }
  private view(name: string, ...args: number[]): void {
    const index = this.brain.views.indexOf(name);
    if (index < 0) throw new Error(`phased law: view ${name} is not declared`);
    this.verb(V.view, index, args.length, ...args.slice(0, 3));
    if (args.length > 3) this.verb(V.more, ...args.slice(3));
  }
  private views(calls: readonly BossViewCall[] | undefined): void { for (const [name, ...args] of calls ?? []) this.view(name, ...args); }
  private mark(field: string, value: number): void { this.mem[field] = value; this.verb(V.mark, this.brain.marks.indexOf(field), value); }
  private marks(mem: Readonly<Record<string, number>> | undefined): void { for (const [key, value] of Object.entries(mem ?? {})) this.mark(key, value); }
  private line(text: string): void { const i = this.brain.lines.indexOf(text); if (i < 0) throw new Error(`phased law: line ${text}`); this.verb(V.line, i); }
  private steer(yaw: number, speed: number, turn: number): void { this.verb(V.steer, yaw, speed, turn); }
  private cancel(): void { this.body.ap = -1; this.verb(V.cancel); }
  private attack(seconds: number): void { this.body.ap = 0; this.verb(V.attack, seconds); }

  // ---- the law's reads ----
  private get present(): boolean { return this.f.present === 1; }
  private modeRow(name = this.modes[this.s.mode!]!): BossModeRow { const m = this.row.modes[name]; if (m === undefined) throw new Error(`phased law: no mode ${name}`); return m; }
  private modeName(): string { return this.modes[this.s.mode!]!; }
  private setMode(name: string): void { const i = this.modes.indexOf(name); if (i < 0) throw new Error(`phased law: no mode ${name}`); this.s.mode = i; }
  private enraged(): boolean { return this.s.phase! >= this.row.enragedFrom; }
  private pick<T>(pair: readonly [T, T]): T { return this.enraged() ? pair[1] : pair[0]; }
  private setCooldown(key: string, value: number): void { if (key === 'combo') this.s.comboCd = value; else if (key === 'burst') this.s.burstCd = value; else throw new Error(`phased law: no cooldown ${key}`); }
  /** The used add slots in the order they stood (the law's list order). */
  private slots(): number[] {
    const used: number[] = [];
    for (let h = 0; h < LAW_ADD_SLOTS; h++) if (this.s[`slot${h}.seq`]! > 0) used.push(h);
    return used.sort((a, b) => this.s[`slot${a}.seq`]! - this.s[`slot${b}.seq`]!);
  }
  private free(h: number): void { this.s[`slot${h}.seq`] = 0; this.s[`slot${h}.niche`] = 0; this.s[`slot${h}.dead`] = 0; }

  private spawnWave(): void {
    const A = this.row.adds, o = this.row.origin, pair = this.s.waves! % 2 === 0 ? A.pairs[0] : A.pairs[1];
    for (const i of pair) {
      const n = A.spots[i];
      if (!n) continue;
      const sx = Math.sign(n.x);
      this.verb(V.add, i, o.x + (n.x + sx * A.push), o.z + n.z, n.yaw);
      this.view('adds.spot', i, 0);
      let h = 0; while (h < LAW_ADD_SLOTS && this.s[`slot${h}.seq`]! > 0) h++;
      if (h === LAW_ADD_SLOTS) throw new Error('phased law: more adds than slots');
      this.s.addSeq = this.s.addSeq! + 1; this.s[`slot${h}.seq`] = this.s.addSeq; this.s[`slot${h}.niche`] = i; this.s[`slot${h}.dead`] = 0;
    }
    this.s.waves = this.s.waves! + 1; this.s.waveT = 0;
  }

  private apply(to: string, e: BossEffect | undefined): void {
    this.setMode(to); this.s.modeT = e?.modeT ?? 0;
    if (e === undefined) return;
    if (e.cancel === true) this.cancel();
    this.marks(e.mem);
    if (e.yaw !== undefined) { this.body.yaw = e.yaw; this.verb(V.yaw, e.yaw); }
    if (e.motion) this.steer(e.motion[0], e.motion[1], e.motion[2]);
    if (e.lockHp === true) this.s.lockHp = this.body.hp;
    this.views(e.views);
    if (e.wave === true) this.spawnWave();
    for (const [key, value] of Object.entries(e.cooldowns ?? {})) this.setCooldown(key, value);
    if (e.line !== undefined) this.line(e.line);
  }
  private enter(to: string): void { if (this.present) this.apply(to, this.modeRow(to).enter); }

  private startStrike(i: number): void {
    const F = this.row.fields, c = this.row.attacks.combo, o = this.row.origin;
    this.mark(F.act, c.act); this.mark(F.strike, i); this.mark(F.hitDone, 0);
    this.s.comboLeft = this.s.comboLeft! - 1;
    this.attack(this.pick(c.seconds));
    this.s.glint = 1;
    if (c.cuts[i]?.painted === true) this.view('strike.arc', this.body.x, this.mem[F.floorY] ?? o.y, this.body.z, this.body.yaw);
  }

  private fightTick(dist: number, toPlayer: number): void {
    const F = this.row.fields, atk = this.row.attacks, b = atk.burst, c = atk.combo;
    if (this.body.ap >= 0) return;
    if (this.s.burstCd! <= 0 && dist < b.max && dist > b.min) { this.mark(F.act, b.act); this.mark(F.hitDone, 0); this.attack(this.pick(b.seconds)); return; }
    if (dist <= c.reach + c.engage && this.s.comboCd! <= 0) { this.s.comboLeft = this.pick(c.count); this.startStrike(0); return; }
    this.steer(toPlayer, dist > atk.chase.stop ? this.pick(atk.chase.speed) : 0, atk.chase.turn);
  }

  private fireRings(n: number): void {
    for (let i = 0; i < n; i++) {
      if (i >= this.R.count) continue;
      this.s[`ring${i}.active`] = 1; this.s[`ring${i}.r`] = this.R.start; this.s[`ring${i}.delay`] = i * this.R.gap;
      this.s[`ring${i}.cx`] = this.body.x; this.s[`ring${i}.cz`] = this.body.z;
      // the ring's contact latch re-arms with it
      this.verb(V.hazardOff, i, 1);
    }
    const lines = this.row.attacks.burst.lines;
    this.line(n > 1 ? lines[1] : lines[0]);
  }

  private think(): void {
    const f = this.f, row = this.row, F = row.fields, o = row.origin, rest = row.rest, mode = this.modeRow(), dt = f.dt!;
    if (!this.present) return;
    const lx = this.body.x - o.x, lz = this.body.z - o.z;
    const inRest = Math.abs(lx - rest.x) < rest.halfW - rest.inset && Math.abs(lz - rest.z) < rest.halfL - rest.inset;
    this.mark(F.floorY, inRest ? o.y + rest.plinth + rest.lift : f.floorBody!);
    this.verb(V.look, mode.look, 1);
    const dx = f.playerX! - this.body.x, dz = f.playerZ! - this.body.z, dist = Math.hypot(dx, dz), toPlayer = Math.atan2(dx, dz);
    this.s.comboCd = this.s.comboCd! - dt; this.s.burstCd = this.s.burstCd! - dt;
    const motion = mode.motion;
    switch (motion.kind) {
      case 'hold': this.steer(this.body.yaw, 0, 1); break;
      case 'fight': this.fightTick(dist, toPlayer); break;
      case 'goto': {
        if (this.body.ap >= 0 && this.body.ap < 1) { this.steer(toPlayer, 0, motion.roarTurn); break; }
        if (this.body.ap >= 1) this.cancel();
        const sx = o.x + row.shieldSpot.x, sz = o.z + row.shieldSpot.z;
        const hx = sx - this.body.x, hz = sz - this.body.z, hd = Math.hypot(hx, hz);
        if (hd < motion.arrive || this.s.modeT! > 2 * Math.SQRT2 * row.bounds / motion.speed) this.enter(motion.next);
        else this.steer(Math.atan2(hx, hz), motion.speed, motion.turn);
        break;
      }
      case 'face': this.steer(motion.yaw ?? toPlayer, 0, motion.turn); break;
      default: break;
    }
    const lim = row.bounds;
    const x = MathUtils.clamp(this.body.x, o.x - lim, o.x + lim), z = MathUtils.clamp(this.body.z, o.z - lim, o.z + lim);
    if (x !== this.body.x || z !== this.body.z) { this.body.x = x; this.body.z = z; this.verb(V.position, x, z); }
  }

  private act(): void {
    const f = this.f, row = this.row, F = row.fields, atk = row.attacks, b = atk.burst, cb = atk.combo;
    if (!this.present || this.modeName() !== row.modeNames.fight || this.body.ap < 0) return;
    const which = this.mem[F.act] ?? 0, phase = this.body.ap;
    const dx = f.playerX! - this.body.x, dz = f.playerZ! - this.body.z, dist = Math.hypot(dx, dz), toPlayer = Math.atan2(dx, dz);
    this.steer(toPlayer, 0, phase < atk.commit.windup ? atk.commit.turn[0] : atk.commit.turn[1]);
    if (which === cb.act) {
      const i = this.mem[F.strike] ?? 0;
      if (phase >= cb.hitAt && this.mem[F.hitDone] !== 1) {
        this.mark(F.hitDone, 1);
        this.view('strike.arc.off');
        let off = toPlayer - this.body.yaw; off = Math.atan2(Math.sin(off), Math.cos(off));
        const cut = cb.cuts[i] ?? cb.cuts[0];
        if (cut !== undefined && dist <= cb.reach * cut.reachMul && Math.abs(off) < cut.arc && f.playerY! < f.bodyY! + cb.above) {
          this.verb(V.contact, i, cb.cuts[i]?.damage ?? cut.damage, cut.shove);
        }
      }
      if (phase >= 1) {
        this.cancel();
        if (this.s.comboLeft! > 0 && dist < cb.reach + cb.chain) this.startStrike(i + 1);
        else { this.s.comboLeft = 0; this.s.comboCd = this.pick(cb.rest); this.mark(F.act, 0); }
      }
    } else if (which === b.act) {
      this.s.glow = Math.min(1, phase / b.fireAt);
      if (phase >= b.fireAt && this.mem[F.hitDone] !== 1) { this.mark(F.hitDone, 1); this.fireRings(this.pick(b.rings)); }
      if (phase >= 1) {
        this.cancel(); this.mark(F.act, 0);
        const [base, spread] = this.pick(b.after);
        this.s.burstCd = base + this.rng() * spread; this.s.comboCd = Math.max(this.s.comboCd!, b.comboFloor);
      }
    } else {
      let shed: { field: string; from: number; rate: number } | undefined;
      for (const p of row.phases) if (p.enter?.roar?.act === which) { shed = p.enter.roar.shed; break; }
      if (phase >= 1) { if (shed) this.mark(shed.field, 0); this.cancel(); this.mark(F.act, 0); }
      else if (shed && phase > shed.from) this.mark(shed.field, Math.max(0, 1 - (phase - shed.from) * shed.rate));
    }
  }

  private hit(): void {
    const f = this.f, mode = this.modeRow(), H = this.row.hits;
    if (this.s.invuln === 1 || mode.damage === 0) { this.verb(V.multiplier, 0); return; }
    const soft = mode.damage;
    const dx = f.headX! - f.hitX!, dy = f.headY! - f.hitY!, dz = f.headZ! - f.hitZ!;
    if (Math.sqrt(dx * dx + dy * dy + dz * dz) < H.head[0] * f.scale! + H.head[1]) { this.s.lastHeadHit = 1; this.verb(V.multiplier, soft); return; }
    const melee = Math.hypot(f.hitX! - f.playerX!, f.hitZ! - f.playerZ!) < H.armour.melee;
    if (melee) {
      this.s.plaques = this.s.plaques! + 1;
      if (this.s.plaques === H.armour.breaks && this.s.chestOpen !== 1) { this.s.chestOpen = 1; this.line(H.armour.line); }
      this.verb(V.multiplier, soft); return;
    }
    this.verb(V.multiplier, (this.s.chestOpen === 1 ? 1 : H.armour.ranged) * soft);
  }

  private updateRings(dt: number): void {
    const R = this.R;
    for (let i = 0; i < R.count; i++) {
      if (this.s[`ring${i}.active`] !== 1) continue;
      if (this.s[`ring${i}.delay`]! > 0) { this.s[`ring${i}.delay`] = this.s[`ring${i}.delay`]! - dt; this.view('hazard.ring.off', i); continue; }
      const r = this.s[`ring${i}.r`] = this.s[`ring${i}.r`]! + R.speed * dt;
      const cx = this.s[`ring${i}.cx`]!, cz = this.s[`ring${i}.cz`]!;
      this.verb(V.hazard, i, cx, cz, r);
      this.view('hazard.ring', i, cx, cz, r);
      if (r >= R.max) { this.s[`ring${i}.active`] = 0; this.view('hazard.ring.off', i); }
    }
  }

  private updateAdds(dt: number): void {
    const A = this.row.adds, f = this.f, used = this.slots(), hadAdds = used.length > 0;
    let alive = 0;
    for (const h of used) {
      if (f[`add.${h}.alive`] === 1) { alive++; continue; }
      this.s[`slot${h}.dead`] = this.s[`slot${h}.dead`]! + dt;
      if (this.s[`slot${h}.dead`]! > A.retireAfter) { this.verb(V.retire, h, f[`add.${h}.hidden`] === 1 ? 1 : 0); this.free(h); }
    }
    if (this.modeName() === A.mode && this.present) {
      this.s.waveT = this.s.waveT! + dt;
      if (this.s.waves! % 2 === 1 && this.s.waveT! > A.reinforce && alive > 0) this.spawnWave();
      if (alive === 0 && hadAdds) {
        const e = A.cleared.effect;
        this.views(e.views);
        this.setMode(A.cleared.to); this.s.modeT = e.modeT ?? 0;
        this.marks(e.mem);
        for (const h of this.slots()) if (f[`add.${h}.hidden`] === 1) { this.verb(V.retire, h, 1); this.free(h); }
        if (e.line !== undefined) this.line(e.line);
      }
    }
  }

  private resetStreams(all: boolean): void {
    for (let i = 0; i < this.P.spots.length; i++) if (all || this.s[`pour${i}.st`] !== 0) { this.s[`pour${i}.st`] = 0; this.s[`pour${i}.t`] = 0; }
  }

  private updatePour(dt: number): void {
    const P = this.P, o = this.row.origin, pouring = this.s.phase === P.phase && this.modeName() !== this.row.modeNames.dead;
    if (pouring) {
      this.s.streamT = this.s.streamT! - dt;
      if (this.s.streamT! <= 0) {
        this.s.streamT = P.every[0] + this.rng() * P.every[1];
        const free: number[] = [];
        for (let i = 0; i < P.spots.length; i++) if (this.s[`pour${i}.st`] === 0) free.push(i);
        const pickI = free[Math.floor(this.rng() * free.length)];
        if (pickI !== undefined) { this.s[`pour${pickI}.st`] = 1; this.s[`pour${pickI}.t`] = 0; }
      }
    }
    for (let i = 0; i < P.spots.length; i++) {
      const spot = P.spots[i]!, st = this.s[`pour${i}.st`]!;
      if (st === 0) { this.view('hazard.pour.off', i); continue; }
      const t = this.s[`pour${i}.t`] = this.s[`pour${i}.t`]! + dt;
      if (st === 1) {
        this.view('hazard.pour.tell', i, t);
        if (t > P.tell) { this.s[`pour${i}.st`] = 2; this.s[`pour${i}.t`] = 0; }
      } else {
        const k = Math.min(1, t * P.fadeIn) * (1 - MathUtils.smoothstep(t, P.fadeOut[0], P.fadeOut[1]));
        this.view('hazard.pour.fall', i, k);
        this.verb(V.pile, spot.x, spot.z, P.pile.r, P.pile.rate * dt * k, P.pile.cap);
        this.verb(V.hazard, this.R.count, o.x + spot.x, o.z + spot.z, P.hitRadius);
        if (t > P.pour || !pouring) { this.s[`pour${i}.st`] = 0; this.s[`pour${i}.t`] = 0; }
      }
    }
  }

  private updateSweep(dt: number): void {
    const W = this.W, o = this.row.origin, f = this.f;
    this.s.beamK = this.s.beamK! + ((this.s.beamOn === 1 && this.modeName() !== this.row.modeNames.dead ? 1 : 0) - this.s.beamK!) * Math.min(1, dt * W.ease);
    if (this.s.beamK! < 0.01) { this.view('hazard.sweep.off'); return; }
    this.s.beamA = this.s.beamA! + this.s.beamDir! * W.speed * dt;
    if (this.s.beamA! > W.limit || this.s.beamA! < -W.limit) this.s.beamDir = this.s.beamDir! * -1;
    const a = this.s.beamA!, cx = Math.sin(a) * W.radius, cz = Math.cos(a) * W.radius * W.squash + W.offset;
    this.view('hazard.sweep', cx, cz, a, this.s.beamDir!, this.s.beamK!);
    // the player's contact is native (every); the burn on the body stays the law's, with its own clock and guard
    this.verb(V.hazard, this.R.count + 1, o.x + cx, o.z + cz, W.hitRadius);
    this.s.beamKingCd = this.s.beamKingCd! - dt;
    if (this.present && f.alive === 1 && this.s.beamKingCd! <= 0 && this.s.invuln !== 1
      && Math.hypot(this.body.x - o.x - cx, this.body.z - o.z - cz) < W.hitRadius + W.boss.extra) {
      this.s.beamKingCd = W.boss.every;
      this.verb(V.wound, W.boss.damage);
      this.line(W.boss.line);
    }
  }

  private startSweep(): void { this.s.beamOn = 1; this.s.beamA = this.W.start; this.s.beamDir = 1; }

  /** Stage 0: the body and the modes; the rings and adds. Stage 1: the pour, the sweep, the victory clock (2: the clock only). */
  private update(stage: number): void {
    const f = this.f, row = this.row, F = row.fields, o = row.origin, dt = f.dt!, t = f.arg!, fighting = f.flag === 1;
    if (stage === 0) {
      if (this.present) {
        if ((this.s.invuln === 1 || this.modeRow().shielded) && f.alive === 1 && this.body.hp < this.s.lockHp!) { this.body.hp = this.s.lockHp!; this.verb(V.hp, this.body.hp); }
        if (this.s.lastHeadHit === 1) {
          const lost = this.s.lastHp! - this.body.hp, C = row.crown;
          if (lost > 0 && f.alive === 1 && this.modeName() !== row.modeNames.dead && this.s.phase! >= C.fromPhase && (this.mem[C.field] ?? 1) > 0) {
            this.s.headHp = this.s.headHp! - lost;
            if (this.s.headHp! <= 0) { this.mark(C.field, 0); this.apply(C.to, C.effect); }
          }
          this.s.lastHeadHit = 0;
        }
        this.s.lastHp = this.body.hp;
        const G = row.glow, b = row.attacks.burst;
        this.s.glint = Math.max(0, this.s.glint! - dt * G.glintFade);
        if ((this.mem[F.act] ?? 0) !== b.act) this.s.glow = Math.max(0, this.s.glow! - dt * G.chargeFade);
        const burn = this.enraged() && this.modeName() !== row.modeNames.dead ? G.burn[0] + G.burn[1] * Math.sin(t * G.burn[2]) : 0;
        if (this.modeRow().glows) this.view('boss.glow', G.base + G.glint * this.s.glint! + G.charge * this.s.glow! + burn);
        if (this.R.count > 1 && this.s['ring1.active'] !== 1) {
          if ((this.mem[F.act] ?? 0) === b.act && this.body.ap >= 0 && this.body.ap < b.fireAt) {
            this.view('hazard.ring.tell', this.body.x, this.mem[F.floorS] ?? o.y, this.body.z, this.body.ap / b.fireAt);
          } else this.view('hazard.ring.off', 1);
        }
        this.s.modeT = this.s.modeT! + dt;
        for (const out of this.modeRow().timeouts ?? []) {
          if ((out.phase === undefined || out.phase === this.s.phase) && this.s.modeT! > out.seconds) { this.apply(out.to, out.effect); break; }
        }
        if (this.modeName() === row.adds.mode) this.view('arena.shield.at', this.body.x, this.mem[F.floorS] ?? o.y, this.body.z);
      }
      const run = fighting || this.modeName() === row.modeNames.dead;
      if (run) { this.updateRings(dt); this.updateAdds(dt); }
      this.verb(V.again, run ? 1 : 2);
      return;
    }
    if (stage === 1) { this.updatePour(dt); this.updateSweep(dt); }
    if (this.s.victoryT! >= 0 && this.present) {
      this.s.victoryT = this.s.victoryT! + dt;
      if (this.s.victoryT! > row.victory.crumble && f.hidden !== 1) { this.view('victory.heap', 1, this.body.x, this.body.z); this.verb(V.retire, -1, 0); }
      this.verb(V.drain, dt, row.victory.drain);
    }
  }

  /** Stage 0 stands the body (the host's spawn may draw); 1 sets and shows it; 2 draws and clears; 3 lays the drifts and the views. */
  private reset(stage: number): void {
    const f = this.f, row = this.row, F = row.fields, o = row.origin, rest = row.rest;
    if (stage === 0) { this.s.phase = f.arg!; this.verb(V.body, o.x + rest.x, o.z + rest.z); this.verb(V.again, 1); return; }
    const phase = this.s.phase!, ph = row.phases[phase];
    if (stage === 1) {
      this.body.hp = Math.round(f.maxHp! * (ph?.at ?? 1)); this.verb(V.hp, this.body.hp); this.s.lastHp = this.body.hp; this.s.lockHp = this.body.hp;
      this.verb(V.place, o.x + rest.x, o.z + rest.z, 0);
      this.cancel(); this.steer(0, 0, 1); this.verb(V.look, 0, 0);
      this.marks(row.reset.mem); this.marks(ph?.mem);
      const floorY = o.y + rest.plinth + rest.lift;
      this.mark(F.floorY, floorY); this.mark(F.floorS, floorY);
      this.verb(V.ready, floorY);
      this.verb(V.again, 2);
      return;
    }
    if (stage === 2) {
      this.setMode(row.modeNames.rest); this.s.modeT = 0; this.s.invuln = 0;
      this.s.comboLeft = 0; this.s.comboCd = row.reset.combo; this.s.burstCd = row.reset.burst[0] + this.rng() * row.reset.burst[1];
      this.s.plaques = 0; this.s.chestOpen = 0; this.s.headHp = row.crown.hp; this.s.glow = 0; this.s.glint = 0;
      for (const h of this.slots()) { this.verb(V.retire, h, 0); this.free(h); }
      this.s.waves = 0; this.s.waveT = 0;
      for (let i = 0; i < row.adds.spots.length; i++) this.view('adds.spot', i, 1);
      for (let i = 0; i < this.R.count; i++) this.s[`ring${i}.active`] = 0;
      this.resetStreams(true);
      this.s.streamT = row.reset.pourDelay; this.s.beamOn = 0; this.s.beamK = 0; this.s.victoryT = -1;
      this.view('arena.fx.hide');
      this.verb(V.clear);
      this.verb(V.again, 3);
      return;
    }
    const D = row.reset.drifts;
    if (phase >= D.fromPhase) for (const [x, z, r] of D.at) this.verb(V.pile, x, z, r, D.height, D.cap);
    this.views(row.reset.views);
    this.view('boss.glow', row.reset.glow);
  }

  private intro(): void {
    const f = this.f, row = this.row, I = row.intro, t = f.arg!, w = f.flag === 1 ? I.short : I.long, o = row.origin, rest = row.rest;
    this.view('arena.lid.open', MathUtils.clamp((t - w.lid[0]) / (w.lid[1] - w.lid[0]), 0, 1));
    this.view('arena.shaft', I.shaft.index, I.shaft.base + I.shaft.amp * Math.sin(Math.min(1, t / w.pulse) * Math.PI));
    if (this.present) {
      this.setMode(row.modeNames.rising);
      const [r0, r1] = w.rise, G = I.glow;
      this.mark(row.fields.rise, MathUtils.clamp((t - r0) / (r1 - r0), 0, 1));
      this.view('boss.glow', G.base + G.peak * MathUtils.smoothstep(t, r1 - G.lead, r1) * (1 - MathUtils.smoothstep(t, r1, r1 + G.fade)));
      return;
    }
    this.verb(V.focus, o.x + rest.x, o.y + rest.focusY, o.z + rest.z);
  }

  private begin(): void {
    const row = this.row, o = row.origin, phase = this.f.arg!;
    if (!this.present) return;
    this.views(row.begin.views);
    this.marks(row.begin.mem);
    this.setMode(row.modeNames.fight); this.s.modeT = 0;
    this.s.comboCd = row.begin.combo; this.s.burstCd = row.begin.burst[0] + this.rng() * row.begin.burst[1];
    this.view('boss.glow', row.glow.base);
    const resume = row.phases[phase]?.resume;
    if (resume) {
      this.marks(resume.mem);
      if (resume.shieldSpot === true) { this.body.x = o.x + row.shieldSpot.x; this.body.z = o.z + row.shieldSpot.z; this.body.yaw = 0; this.verb(V.place, this.body.x, this.body.z, 0); }
      if (resume.mode !== undefined) this.enter(resume.mode);
      if (resume.sweep === true) this.startSweep();
    }
  }

  private enterPhase(): void {
    const row = this.row, F = row.fields, phase = this.f.arg!;
    this.s.phase = phase;
    if (!this.present) return;
    this.cancel(); this.s.comboLeft = 0; this.view('strike.arc.off');
    const e = row.phases[phase]?.enter;
    if (!e) return;
    if (e.roar) { this.mark(F.act, e.roar.act); this.attack(e.roar.seconds); }
    if (e.lineFirst === true && e.line !== undefined) this.line(e.line);
    this.setMode(e.mode); this.s.modeT = e.modeT;
    this.views(e.views);
    if (e.pourStop === true) this.resetStreams(false);
    if (e.pourDelay !== undefined) this.s.streamT = e.pourDelay;
    if (e.sweep === true) { this.startSweep(); this.s.beamK = 0; }
    if (e.crownReset === true) this.s.headHp = row.crown.hp;
    if (e.lineFirst !== true && e.line !== undefined) this.line(e.line);
    for (const [key, value] of Object.entries(e.cooldowns ?? {})) this.setCooldown(key, value);
  }

  private victory(): void {
    this.setMode(this.row.modeNames.dead); this.s.victoryT = 0;
    this.s.beamOn = 0;
    for (let i = 0; i < this.R.count; i++) this.s[`ring${i}.active`] = 0;
    this.resetStreams(true);
    for (const h of this.slots()) { this.verb(V.retire, h, 0); this.free(h); }
    this.views(this.row.victory.views);
  }

  private clamp(): void {
    if (!this.present) return;
    this.body.hp = Math.max(1, Math.round(this.f.maxHp! * this.f.arg!));
    this.verb(V.hp, this.body.hp); this.s.lockHp = this.body.hp; this.s.lastHp = this.body.hp;
  }

  private guard(): void {
    const on = this.f.arg === 1;
    this.s.invuln = on ? 1 : 0;
    if (on && this.present) this.s.lockHp = this.body.hp;
  }
}

export type { Scalar };
