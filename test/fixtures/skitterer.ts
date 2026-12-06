/** shard-dunes' skitterer pack row and authored source, as the WASM-HOST v2 parity test pins it (test/decision-v2-parity.test.ts
 * keeps its own copy): the same arguments reach the same frozen sharddev build. */
import type { DecisionRegistries } from '@wildshard/format/decisionBindings';

const SOURCE = `import { Clock, Move, Strike, Field, State, Params, Do, Read } from './generated/sunscarSkittererDecision';
function ringMove(): i32 {
  if (State.ring == 0) return Move.ring0;
  if (State.ring == 1) return Move.ring1;
  if (State.ring == 2) return Move.ring2;
  return Move.ring3;
}
function hunt(): void {
  const target = Read.nearestPlayer(Clock.self);
  State.step = 2;
  if (target != 0) Do.move(Clock.self, ringMove(), target);
}
export function onStart(): void { State.ring = i32(Read.random() * 4); }
export function onTick(dt: f64): void {
  if (State.step == 5) return;
  const actor = Clock.self, target = Read.nearestPlayer(actor);
  const distance = target == 0 ? Params.sleep + 1 : Read.distance(actor, target);
  if (State.step == 0) {
    if (target != 0 && distance < Params.wake) { State.step = 1; State.far = 0; Do.move(actor, Move.surface); }
    return;
  }
  if (State.step == 1) return;
  State.far = distance > Params.sleep ? State.far + dt : 0;
  if (State.far > Params.rebury) { State.step = 0; Do.stop(actor); Do.move(actor, Move.burrow); return; }
  const strike = Read.strikeState(actor);
  if (State.step == 2 && target != 0 && distance < Params.bite && strike == 0) { State.step = 3; Do.strike(actor, Strike.bite, target); return; }
  if (State.step == 4 && !Read.moving(actor)) { Do.field(actor, Field.burrow, Read.random()); hunt(); }
}
export function onMoveDone(move: i32, ok: bool): void { if (move == Move.surface) hunt(); }
export function onStrikeDone(strike: i32, hit: bool): void { State.step = 4; Do.move(Clock.self, Move.retreat, 0); }
export function onDeath(by: i32): void { State.step = 5; }
export function onStop(): void { Do.stop(Clock.self); }
`;
export const SKITTERER_ROW = { id: 'sunscar.skitterer.decision', abi: '1.0', side: 'sim', module: `blobs/wasm/${'0'.repeat(64)}.wasm`, source: 'behaviour/skitterer-decision.as',
  binding: { spawnGroup: 'sunscar.skitterers' }, pages: 1, onFail: 'hold', on: ['start', 'tick', 'move.done', 'strike.done', 'death', 'stop'], tick: 10,
  actors: { body0: 'sk.0', body1: 'sk.1', body2: 'sk.2' }, reads: ['nearestPlayer', 'distance', 'strikeState', 'random', 'moving'], commands: ['move', 'strike', 'stop', 'field'],
  moves: { burrow: 'sk.burrow', surface: 'sk.surface', retreat: 'sk.retreat', ring0: 'sk.ring.0', ring1: 'sk.ring.1', ring2: 'sk.ring.2', ring3: 'sk.ring.3' },
  fields: { burrow: 'burrow' }, strikes: { bite: 'sk.bite' }, params: { wake: 13, sleep: 34, rebury: 5, bite: 2.5 }, stateVersion: 1,
  state: [{ name: 'step', type: 'i32', default: 0, min: 0, max: 5, scope: 'actor' }, { name: 'far', type: 'f64', default: 0, min: 0, max: 600, scope: 'actor' },
    { name: 'ring', type: 'i32', default: 0, min: 0, max: 6, scope: 'actor' }] };
const registry = (names: readonly string[]): ReadonlyMap<string, number> => new Map(names.map((name, index) => [name, index + 1]));
export const SKITTERER_REGISTRIES: DecisionRegistries = { actors: registry(['sk.0', 'sk.1', 'sk.2']), moves: registry(['sk.burrow', 'sk.surface', 'sk.retreat', 'sk.ring.0', 'sk.ring.1', 'sk.ring.2', 'sk.ring.3']),
  strikes: registry(['sk.bite']), fields: registry(['burrow']) };
export const SKITTERER_AUTHORED: ReadonlyMap<string, string> = new Map([['behaviour/skitterer-decision.as', SOURCE]]);
