// WASM-HOST H24 (MMO audit M10): one ABI-2 sim guest that misbehaves on purpose, and the smallest owner that drives it as
// OwnedSimBatchV2 does: capture through its own input inbox, then refuse a state candidate outside its declared domain
// (a call count: whole and never negative) before publishing. The guest cannot write a non-finite state: its compiler
// traps one.
import { layoutV2 } from '@wildshard/format/scriptWireV2';
import { SimBatchV2, type V2BatchResult } from '../../src/server/engine/script/simBatchV2';
import { InputInboxV2 } from '../../src/server/engine/script/inputInboxV2';
import { frozenSimGuest } from './sdk-built/scriptGuests';

/** One binding, one state slot, one parameter (`mode`) and two event rows. */
export const BAD_LAYOUT = layoutV2(1024, 1, new Map([[1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [9, 2]]));
/** `mode` 0 counts its calls in its state; 1 traps; 2 writes a negative count; 3 loops until its fuel is spent. */
const PROGRAM = `import * as ws from './sdk/as/wsV2';
export function onBinding():void{
  const mode=i32(ws.parameter(0));
  if(mode==1)unreachable();
  if(mode==2){ws.setState(0,-1);return;}
  if(mode==3){let spent:f64=0;while(spent>=0)spent+=1;ws.setState(0,spent);return;}
  ws.setState(0,ws.state(0)+1);
}`;
export function badModuleBytes(): Promise<Uint8Array> { return frozenSimGuest(PROGRAM, { io: BAD_LAYOUT.io, ioBytes: BAD_LAYOUT.bytes }); }

/** The four ways a module goes bad, each its own module: `retired` is a sound guest whose inbox holds an event naming an
 *  actor that has since left. */
export const BAD_MODES = { trap: 1, invalid: 2, fuel: 3, retired: 0 } as const;
export type BadMode = keyof typeof BAD_MODES;
const EVENT = 5, FUEL = 50_000;

export interface BadOwner { readonly batch: SimBatchV2; readonly results: V2BatchResult[]; state: number; step: () => void }
/** A module and its owner, stepped once per authoritative tick from 0. Nothing it does throws. */
export function badOwner(bytes: Uint8Array, mode: BadMode | 'good', fuel = FUEL): BadOwner {
  const batch = new SimBatchV2(bytes, { layout: BAD_LAYOUT, ordinal: 0, handle: 1, divisor: 2, bindings: [{ identity: 'bad', handle: 1 }], fuel, initFuel: 10_000, seed: [1, 2], output: [] });
  const inbox = new InputInboxV2(BAD_LAYOUT, { bindings: new Set(['bad']), players: new Set(), actions: new Map(), eventKinds: new Set([EVENT]), lagTicks: 0 });
  // The wolf was observed when this arrived; by the module's first call it has left the world.
  if (mode === 'retired') inbox.event(0, { binding: 'bad', kind: EVENT, subject: 'wolf', player: null, values: [0, 0, 0, 0] });
  const value = mode === 'good' ? 0 : BAD_MODES[mode], stateOut = BAD_LAYOUT.regions[2];
  if (stateOut === undefined) throw new Error('Missing state bank');
  let tick = 0;
  const owner: BadOwner = { batch, results: [], state: 0, step: () => {
    const at = tick++;
    owner.results.push(batch.advance(at, () => {
      const input = inbox.capture(at, new Map([['bad', { handle: 1, due: true, observed: new Map<number, string>() }]]), new Map());
      return { observations: { bindings: [{ identity: 'bad', handle: 1, self: 0, player: 0, observed: new Set<number>(), enabled: true, due: true, divisor: 2, fuel,
        previousTick: Math.max(0, at - 2), currentTick: at, state: [owner.state], parameters: [{ name: 'mode', value }], fields: [], sample: { atTick: at, target: 0 } }],
        players: [], edges: input.edges, events: input.events, actions: new Set<number>(), eventKinds: new Set([EVENT]) } };
    }, candidate => {
      const next = candidate.view.getFloat64(BAD_LAYOUT.io + stateOut.offset, true);
      if (!Number.isInteger(next) || next < 0) throw new Error('Invalid native v2 state candidate');
      return { commit: () => { owner.state = next; } };
    }));
  } };
  return owner;
}
