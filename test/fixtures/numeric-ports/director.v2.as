// WASM-HOST H13: the Driftwood finale director on ABI v2 (the numeric frame). Its four globals are state slots
// 0 initialized, 1 altar, 2 dead, 3 reward + 1 (a fresh slot is 0, the reward's -1); no guest memory is kept.
// Inputs: [tick, dt, 0, self, 0, 0, altar, dead, seen, playerX, playerZ, rewardX, rewardZ].
import * as n from './sdk/as/wsNumeric';
function event(type: f64): void { n.effect(3, type, n.input(3), 0, 0); }
export function onTick(): void {
  const answered = n.query(410);
  if (answered == 0) return; // a miss: the host answers and steps again
  if (answered != 2) unreachable();
  const radius = n.reply(0), delay = n.reply(1);
  const nowAltar = n.input(6) == 1, nowDead = n.input(7) == 1, seen = n.input(8) == 1;
  if (n.state(0) == 0) {
    n.setState(0, 1); n.setState(1, nowAltar ? 1 : 0); n.setState(2, nowDead ? 1 : 0);
    if (nowAltar && !nowDead) event(9001);
    if (n.input(0) == 0) return; // Boot restores saved actors without advancing the reward's fixed-step clock.
  } else {
    if (nowAltar && n.state(1) == 0) event(9002);
    if (nowDead && n.state(2) == 0) event(9003);
    n.setState(1, nowAltar ? 1 : 0); n.setState(2, nowDead ? 1 : 0);
  }
  const dt = n.input(1);
  if (dt == 0) return; // Immediate flag delivery cannot advance or start the post-player reward beat.
  const dx = n.input(9) - n.input(11), dz = n.input(10) - n.input(12);
  let reward = n.state(3) - 1;
  if (reward == -1 && nowDead && !seen && Math.sqrt(dx * dx + dz * dz) < radius) { reward = 0; event(9004); }
  if (reward >= 0) {
    reward += dt;
    if (reward > delay) { reward = -2; event(9005); }
  }
  n.setState(3, reward + 1);
}
