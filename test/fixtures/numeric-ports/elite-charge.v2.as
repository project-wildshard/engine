// WASM-HOST H13: shard-nalati src/behaviour/qara.as ported to ABI v2, a verbatim copy of the shard's source.
// Qara Batyr's night charge, on ABI v2 (the numeric frame; WASM-HOST H13 port of the ABI-v0 elite script).
// Native authority keeps the real crew and the 3D charge endpoints. Four slots keep
// the original clock, cooldown, phase-two pair and struck flag; no private Wasm state.
// Inputs 19/20 are the native along-lane fraction / height above ground.
// Parameters follow data/qaraBrain.ts in named groups below.
// A query the frame has not answered yet reads zeros; the host answers it and runs the tick again, so only a
// fully answered run counts. A refused query traps, as under ABI v0.
import * as n from './sdk/as/wsNumeric';
@inline function input(i: i32): f64 { return n.input(i); }
const PARAMETERS: i32 = 31;
// The declared parameters, read where they are used: each read finds the one answer the host gave this run (no Wasm
// allocation holds a copy), or zero while it is still unanswered.
function parameter(i: i32): f64 { return n.query(410) === 0 ? 0 : n.reply(i); }

// Exact page Math, through the admitted host query (never AssemblyScript libm).
function math(op: f64, x: f64, y: f64): f64 {
  const kx = Math.trunc(x / 8192), ky = Math.trunc(y / 8192);
  const count = n.query(1, op, kx, x - kx * 8192, ky, y - ky * 8192);
  if (count === 0) return 0;
  if (count !== 1) unreachable();
  return n.reply(0);
}
function emit(op: f64, a: f64, b: f64, c: f64): void { n.effect(op, a, b, c, 0); }
function field(id: f64, value: f64): void { emit(1, id, value, 0); }
function verb(id: f64, value: f64): void { emit(3, id, input(3), value); }
function args(x: f64, z: f64): void { field(41, x); field(42, z); }
function target(x: f64, z: f64): void { args(x, z); verb(12, 0); }
// Native puppet steering keeps the page's think cadence (mem.v / mem.turn).
function steer(speed: f64, turn: f64): void { args(speed, turn); verb(2, 0); }
function drawLane(alpha: f64): void { args(alpha, 0); verb(12, 4); }
const WAIT: f64 = 0, CIRCLE: f64 = 1, WHEEL: f64 = 2, CHARGE: f64 = 3, OPEN: f64 = 4, HOME: f64 = 5;
let clock: f64 = 0, cooldown: f64 = 0, pairs: f64 = 0, struck: f64 = 0;
function nextCharge(p2: bool): void {
  if (p2 && pairs === 0) { pairs = 1; verb(1, WHEEL); clock = 0; return; }
  pairs = 0; verb(1, CIRCLE); cooldown = p2 ? parameter(27) : parameter(26);
}
export function onTick(): void {
  const answered = n.query(410);
  if (answered !== 0 && answered !== PARAMETERS) unreachable();
  clock = input(21) + input(1); cooldown = input(22); pairs = input(23); struck = input(24);
  const mode = input(4), p2 = input(6) !== 0, px = input(9), pz = input(10), x = input(11), z = input(12);
  switch (mode) {
    case WAIT: target(x, z); steer(0, parameter(0)); break;
    case HOME:
      target(parameter(28), parameter(29)); steer(parameter(1), parameter(2));
      if (math(4, x - parameter(28), z - parameter(29)) < parameter(3)) verb(1, WAIT);
      break;
    case CIRCLE: {
      const angle = math(3, x - px, z - pz) + parameter(5);
      target(px + math(1, angle, 0) * parameter(4), pz + math(2, angle, 0) * parameter(4));
      steer(parameter(6), parameter(7)); cooldown -= input(1);
      if (cooldown <= 0) { verb(1, WHEEL); clock = 0; verb(5, 0); }
      break;
    }
    case WHEEL: {
      target(px, pz); steer(parameter(8), parameter(9));
      const dx = px - x, dz = pz - z, length = math(4, dx, dz);
      const d = length === 0 ? 1 : length;
      args(px + dx / d * parameter(10), pz + dz / d * parameter(10)); verb(12, 1);
      drawLane(parameter(11) + parameter(12) * Math.min(1, clock / parameter(13)));
      if (clock > parameter(14)) { verb(1, CHARGE); clock = 0; struck = 0; verb(4, 0); }
      break;
    }
    case CHARGE:
      verb(12, 2); steer(parameter(15), parameter(16)); drawLane(parameter(17));
      if (struck === 0 && input(7) < parameter(18) && input(20) < parameter(19)) {
        struck = 1; args(parameter(20), 0); verb(12, 5);
      }
      if (input(19) >= parameter(21) || clock > parameter(22)) {
        verb(11, 0);
        if (struck === 0) { verb(1, OPEN); clock = 0; verb(4, 1); }
        else nextCharge(p2);
      }
      break;
    case OPEN:
      args(parameter(25), 0); verb(12, 3); steer(parameter(23), parameter(24));
      if (clock > parameter(30)) nextCharge(p2);
      break;
    default: unreachable();
  }
  field(1, clock); field(2, cooldown); field(3, pairs); field(4, struck);
}
