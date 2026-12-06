// WASM-HOST H13: brain.v0.as's species brain on ABI v2 (the numeric frame); the same answers in the same order.
import * as n from './sdk/as/wsNumeric';
export function onTick(): void {
  const phase = n.input(2), distance = n.input(7), busy = n.input(16);
  n.effect(1, 1, n.input(17) + 1, 0, 0);
  n.effect(1, 21, Math.min(distance, 1e6), 0, 0);
  if (phase !== 2) return;
  if (n.query(1, 3, 0, n.input(9) - n.input(11), 0, n.input(10) - n.input(12)) !== 1) unreachable();
  const yaw = n.reply(0);
  n.effect(1, 31, yaw, 0, 0); n.effect(1, 32, Math.min(distance, 4), 0, 0); n.effect(1, 33, 3, 0, 0);
  if (distance < 2 && busy === 0) n.effect(3, 7, 1, 0, 0);
}
