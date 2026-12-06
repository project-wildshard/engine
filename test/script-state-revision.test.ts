import { beforeAll, expect, test } from 'vitest';
import { ScriptHost } from '../src/shared/engine/script/host';
import { ScriptWorld } from '../src/shared/engine/script/effects';
import { numericGuest } from './fixtures/sdk-built/scriptGuests';

// WASM-HOST H13: the Template scene hook's shape on ABI v2: the action (input 2) bumps a state slot; `witness` keeps
// door.as's tick counter in a second slot.
const module = (witness: boolean): string => `import * as n from './sdk/as/wsNumeric';
export function onTick(): void {
  if (n.input(2) == 1) n.setState(0, n.state(0) + 1);
  ${witness ? 'n.setState(1, n.state(1) + 1);' : ''}
}`;
let atRest: Uint8Array = new Uint8Array(), counting: Uint8Array = new Uint8Array();
beforeAll(async () => {
  [atRest, counting] = await Promise.all([numericGuest('rest', { 'rest.ts': module(false) }), numericGuest('counting', { 'counting.ts': module(true) })]);
});
function lane(bytes: Uint8Array): { host: ScriptHost; tick: (tick: number, action?: number) => void } {
  const host = new ScriptHost({ world: new ScriptWorld({ fields: {}, archetypes: [], events: [], maxEntities: 1 }, [{ id: 1, name: 'door', position: [0, 0, 0], fields: {}, frozen: false, interactive: true }]), query: () => [] });
  host.install('door', bytes);
  return { host, tick: (tick, action = 0) => { host.beginTick(tick); expect(host.call('door', 1, [tick, 1 / 60, action]).ok).toBe(true); } };
}

test('an at-rest lane keeps its state revision while only the clock and the ABI rows move', () => {
  const { host, tick } = lane(atRest);
  tick(0); const rest = host.stateRevision();
  // Every call rewrites the input frame (the tick included) and clears the effects; neither is state.
  for (let t = 1; t <= 600; t++) tick(t);
  expect(host.stateRevision()).toBe(rest);
  // A real change (the action bumps the guest counter) advances it once, then it rests again.
  tick(601, 1); const changed = host.stateRevision();
  expect(changed).toBeGreaterThan(rest);
  for (let t = 602; t <= 900; t++) tick(t);
  expect(host.stateRevision()).toBe(changed);
});

test('a guest that counts ticks (the Template door witness) changes state every tick', () => {
  const { host, tick } = lane(counting);
  tick(0); let last = host.stateRevision();
  for (let t = 1; t <= 5; t++) { tick(t * 300); const next = host.stateRevision(); expect(next).toBeGreaterThan(last); last = next; }
});
