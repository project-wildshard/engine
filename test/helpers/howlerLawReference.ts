import { BRAIN_VERBS, type Brain } from '@wildshard/format/encounterBrain';
import { readHowlerSpec, type HowlerSpec } from '../../src/shared/engine/ai/stalker';
import type { BrainProgram } from '../../src/server/engine/ai/encounterBrain';
import { HOWLER_MEMORY, HOWLER_STATES, HOWLER_VIEWS } from '../../src/server/game/elites/eliteBrain';
import { readAssemblyInput } from '../../src/server/game/shardfile/nativeAssemblyInput';
import { standingHosts } from '../../src/server/game/shardfile/nativeAssembly';
import type { ShardFolder } from '../../src/shared/game/shardfile/shardFolder';

/**
 * HOST-AUDIT HA18 (lane elites-3): Kokbori's law (StalkerBrain's howler pattern and her kernel's ordered effects) as an
 * in-step encounter brain over the body her roster stands: the reference the AS law (Nalati's `behaviour/kokboriBrain.as`)
 * is held to. Her memory is the old law's state, clocks, the last hit before her howl and her bite; her three marks are
 * the spec's pose fields (howl, low, snarl); her views are the howl's rings, the moments, and the host's effects on the
 * pack she leads and on her body (the roster keeps the pack). She reads her target's look, crouch and grass, and her last
 * hit (format 0.116 `howler`). No call is cut: the old law reads nothing it moved.
 */
/** Ten verb slots, as the wind's and Aqbars' (the three share one module's verb channels); her busiest call writes eight. */
export const HOWLER_VERBS = 10;
const [DEN, HOLD, HOWL, HUNT, HOME] = HOWLER_STATES.map((_name, i) => i) as [number, number, number, number, number];
const HOWLED = 0, LOW = 1, SNARL = 2, BITE = 0;
const VIEW = Object.fromEntries(HOWLER_VIEWS.map((name, i) => [name, i] as const)) as Readonly<Record<typeof HOWLER_VIEWS[number], number>>;

/** What the law reads beyond the frame: the spec, her lair and her bite's strike. */
export interface HowlerRows { readonly spec: HowlerSpec; readonly lair: { readonly x: number; readonly z: number }; readonly strike: string }

/** Kokbori's rows a product carries (riding.elites' kernel row). */
export async function productHowlerRows(product: ShardFolder, id = 'kokbori'): Promise<HowlerRows> {
  const elites = (await standingHosts(product)).find(row => row.host === 'riding.elites');
  if (elites === undefined) throw new Error('No elites');
  type KernelRow = { readonly id: string; readonly lair: HowlerRows['lair']; readonly fallbackStrike: string;
    readonly contacts: readonly { readonly amount: number; readonly strike: string }[]; readonly profile: { readonly pattern: string; readonly spec: unknown } };
  const { kernels } = await readAssemblyInput<{ readonly kernels: readonly KernelRow[] }>(product, elites.rows);
  const kernel = kernels.find(row => row.id === id);
  if (kernel?.profile.pattern !== 'howler') throw new Error(`No howler ${id}`);
  const spec = readHowlerSpec(kernel.profile.spec);
  return { spec, lair: kernel.lair, strike: kernel.contacts.find(row => row.amount === spec.bite.damage)?.strike ?? kernel.fallbackStrike };
}

/** The brain row: a creature body the roster stands, her three marks and eleven views, one strike, one add slot she never
 *  fills, the ground asked (the fold's one I/O layout) and the howler's frame. */
export function howlerBrain(rows: HowlerRows, program: string): Brain {
  const f = rows.spec.fields;
  return { program, think: 0.1, verbs: HOWLER_VERBS,
    memory: HOWLER_MEMORY.map(name => ({ field: `k.${name}`, initial: name === 'howlT' ? rows.spec.initialHowl : name === 'howlHit' ? -1 : 0 })),
    marks: [f.howl, f.low, f.snarl], views: [...HOWLER_VIEWS], lines: [], strikes: [rows.strike], elite: true, ground: true, slots: 1, howler: true };
}

/** The reference program: the old law, line for line, as verbs. */
export function howlerReference(rows: HowlerRows): BrainProgram {
  const { spec: s, lair } = rows, V = BRAIN_VERBS;
  return { prepare: (signal, o, random) => {
    const m: Record<string, number> = Object.fromEntries(HOWLER_MEMORY.map(name => [name, o[`k.${name}`] ?? (name === 'howlT' ? s.initialHowl : name === 'howlHit' ? -1 : 0)]));
    const f = (name: string): number => o[name] ?? 0;
    const verbs: (readonly number[])[] = [];
    const verb = (...numbers: number[]): void => { verbs.push(numbers); };
    const setMark = (i: number, value: number): void => { verb(V.mark, i, value); };
    const view = (index: number, numbers: readonly number[]): void => {
      verb(V.view, index, numbers.length, ...numbers.slice(0, 3));
      for (let at = 3; at < numbers.length; at += 5) verb(V.more, ...numbers.slice(at, at + 5));
    };
    const p2 = (): boolean => m['p2'] === 1;
    const st = (): number => m['st'] ?? 0;
    const t = f('arg'), dt = f('dt'), px = f('playerX'), pz = f('playerZ'), bx = f('bodyX'), by = f('bodyY'), bz = f('bodyZ');
    const toPlayer = (): { d: number; yaw: number } => ({ d: Math.hypot(px - bx, pz - bz), yaw: Math.atan2(px - bx, pz - bz) });
    switch (signal) {
      case 'begin': setMark(HOWLED, 0); m['st'] = DEN; m['howlT'] = s.initialHowl; break;
      case 'reset': m['st'] = HOME; view(VIEW.hide, []); if (f('present') === 1) setMark(HOWLED, 0); break;
      case 'phase':
        m['p2'] = 1;
        if (f('present') === 1) view(VIEW.regroup, [bx, bz]);
        m['st'] = HUNT; m['cd'] = s.phaseCooldown; view(VIEW.regrouped, []);
        break;
      case 'hit': {
        // the weak point: an arrow from hidden (crouched in tall grass), never in her melee
        const melee = Math.hypot(f('hitX') - px, f('hitZ') - pz) < s.meleeRadius, hidden = f('crouched') === 1 && f('grass') > s.grassHeight;
        verb(V.multiplier, !melee && hidden ? s.hiddenDamage : 1);
        break;
      }
      case 'think': {
        const tp = toPlayer();
        verb(V.look, 1, 1);
        m['cd'] = (m['cd'] ?? 0) - dt;
        switch (st()) {
          case DEN: verb(V.steer, tp.yaw, 0, s.turns.den); break;
          case HOME: {
            verb(V.path, lair.x, lair.z, s.homePathSeconds, Math.hypot(lair.x - bx, lair.z - bz) > s.homeStop ? s.speeds.home : 0, s.turns.home);
            if (Math.hypot(bx - lair.x, bz - lair.z) < s.homeReset) m['st'] = DEN;
            break;
          }
          case HOLD: {
            // 24-32 m out, sliding round the target, and off its line of sight when it looks at her
            const ux = (bx - px) / Math.max(1, tp.d), uz = (bz - pz) / Math.max(1, tp.d);
            const watched = f('lookX') * ux + f('lookZ') * uz > s.hold.watchedDot;
            const r = Math.max(s.hold.minRadius, Math.min(s.hold.maxRadius, tp.d)), ang = Math.atan2(ux, uz) + (watched ? 1 : 0) * s.hold.sidestep;
            const gx = px + Math.sin(ang) * r, gz = pz + Math.cos(ang) * r, gd = Math.hypot(gx - bx, gz - bz);
            verb(V.steer, gd > s.hold.arrival ? Math.atan2(gx - bx, gz - bz) : tp.yaw, gd > s.hold.arrival ? (watched ? s.speeds.watched : s.speeds.hold) : 0, s.turns.hold);
            setMark(LOW, watched ? s.hold.watchedLow : s.hold.low);
            break;
          }
          case HOWL: verb(V.steer, 0, 0, s.turns.howl, 1); break;
          case HUNT: {
            setMark(LOW, 0); setMark(SNARL, tp.d < s.hunt.snarlDistance ? 1 : 0);
            if (f('attackPhase') >= 0) break;
            if (tp.d < s.hunt.attackDistance && (m['cd'] ?? 0) <= 0) { m['bit'] = 0; verb(V.attack, s.bite.seconds); break; }
            const speed = tp.d > s.hunt.moveDistance ? s.speeds.hunt : 0;
            if (tp.d > s.pathNear) verb(V.path, px, pz, s.pathSeconds, speed, s.turns.hunt);
            else verb(V.steer, tp.yaw, speed, s.turns.hunt);
            break;
          }
          default: break;
        }
        break;
      }
      case 'act': {
        const k = f('attackPhase');
        if (st() !== HUNT || k < 0) break;
        const tp = toPlayer();
        verb(V.steer, tp.yaw, s.speeds.bite, s.turns.bite);
        if (k >= s.bite.phase && m['bit'] === 0) { m['bit'] = 1; if (tp.d < s.bite.range) verb(V.touch, BITE, 0, 0, s.bite.damage, 0); }
        if (k >= 1) { verb(V.cancel); m['cd'] = s.bite.cooldown; }
        break;
      }
      case 'update': {
        const flag = f('flag'), engaged = (flag & 1) !== 0, leashing = (flag & 2) !== 0;
        if (leashing && st() !== HOME) m['st'] = HOME;
        if (engaged && (st() === DEN || st() === HOME)) { m['st'] = p2() ? HUNT : HOLD; m['howlT'] = s.engagedHowl; }
        m['stT'] = (m['stT'] ?? 0) + dt;
        if (st() === HOLD && !p2()) {
          m['howlT'] = (m['howlT'] ?? 0) - dt;
          if ((m['howlT'] ?? 0) <= 0) { m['st'] = HOWL; m['stT'] = 0; m['howlHit'] = f('struck'); view(VIEW.signature, []); view(VIEW.howl, [bx, by, bz]); }
        }
        if (st() === HOWL) {
          const stT = m['stT'] ?? 0, wave = (stT * s.howl.speed) % s.howl.span;
          setMark(HOWLED, Math.min(1, stT / s.howl.growSeconds));
          // pale rings ripple out from her
          view(VIEW.ring, [bx, bz, s.howl.radius + wave, s.howl.strength * (1 - wave / s.howl.span), t]);
          if (f('struck') > (m['howlHit'] ?? 0)) {
            // hit mid-howl: it breaks; she staggers, the pack scatters
            setMark(HOWLED, 0); view(VIEW.hide, []); view(VIEW.stagger, [s.howl.stagger]); view(VIEW.scare, [bx, bz, s.howl.scare]); view(VIEW.interrupted, []);
            m['st'] = HOLD; m['howlT'] = s.interruptedHowl;
          } else if (stT > s.howl.seconds) {
            setMark(HOWLED, 0); view(VIEW.hide, []); view(VIEW.encircle, []); view(VIEW.closed, []);
            m['st'] = HOLD; m['howlT'] = s.nextHowl + (random?.next() ?? 0) * s.randomHowl;
          }
        } else if (f('mark.0') !== 0) setMark(HOWLED, 0);
        break;
      }
      default: break;
    }
    if (verbs.length > HOWLER_VERBS) throw new Error(`A howler brain wrote ${String(verbs.length)} verbs`);
    const values: Record<string, number> = {};
    for (const name of HOWLER_MEMORY) values[`k.${name}`] = m[name] ?? 0;
    verbs.forEach(([id = 0, ...args], i) => { values[`verb.${String(i)}`] = id; args.forEach((value, k) => { values[`verb.${String(i)}.${String(k + 1)}`] = value; }); });
    return { values, accept: () => undefined };
  } };
}
