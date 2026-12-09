// HOST-AUDIT HA14 (HD38): a strike's `pull`. A landed blow draws the struck creature toward its striker at `speed`
// until they stand `stop` metres apart, for at most `seconds`; a creature heavier than the pull's `mass` stays. `lighter`
// moves the creature when it weighs less than a player (`PLAYER_MASS`), and `both` moves the creature, as `target` does.
// The player's own half (`self`, and the player's share of `both` and `lighter`) is the native motor's, so it is not run
// here: the server never moves a player its page predicts. The pull rides the creature's impulse, which decays at its
// own rate, so the pull tracks the speed it has given and lets go early enough that the drift ends at `stop`.
import { Vector3 } from 'three';
import type { SimHost, SimValue } from '@wildshard/engine/sim';
import type { AnimalSim } from '@wildshard/engine/entities/AnimalSim';

/** An item attack's `pull`, as `combat/items` declares it. */
export interface StrikePull { readonly moves: 'both' | 'lighter' | 'self' | 'target'; readonly speed: number; readonly stop: number; readonly seconds: number; readonly mass?: number }

export const STRIKE_PULLS = 'host.strike-pulls';
/** What a player weighs, for a `lighter` pull (kg). */
export const PLAYER_MASS = 80;
/** The creature impulse's decay rate (AnimalSim's step: `exp(-3.5 dt)`). */
const DECAY = 3.5;

interface Pulling { by: string; speed: number; stop: number; left: number; given: number }

export interface StrikePulls { readonly start: (body: string, by: string, pull: StrikePull) => void }

/** Install the room's pulls once; `massOf` is a creature's declared mass (kg), undefined when its species names none. */
export function installStrikePulls(host: SimHost, massOf: (actor: AnimalSim) => number | undefined): StrikePulls {
  const live = new Map<string, Pulling>(), toward = new Vector3();
  const step = (dt: number): void => {
    const keep = Math.exp(-DECAY * dt);
    for (const [id, pull] of [...live].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      const body = host.entities.get(id), by = host.players.get(pull.by);
      pull.left -= dt;
      if (body === undefined || by === undefined || !body.alive || !by.health.alive || pull.left < 0) { live.delete(id); continue; }
      toward.set(by.position.x - body.position.x, 0, by.position.z - body.position.z);
      const gap = toward.length() - pull.stop;
      // the drift the given speed still carries (`given / DECAY`) covers the rest of the gap: let go
      if (gap <= pull.given / DECAY) { live.delete(id); continue; }
      // top the creature's own impulse up to `speed` this step (it moves, then decays, in its own step after this one)
      const add = Math.max(0, pull.speed - pull.given);
      if (add > 0) body.impulse(toward.normalize().multiplyScalar(add));
      pull.given = (pull.given + add) * keep;
    }
  };
  host.onStep(STRIKE_PULLS, step, { joined: true,
    snapshot: (): SimValue => [...live].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([id, p]) => [id, p.by, p.speed, p.stop, p.left, p.given]),
    restore: saved => {
      if (!Array.isArray(saved)) throw new Error('Invalid strike pull continuation');
      live.clear();
      for (const row of saved) {
        if (!Array.isArray(row) || typeof row[0] !== 'string' || typeof row[1] !== 'string' || !row.slice(2).every(n => typeof n === 'number' && Number.isFinite(n))) throw new Error('Invalid strike pull continuation');
        live.set(row[0], { by: row[1], speed: row[2] as number, stop: row[3] as number, left: row[4] as number, given: row[5] as number });
      }
    } });
  return { start: (body, by, pull) => {
    const actor = host.entities.get(body);
    if (actor === undefined || pull.moves === 'self') return;
    const mass = massOf(actor);
    if (pull.mass !== undefined && mass !== undefined && mass > pull.mass) return;
    if (pull.moves === 'lighter' && (mass ?? PLAYER_MASS) >= PLAYER_MASS) return;
    live.set(body, { by, speed: pull.speed, stop: pull.stop, left: pull.seconds, given: live.get(body)?.given ?? 0 });
  } };
}
