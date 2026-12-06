// WASM-HOST H13: an ABI-v0 species brain (SHARD-PLATFORM SF27, engine game/plugin/brain.ts): one pure call per decision.
// Inputs: 0 tick, 1 dt, 2 phase (1 think, 2 act), 3 entity, 4 alive, 5 calm, 6 clock, 7 distance, 8 yaw to the player,
// 9-10 player x z, 11-12 actor x z, 13 yaw, 14 seed hash, 15 strike phase, 16 strike busy, 17 slot 0, 18 memory 0.
// Answers: slot 0 counts calls, memory 0 keeps the distance, a steer toward the player (yaw from the math query's atan2)
// on act, and the strike (event 7) in reach.
@external("env", "query") declare function query(kind: i32, request: i32, response: i32): i32;
export function abi_version(): i32 { return 0; }
export function init(lo: i32, hi: i32): void {}
export function in_ptr(): i32 { return 16384; }
export function in_cap(): i32 { return 4096; }
export function out_ptr(): i32 { return 24576; }
export function out_cap(): i32 { return 8; }
let count: i32 = 0;
export function out_count(): i32 { return count; }
@inline function input(i: i32): f64 { return load<f64>(16384 + i * 8); }
@inline function record(op: f64, a: f64, b: f64, c: f64): void {
  const at = 24576 + count * 40; store<f64>(at, op); store<f64>(at + 8, a); store<f64>(at + 16, b); store<f64>(at + 24, c); store<f64>(at + 32, 0); count++;
}
export function on_tick(): void {
  count = 0;
  const phase = input(2), distance = input(7), busy = input(16);
  record(1, 1, input(17) + 1, 0);
  record(1, 21, Math.min(distance, 1e6), 0);
  if (phase !== 2) return;
  store<f64>(20000, 3); store<f64>(20008, 0); store<f64>(20016, input(9) - input(11)); store<f64>(20024, 0); store<f64>(20032, input(10) - input(12));
  store<f64>(20040, 0); store<f64>(20048, 0); store<f64>(20056, 0);
  if (query(1, 20000, 21000) !== 1) unreachable();
  const yaw = load<f64>(21000);
  record(1, 31, yaw, 0); record(1, 32, Math.min(distance, 4), 0); record(1, 33, 3, 0);
  if (distance < 2 && busy === 0) record(3, 7, 1, 0);
}
