// WASM-HOST H13: sharddev's `ride` mover kernel (moverPrograms.ts) on ABI v2 (the numeric frame): the same arithmetic in
// the same order, its row parameters from the parameter query, its state in the mover entity's own fields 5 and 6.
// Inputs: [tick, dt, action, entity, gate, parameter count, pitch, yaw, roll, enabled, raised, raising].
import * as n from './sdk/as/wsNumeric';
const UP: f64 = 1;
const DOWN: f64 = 0.5;
const DWELL0: f64 = 0.2;
const DWELL1: f64 = 0.4;
const RAMP: f64 = 0.1;
const SETTLE: f64 = 0.004;
@inline function eased(s: f64): f64 {
  const top: f64 = 1 / (1 - RAMP);
  if (s < RAMP) return top * s * s / (2 * RAMP);
  if (s > 1 - RAMP) return 1 - top * (1 - s) * (1 - s) / (2 * RAMP);
  return top * (s - RAMP / 2);
}
export function onTick(): void {
  if (n.query(410) !== 9) unreachable();
  const action = n.input(2), dt = n.input(1), travel = n.reply(6), dwell = n.reply(8);
  let s = n.input(10), raising = n.input(11);
  const atTop = raising >= DWELL0 && raising <= DWELL1;
  if (raising === 0) {
    if (action === 1 || action === 3) raising = UP;
  } else if (raising === UP) {
    if (action === 1 || action === 2) raising = DOWN;
  } else if (raising === DOWN) {
    if (action === 1 || action === 3) raising = UP;
  } else if (atTop) {
    if (action === 1 || action === 2) raising = DOWN;
    else {
      raising += (DWELL1 - DWELL0) * dt / dwell;
      if (raising >= DWELL1 - 1e-9) raising = DOWN;
    }
  }
  if (raising === UP) { s += dt / travel; if (s >= 1 - SETTLE) { s = 1; raising = DWELL0; } }
  else if (raising === DOWN) { s -= dt / travel; if (s <= SETTLE) { s = 0; raising = 0; } }
  const e = eased(s);
  n.effect(4, n.reply(0) + (n.reply(3) - n.reply(0)) * e, n.reply(1) + (n.reply(4) - n.reply(1)) * e, n.reply(2) + (n.reply(5) - n.reply(2)) * e, 0);
  n.effect(1, 4, n.reply(7) === 0 ? 1 : (s > 0 || raising !== 0 ? 1 : 0), 0, 0);
  n.effect(1, 5, s, 0, 0);
  n.effect(1, 6, raising, 0, 0);
}
