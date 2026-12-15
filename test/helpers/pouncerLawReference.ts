import { BRAIN_VERBS, type Brain } from '@wildshard/format/encounterBrain';
import { readPouncerSpec, type PouncerLedge, type PouncerSpec } from '../../src/shared/engine/ai/stalker';
import type { BrainProgram } from '../../src/server/engine/ai/encounterBrain';
import { POUNCER_MEMORY, POUNCER_STATES, POUNCER_VIEWS } from '../../src/server/game/elites/eliteBrain';
import { readAssemblyInput } from '../../src/server/game/shardfile/nativeAssemblyInput';
import { bakeRows, standingHosts } from '../../src/server/game/shardfile/nativeAssembly';
import type { ShardFolder } from '../../src/shared/game/shardfile/shardFolder';

/**
 * HOST-AUDIT HA18 (lane elites-2): Aqbars' law (StalkerBrain's pouncer pattern and its kernel's ordered effects) as an
 * in-step encounter brain over the body its roster stands, written as a brain program: the reference the AS law
 * (Nalati's `behaviour/aqbarsBrain.as`) is held to. Its memory is the old law's state, clocks, leap ends and goal; the
 * body's three marks are the spec's pose fields (low, leap, snarl); the views are the tell's ring and the moments.
 *
 * Its update is cut once, where the old law read the ground under the body after moving it (the leap's arc): the call
 * writes the place, asks `again`, and stage 1 goes on with the rest of the step over the frame the host stood.
 */
/** Ten verb slots: his busiest call (a leap's landing) writes nine; as many as the wind brain's, so the two folded into
 *  one module share their verb channels. */
export const POUNCER_VERBS = 10;
const [LURK, STALK, TELL, LEAP, OPEN, SWIPE, PERCH, HOME] = POUNCER_STATES.map((_name, i) => i) as [number, number, number, number, number, number, number, number];
const LOW = 0, LEAPING = 1, SNARL = 2;
const VIEW = { ring: 0, hide: 1, opened: 2, growl: 3, signature: 4 } as const;
const SWIPE_STRIKE = 0, POUNCE_STRIKE = 1;

/** What the law reads beyond the frame: the spec, its lair, the ledges it climbs, its aggro scale, the head's radius
 *  (an open head takes more), the throw's row and its two strikes (the swipe's, then the pounce's). */
export interface PouncerRows {
  readonly spec: PouncerSpec; readonly lair: { readonly x: number; readonly z: number }; readonly ledges: readonly PouncerLedge[];
  readonly awareRadius: number; readonly aggro: number; readonly headRadius: number;
  readonly knock: { readonly speed: number; readonly min: number; readonly max: number; readonly seconds: number };
  readonly strikes: readonly [string, string];
}

/** Aqbars' rows a product carries (riding.elites' kernel row and its ledges, the species' head and aggro). */
export async function productPouncerRows(product: ShardFolder, id = 'aqbars'): Promise<PouncerRows> {
  const elites = (await standingHosts(product)).find(row => row.host === 'riding.elites');
  if (elites === undefined) throw new Error('No elites');
  type KernelRow = { readonly id: string; readonly lair: PouncerRows['lair']; readonly awareRadius: number; readonly knockdown: PouncerRows['knock']; readonly fallbackStrike: string;
    readonly contacts: readonly { readonly amount: number; readonly strike: string }[]; readonly profile: { readonly pattern: string; readonly spec: unknown } };
  const { kernels, rows } = await readAssemblyInput<{ readonly kernels: readonly KernelRow[]; readonly rows: readonly { readonly def: { readonly id: string }; readonly member: { readonly kind: string } }[] }>(product, elites.rows);
  const kernel = kernels.find(row => row.id === id), member = rows.find(row => row.def.id === id)?.member;
  if (kernel?.profile.pattern !== 'pouncer' || member === undefined) throw new Error(`No pouncer ${id}`);
  const spec = readPouncerSpec(kernel.profile.spec), swipe = kernel.contacts.find(row => row.amount === spec.swipe.damage)?.strike ?? kernel.fallbackStrike;
  const pounce = kernel.contacts.find(row => row.amount === spec.pounce.damage)?.strike ?? kernel.fallbackStrike;
  const species = (product.section('actors/species' as Parameters<ShardFolder['section']>[0]) as { rows: { species: readonly { kind: string; dims: { headRadius: number }; sizePolicy?: { aggro?: number } }[] } }).rows.species;
  const kind = species.find(row => row.kind === member.kind);
  const ledges = (await bakeRows(product))['ledges'] as readonly PouncerLedge[] | undefined;
  if (kind === undefined || ledges === undefined) throw new Error(`No species ${member.kind} or ledges`);
  return { spec, lair: kernel.lair, ledges: ledges.slice(0, 6), awareRadius: kernel.awareRadius, aggro: kind.sizePolicy?.aggro ?? 1, headRadius: kind.dims.headRadius,
    knock: kernel.knockdown, strikes: [swipe, pounce] };
}

/** The brain row: a creature body the roster stands, its three marks and five views, two strikes, one add slot it
 *  never fills, and the ground's height asked under its ledges. */
export function pouncerBrain(rows: PouncerRows, program: string): Brain {
  const f = rows.spec.fields;
  return { program, think: 0.1, verbs: POUNCER_VERBS, memory: POUNCER_MEMORY.map(name => ({ field: `p.${name}`, initial: name === 'cd' ? rows.spec.initialCooldown : 0 })),
    marks: [f.low, f.leap, f.snarl], views: [...POUNCER_VIEWS], lines: [], strikes: [...rows.strikes], elite: true, ground: true, slots: 1 };
}

const lerp = (x: number, y: number, t: number): number => (1 - t) * x + t * y;

/** The reference program: the old law, line for line, as verbs. `ground` is the projection's ground-height query. */
export function pouncerReference(rows: PouncerRows, ground: (x: number, z: number) => number): BrainProgram {
  const { spec: s, lair, ledges } = rows, V = BRAIN_VERBS;
  return { prepare: (signal, o) => {
    const m: Record<string, number> = Object.fromEntries(POUNCER_MEMORY.map(name => [name, o[`p.${name}`] ?? (name === 'cd' ? s.initialCooldown : 0)]));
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
    const t = f('arg'), dt = f('dt'), stage = f('stage'), px = f('playerX'), py = f('playerY'), pz = f('playerZ');
    const bx = f('bodyX'), by = f('bodyY'), bz = f('bodyZ');
    const toPlayer = (): { d: number; yaw: number } => { const dx = px - bx, dz = pz - bz; return { d: Math.hypot(dx, dz), yaw: Math.atan2(dx, dz) }; };
    /** the height it stands at: the ground under it, or a ledge it is on */
    const standY = (x: number, z: number, under: number): number => {
      let y = under;
      for (let i = 0; i < 6; i++) { const l = ledges[i]; if (l === undefined) break; if (Math.hypot(x - l.x, z - l.z) < l.r + s.ledgeMargin) y = Math.max(y, l.y); }
      return y;
    };
    const perchFor = (): PouncerLedge | null => {
      let best: PouncerLedge | null = null, bd = Infinity;
      for (let i = 0; i < 6; i++) { const l = ledges[i]; if (l === undefined) break;
        const up = l.y - py, d = Math.hypot(l.x - px, l.z - pz);
        if (up < s.perch.minHeight || up > s.perch.maxHeight || d < s.perch.minDistance || d > s.perch.maxDistance) continue;
        if (d < bd) { bd = d; best = l; }
      }
      return best;
    };
    const startTell = (): void => {
      m['st'] = TELL; m['stT'] = 0; m['fx'] = bx; m['fy'] = by; m['fz'] = bz; m['tx'] = px; m['ty'] = f('floorPlayer'); m['tz'] = pz;
      setMark(LOW, 1); setMark(SNARL, 1); view(VIEW.signature, []); view(VIEW.growl, [bx, by, bz]);
    };
    const retreat = (): void => {
      let best: PouncerLedge | null = null, bd = -1;
      for (let i = 0; i < 6; i++) { const l = ledges[i]; if (l === undefined) break; const up = l.y - ground(l.x, l.z); const d = Math.hypot(l.x - bx, l.z - bz); if (up > s.perch.retreatHeight && d < s.perch.retreatDistance && d > bd) { bd = d; best = l; } }
      if (best !== null) { m['fx'] = bx; m['fy'] = by; m['fz'] = bz; m['tx'] = best.x; m['ty'] = best.y; m['tz'] = best.z; m['st'] = LEAP; m['stT'] = 0; m['goal'] = 1; }
    };
    const hurt = (strike: number, damage: number): void => { verb(V.touch, strike, 0, 0, damage, 0); };
    /** the rest of the step after the leap's place: its height, heading and pose, its landing, then the open and the perch */
    const afterLeap = (): void => {
      if (st() === LEAP) {
        const k = Math.min(1, (m['stT'] ?? 0) / s.pounce.seconds), fx = m['fx'] ?? 0, fz = m['fz'] ?? 0, tx = m['tx'] ?? 0, tz = m['tz'] ?? 0;
        const y = lerp(m['fy'] ?? 0, m['ty'] ?? 0, k) + Math.sin(k * Math.PI) * s.pounce.arcHeight;
        verb(V.offset, y - f('floorBody'), -1);
        verb(V.yaw, Math.atan2(tx - fx, tz - fz), 1);
        setMark(LEAPING, Math.sin(k * Math.PI) * s.pose.leapSwing + s.pose.leapBase); setMark(LOW, 0);
        if (k >= 1) {
          setMark(LEAPING, 0); setMark(SNARL, 0);
          view(VIEW.hide, []);
          if (m['goal'] === 1) { m['st'] = PERCH; m['cd'] = s.perch.cooldown; return; }
          if (Math.hypot(px - tx, pz - tz) < s.pounce.range) {
            hurt(POUNCE_STRIKE, s.pounce.damage);
            const dx = px - fx, dz = pz - fz, d = Math.hypot(dx, dz) || 1, x = dx / d, z = dz / d, length = Math.hypot(x, z) || 1;
            const speed = rows.knock.speed * Math.max(rows.knock.min, Math.min(rows.knock.max, 1));
            verb(V.dash, x / length * speed, z / length * speed, rows.knock.seconds);
            m['st'] = p2() ? PERCH : STALK; m['cd'] = s.pounce.cooldown;
            // the body has not moved since the place: its frame is the landing's
            if (p2()) retreat();
          } else { m['st'] = OPEN; m['stT'] = 0; view(VIEW.opened, []); }
        }
      }
      if (st() === OPEN) { setMark(LOW, s.pose.open); if ((m['stT'] ?? 0) > s.openSeconds) { m['st'] = STALK; m['cd'] = s.openCooldown; } }
      if (st() === PERCH && p2() && (m['stT'] ?? 0) > s.perch.waitSeconds && (m['cd'] ?? 0) <= 0) m['st'] = STALK;
    };
    switch (signal) {
      case 'begin': m['st'] = LURK; m['cd'] = s.initialCooldown; break;
      case 'reset':
        m['st'] = HOME; view(VIEW.hide, []);
        if (f('present') === 1) { setMark(LEAPING, 0); setMark(LOW, 0); }
        break;
      case 'phase': m['p2'] = 1; break;
      case 'hit': {
        const dx = f('headX') - f('hitX'), dy = f('headY') - f('hitY'), dz = f('headZ') - f('hitZ');
        const head = Math.sqrt(dx * dx + dy * dy + dz * dz) < rows.headRadius * f('scale') + .12;
        verb(V.multiplier, st() === LEAP ? s.damage.airborne : st() === OPEN ? head ? s.damage.openHead : 1 : p2() && st() === PERCH ? s.damage.perched : 1);
        break;
      }
      case 'think': {
        const tp = toPlayer();
        m['cd'] = (m['cd'] ?? 0) - dt;
        verb(V.look, st() === LURK ? s.lookIdle : 1, 1);
        switch (st()) {
          case LURK: verb(V.steer, 0, 0, s.turns.idle, 1); break;
          case HOME: {
            verb(V.path, lair.x, lair.z, 2, Math.hypot(lair.x - bx, lair.z - bz) > s.homeRadius ? s.speeds.home : 0, s.turns.home);
            if (Math.hypot(bx - lair.x, bz - lair.z) < s.homeRadius) m['st'] = LURK;
            break;
          }
          case STALK: case PERCH: {
            setMark(LOW, st() === STALK ? s.pose.stalk : s.pose.perch);
            if (tp.d < s.swipe.from && (m['cd'] ?? 0) <= 0) { m['st'] = SWIPE; m['hit'] = 0; verb(V.attack, s.swipe.seconds); verb(V.steer, tp.yaw, 0, s.turns.swipeStart); break; }
            const perch = perchFor();
            if (perch !== null && (m['cd'] ?? 0) <= 0) {
              const dp = Math.hypot(perch.x - bx, perch.z - bz);
              if (dp < s.perch.arrival) { startTell(); break; }
              verb(V.steer, Math.atan2(perch.x - bx, perch.z - bz), s.speeds.perch, s.turns.perch);
            } else if (tp.d > s.pounce.minDistance && tp.d < s.pounce.maxDistance && (m['cd'] ?? 0) <= 0) startTell();
            else if (tp.d > s.stalk.far) verb(V.path, px, pz, s.pathSeconds, s.speeds.stalk, s.turns.stalk);
            else verb(V.steer, tp.yaw, tp.d < s.stalk.near ? s.speeds.back : 0, s.turns.stalk);
            break;
          }
          case TELL: verb(V.steer, Math.atan2((m['tx'] ?? 0) - bx, (m['tz'] ?? 0) - bz), 0, s.turns.tell); break;
          case LEAP: case OPEN: verb(V.steer, 0, 0, s.turns.open, 1); break;
          default: break;
        }
        break;
      }
      case 'act': {
        if (st() !== SWIPE) break;
        const tp = toPlayer();
        verb(V.steer, tp.yaw, 0, s.turns.swipe);
        const k = f('attackPhase');
        if (k >= s.swipe.first && m['hit'] === 0) { m['hit'] = 1; if (tp.d < s.swipe.range) hurt(SWIPE_STRIKE, s.swipe.damage); }
        if (k >= s.swipe.second && m['hit'] === 1) { m['hit'] = 2; if (tp.d < s.swipe.range) hurt(SWIPE_STRIKE, s.swipe.damage); }
        if (k >= 1 || k < 0) { verb(V.cancel); m['st'] = p2() ? PERCH : STALK; m['cd'] = s.swipe.cooldown; if (p2()) retreat(); }
        break;
      }
      case 'update': {
        if (stage === 1) { afterLeap(); break; }
        const flag = f('flag'), engaged = (flag & 1) !== 0, leashing = (flag & 2) !== 0;
        if (leashing && st() !== HOME) m['st'] = HOME;
        const dx = bx - px, dy = by - py, dz = bz - pz;
        if ((st() === LURK || (st() === HOME && !leashing)) && (engaged || Math.sqrt(dx * dx + dy * dy + dz * dz) < rows.awareRadius * rows.aggro)) { m['st'] = STALK; m['cd'] = s.awareCooldown; }
        m['stT'] = (m['stT'] ?? 0) + dt;
        // it stands on the declared solid ledge, whose top need not be the terrain's height
        if (st() !== LEAP) verb(V.offset, standY(bx, bz, f('floorBody')) - f('floorBody'), Math.min(1, dt * s.standRate));
        if (st() === TELL) {
          view(VIEW.ring, [m['tx'] ?? 0, m['tz'] ?? 0, s.tell.radius, s.tell.strength + s.tell.growth * Math.min(1, (m['stT'] ?? 0) / s.tell.growSeconds), t]);
          if ((m['stT'] ?? 0) > s.tell.seconds) { m['st'] = LEAP; m['stT'] = 0; m['goal'] = 0; m['fx'] = bx; m['fy'] = standY(bx, bz, f('floorBody')); m['fz'] = bz; }
        } else if (st() !== LEAP) view(VIEW.hide, []);
        if (st() === LEAP) {
          // a ballistic arc from its stand to the ring (or up to a retreat ledge): the place first, its height over the
          // ground there after
          const k = Math.min(1, (m['stT'] ?? 0) / s.pounce.seconds);
          verb(V.position, lerp(m['fx'] ?? 0, m['tx'] ?? 0, k), lerp(m['fz'] ?? 0, m['tz'] ?? 0, k));
          verb(V.again, 1);
          break;
        }
        afterLeap();
        break;
      }
      default: break;
    }
    if (verbs.length > POUNCER_VERBS) throw new Error(`A pouncer brain wrote ${String(verbs.length)} verbs`);
    const values: Record<string, number> = {};
    for (const name of POUNCER_MEMORY) values[`p.${name}`] = m[name] ?? 0;
    verbs.forEach(([id = 0, ...args], i) => { values[`verb.${String(i)}`] = id; args.forEach((value, k) => { values[`verb.${String(i)}.${String(k + 1)}`] = value; }); });
    return { values, accept: () => undefined };
  } };
}
