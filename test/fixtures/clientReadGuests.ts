// WASM-HOST H13: the client-lane test guests on ABI v2 (they were raw ABI v0 modules). The numeric frame keeps the v0
// input rows: input 4 is the entity's x, input 7 the read count and the reads follow from input 8.
import { numericGuest } from './sdk-built/scriptGuests';

/** Two effects from the reads it is given: an offset (the first read, or 0) and a rotation (x / 10). */
export function clientReadGuest(): Promise<Uint8Array> {
  return numericGuest('client-read', { 'client-read.ts': `import * as n from './sdk/as/wsNumeric';
export function onTick(): void {
  const count = i32(n.input(7));
  n.effect(101, count == 0 ? 0 : n.input(8), 0, 0, 0);
  n.effect(102, n.input(4) / 10, 0, 0, 0);
}` });
}
/** The same two effects and a scale (the last read, or 1); it counts its calls in a state slot. */
export function clientPoseGuest(): Promise<Uint8Array> {
  return numericGuest('client-pose', { 'client-pose.ts': `import * as n from './sdk/as/wsNumeric';
export function onTick(): void {
  n.setState(0, n.state(0) + 1);
  const count = i32(n.input(7));
  n.effect(101, count == 0 ? 0 : n.input(8), 0, 0, 0);
  n.effect(102, n.input(4) / 10, 0, 0, 0);
  n.effect(103, count == 0 ? 1 : n.input(7 + count), 1, 1, 0);
}` });
}
