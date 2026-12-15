import { BRAIN_VERBS, type Brain } from '@wildshard/format/encounterBrain';
import type { Rng } from '@wildshard/format/seededRng';
import { readWindDiverSpec, type WindDiverSpec } from '../../src/shared/engine/ai/diver';
import type { BrainProgram } from '../../src/server/engine/ai/encounterBrain';
import { WIND_VIEWS, windPlanRows } from '../../src/server/game/boss/windEliteNative';
import { readAssemblyInput } from '../../src/server/game/shardfile/nativeAssemblyInput';
import { standingHosts } from '../../src/server/game/shardfile/nativeAssembly';
import type { ShardFolder } from '../../src/shared/game/shardfile/shardFolder';

/**
 * HOST-AUDIT HA18 (lane elites): the wind elite's law (DiverBrain's wind pattern and its host's ordered effects) as an
 * in-step encounter brain over a creature body, written as a brain program: the reference the AS law (Nalati's
 * `behaviour/windBrain.as`) is held to. Its memory is the old law's clocks and targets; the body's six marks are the
 * spec's fields (altitude, smoothed, flap, fold, ground, bank); the views are the tell's line and the moments.
 *
 * A step is cut where the old law read the world after moving the body (the ground under its new place, its head after
 * a turn) or where a host effect lands before a draw (a stoop's blow and throw before the next cooldown's draw): the
 * call writes what it has, asks `again`, and the next round reads the frame the host stood. Stage 1 goes on with the
 * mode's own step; 2 is a stoop that struck, 3 a stoop that grounded.
 */
export const WIND_MEMORY = ['mode', 'stT', 'stoopT', 'ang', 'cx', 'cz', 'tx', 'ty', 'tz', 'over', 'p2'] as const;
export const WIND_MODES = ['soar', 'tell', 'stoop', 'ground', 'climb'] as const;
export const WIND_VERBS = 10;
const SOAR = 0, TELL = 1, STOOP = 2, GROUND = 3, CLIMB = 4;
const ALT = 0, SMOOTH = 1, FLAP = 2, FOLD = 3, GROUNDED = 4, BANK = 5;
const VIEW = { wind: 0, hide: 1, cry: 2, grounded: 3, signature: 4 } as const;

/** What the law reads beyond the frame: the spec, the rock it soars over, where it stands, its strike, the throw's row,
 *  the head's radius (a grounded hit there is whole). */
export interface WindRows {
  readonly spec: WindDiverSpec; readonly rock: { readonly x: number; readonly z: number; readonly top: number };
  readonly spawn: { readonly x: number; readonly z: number }; readonly strike: string;
  readonly knock: { readonly speed: number; readonly min: number; readonly max: number; readonly seconds: number };
  readonly headRadius: number;
}

/** The wind rows a product carries (the plan's `elite.construct` wind profile and `elite.entry` rock, the elites'
 *  knockdown row, the species' head). */
export async function productWindRows(product: ShardFolder): Promise<WindRows> {
  const rows = windPlanRows(product);
  if (rows === null) throw new Error('No wind elite');
  const elites = (await standingHosts(product)).find(row => row.host === 'riding.elites');
  if (elites === undefined) throw new Error('No elites');
  const { kernels } = await readAssemblyInput<{ readonly kernels: readonly { readonly knockdown: WindRows['knock'] }[] }>(product, elites.rows);
  const knock = kernels[0]?.knockdown, species = (product.section('actors/species' as Parameters<ShardFolder['section']>[0]) as { rows: { species: readonly { kind: string; dims: { headRadius: number } }[] } }).rows.species;
  const head = species.find(row => row.kind === rows.kind)?.dims.headRadius;
  if (knock === undefined || head === undefined) throw new Error('No wind knock or head');
  return { spec: readWindDiverSpec(rows.spec), rock: rows.rock, spawn: { x: rows.lair.x + rows.offset[0], z: rows.lair.z + rows.offset[1] },
    strike: `strike.${rows.id}.stoop`, knock, headRadius: head };
}

/** The brain row: a creature body, the wind, its six marks and five views, one strike, one add slot it never fills. */
export function windBrain(rows: WindRows, program: string): Brain {
  const f = rows.spec.fields;
  return { program, think: 0.1, verbs: WIND_VERBS, memory: WIND_MEMORY.map(name => ({ field: `w.${name}`, initial: name === 'stoopT' ? rows.spec.initialCooldown : 0 })),
    marks: [f.altitude, f.smoothed, f.flap, f.fold, f.ground, f.bank], views: [...WIND_VIEWS], lines: [], strikes: [rows.strike], wind: true, slots: 1 };
}

/** The reference program: the old law, line for line, as verbs. */
export function windReference(rows: WindRows): BrainProgram {
  const { spec: s, rock } = rows, V = BRAIN_VERBS;
  return { prepare: (signal, o, random?: Rng) => {
    const m: Record<string, number> = Object.fromEntries(WIND_MEMORY.map(name => [name, o[`w.${name}`] ?? (name === 'stoopT' ? s.initialCooldown : 0)]));
    const f = (name: string): number => o[name] ?? 0, mark = (i: number): number => f(`mark.${String(i)}`);
    const verbs: (readonly number[])[] = [];
    const verb = (...numbers: number[]): void => { verbs.push(numbers); };
    const setMark = (i: number, value: number): void => { verb(V.mark, i, value); };
    const view = (index: number, numbers: readonly number[]): void => {
      verb(V.view, index, numbers.length, ...numbers.slice(0, 3));
      for (let at = 3; at < numbers.length; at += 5) verb(V.more, ...numbers.slice(at, at + 5));
    };
    const draw = (): number => { if (random === undefined) throw new Error('A wind brain draws its stream'); return random.next(); };
    const p2 = (): boolean => m['p2'] === 1;
    const t = f('arg'), dt = f('dt'), stage = f('stage'), px = f('playerX'), py = f('playerY'), pz = f('playerZ');
    const cruise = (): number => m['over'] !== 1 ? rock.top + (p2() ? s.cruise.homePhase2 : s.cruise.home)
      : Math.max(py + (p2() ? s.cruise.playerPhase2 : s.cruise.player), f('floorBody') + s.cruise.clearance);
    const cooldown = (): void => { m['stoopT'] = p2() ? s.stoop.phaseCooldown + draw() * s.stoop.phaseRandom : s.stoop.cooldown + draw() * s.stoop.randomCooldown; };
    const done = (): void => { if (m['mode'] !== TELL && m['mode'] !== STOOP) view(VIEW.hide, []); };
    /** soar and climb after the body moved (to `ax`, `az`): its height, its wings, the tell's start */
    const soar = (ax: number, az: number, engaged: boolean): void => {
      const climb = m['mode'] === CLIMB, top = cruise(), alt = mark(ALT);
      const next = climb ? Math.min(top, alt + s.orbit.climbSpeed * dt) : alt + (top + s.cruise.wave * Math.sin(t * s.cruise.waveFrequency) - alt) * Math.min(1, dt * s.cruise.ease);
      setMark(ALT, next);
      setMark(FLAP, climb ? s.pose.climbFlap : s.pose.soarFlap + s.pose.waveFlap * Math.max(0, Math.sin(t * s.pose.flapFrequency)));
      setMark(FOLD, 0); setMark(GROUNDED, 0); setMark(BANK, s.pose.bank);
      if (climb && next >= top - s.orbit.arrival) m['mode'] = SOAR;
      if (engaged && m['mode'] === SOAR) {
        m['stoopT'] = (m['stoopT'] ?? 0) - dt;
        if ((m['stoopT'] ?? 0) <= 0) { m['mode'] = TELL; m['stT'] = 0; view(VIEW.signature, []); view(VIEW.cry, [ax, f('bodyY'), az]); }
      }
      done();
    };
    const tellPeriod = (): number => p2() ? s.tell.phase2Seconds : s.tell.seconds;
    switch (signal) {
      case 'begin':
        if (stage === 0) { verb(V.body, rows.spawn.x, rows.spawn.z); verb(V.again, 1); break; }
        m['cx'] = rock.x; m['cz'] = rock.z;
        setMark(ALT, cruise()); setMark(FLAP, s.pose.initialFlap);
        m['mode'] = SOAR; m['stoopT'] = s.initialCooldown;
        break;
      case 'reset': m['p2'] = 0; m['mode'] = CLIMB; view(VIEW.hide, []); break;
      case 'phase': m['p2'] = 1; break;
      case 'think': verb(V.look, 1, 1); verb(V.steer, 0, 0, s.lookTurn, 1); break;
      case 'hit': {
        const dx = f('headX') - f('hitX'), dy = f('headY') - f('hitY'), dz = f('headZ') - f('hitZ');
        verb(V.multiplier, m['mode'] === GROUND ? Math.sqrt(dx * dx + dy * dy + dz * dz) < rows.headRadius * f('scale') + .12 ? 1 : s.ground.damage : 1);
        break;
      }
      case 'update': {
        const flag = f('flag'), engaged = (flag & 1) !== 0, leashing = (flag & 2) !== 0;
        if (stage === 1 && (m['mode'] === SOAR || m['mode'] === CLIMB)) { soar(f('bodyX'), f('bodyZ'), engaged); break; }
        if (stage === 1 && m['mode'] === TELL) {
          const T = tellPeriod(), stT = m['stT'] ?? 0;
          view(VIEW.wind, [f('headX'), f('headY'), f('headZ'), px, py + s.tell.targetHeight, pz, s.tell.alpha + s.tell.alphaGrowth * (stT / T), t]);
          if (stT >= T) { m['mode'] = STOOP; m['stT'] = 0; m['tx'] = px; m['ty'] = py + s.stoop.targetHeight; m['tz'] = pz; }
          break;
        }
        if (stage === 2) { m['mode'] = CLIMB; setMark(ALT, (m['ty'] ?? 0) + s.stoop.climbHeight); cooldown(); done(); break; }
        if (stage === 3) {
          m['mode'] = GROUND; m['stT'] = 0; setMark(ALT, f('floorBody') + s.ground.onScale * f('scale')); view(VIEW.grounded, []);
          cooldown(); done(); break;
        }
        // stage 0: the step as the old law ran it, to the first read of what the host moves
        const wx = f('windX'), wz = f('windZ');
        m['stT'] = (m['stT'] ?? 0) + dt;
        const home = leashing || !engaged;
        m['over'] = home ? 0 : 1;
        const cx = home ? rock.x : px, cz = home ? rock.z : pz;
        m['cx'] = (m['cx'] ?? 0) + (cx + wx * s.orbit.windScale - (m['cx'] ?? 0)) * Math.min(1, dt * s.orbit.ease);
        m['cz'] = (m['cz'] ?? 0) + (cz + wz * s.orbit.windScale - (m['cz'] ?? 0)) * Math.min(1, dt * s.orbit.ease);
        const R = s.orbit.radius, bx = f('bodyX'), bz = f('bodyZ');
        switch (m['mode']) {
          case SOAR: case CLIMB: {
            const ang = (m['ang'] ?? 0) + dt * s.orbit.speed / R;
            m['ang'] = ang;
            const tx = (m['cx'] ?? 0) + Math.cos(ang) * R, tz = (m['cz'] ?? 0) + Math.sin(ang) * R;
            const k = m['mode'] === CLIMB ? s.orbit.climbEase : s.orbit.soarEase;
            const ax = bx + (tx - bx) * Math.min(1, dt * k), az = bz + (tz - bz) * Math.min(1, dt * k);
            verb(V.position, ax, az); verb(V.yaw, Math.atan2(-Math.sin(ang), Math.cos(ang)), 1);
            // over the player his height reads the ground under his new place: the host stands him there first
            if (m['over'] === 1) verb(V.again, 1); else soar(ax, az, engaged);
            break;
          }
          case TELL: {
            const T = tellPeriod(), stT = m['stT'] ?? 0;
            setMark(FLAP, s.pose.tellFlap); setMark(FOLD, s.pose.tellFold * (stT / T)); setMark(BANK, 0);
            // the line leaves his head as he turns to you: the host turns him first
            verb(V.yaw, Math.atan2(px - bx, pz - bz), 1); verb(V.again, 1);
            break;
          }
          case STOOP: {
            setMark(FOLD, 1); setMark(FLAP, 0);
            const fx = bx, fy = mark(ALT), fz = bz, tx = m['tx'] ?? 0, ty = m['ty'] ?? 0, tz = m['tz'] ?? 0;
            let dx = tx - fx, dy = ty - fy, dz = tz - fz;
            const L = Math.sqrt(dx * dx + dy * dy + dz * dz), step = s.stoop.speed * dt;
            view(VIEW.wind, [fx, fy, fz, tx, ty, tz, s.stoop.alpha, t]);
            if (L <= step + s.stoop.arrival) {
              view(VIEW.hide, []);
              verb(V.position, tx, tz);
              if (Math.hypot(px - tx, pz - tz) < s.stoop.range && py - f('floorPlayer') < s.stoop.playerHeight) {
                const kx = px - fx, kz = pz - fz, length = Math.hypot(kx, kz) || 1, speed = rows.knock.speed * Math.max(rows.knock.min, Math.min(rows.knock.max, 1));
                verb(V.touch, 0, 0, 0, s.stoop.damage, 0); verb(V.dash, kx / length * speed, kz / length * speed, rows.knock.seconds);
                verb(V.again, 2);
              } else verb(V.again, 3);
            } else {
              const scale = step / L;
              dx *= scale; dy *= scale; dz *= scale;
              const altitude = mark(ALT) + dy;
              verb(V.position, bx + dx, bz + dz); setMark(ALT, altitude); setMark(SMOOTH, altitude); verb(V.yaw, Math.atan2(dx, dz), 1);
            }
            break;
          }
          case GROUND: {
            setMark(GROUNDED, 1); setMark(FOLD, 0); setMark(FLAP, 0);
            setMark(ALT, f('floorBody') + s.ground.idleScale * f('scale'));
            if ((m['stT'] ?? 0) > s.ground.seconds) { m['mode'] = CLIMB; setMark(GROUNDED, 0); }
            done();
            break;
          }
          default: throw new Error(`A wind brain has no mode ${String(m['mode'])}`);
        }
        break;
      }
      default: break;
    }
    if (verbs.length > WIND_VERBS) throw new Error(`A wind brain wrote ${String(verbs.length)} verbs`);
    const values: Record<string, number> = {};
    for (const name of WIND_MEMORY) values[`w.${name}`] = m[name] ?? 0;
    verbs.forEach(([id = 0, ...args], i) => { values[`verb.${String(i)}`] = id; args.forEach((value, k) => { values[`verb.${String(i)}.${String(k + 1)}`] = value; }); });
    return { values, accept: () => undefined };
  } };
}
