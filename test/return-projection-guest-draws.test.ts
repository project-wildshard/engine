import { expect, test } from 'vitest';
import { parseReturnProjectionV2 } from '@wildshard/format/returnProjectionV2';
import { ReturnProjectionV2 } from '../src/shared/game/population/returnProjectionV2';
import { guestDraw } from '../src/server/engine/script/decision';
import { Scope } from '../src/shared/engine/app/scope';
import { pinnedReturnProjection } from './fixtures/sdk-built/scriptGuests';

// HOST-AUDIT HA18 (lane pine-elites-3): a module in a spawn-script guest's place draws the guest's own stream in-module.
// Lent the guest's continuation (algorithm 2: its seed words, counter, binding and instance, the high words too), its
// draws are the guest's read op 12 draws (`guestDraw`, the guest's counter mix) in order, and the counter it leaves
// goes back to the guest. Pine's elite laws draw this way (the wander, Ironhide's again, the ghost's comeback, the rivals).
const SOURCE = ["import {Read,Do,Channel} from './generated/guestDraws';",
  'export function onSignal(signal:i32,value:f64,source:i32):void{',
  '  const n=i32(Read.field(0,1));',
  '  if(n>0)Do.channel(Channel.a,Read.random());if(n>1)Do.channel(Channel.b,Read.random());if(n>2)Do.channel(Channel.c,Read.random());}', ''].join('\n');
const names = { fields: { n: 'n' }, channels: { a: 'a', b: 'b', c: 'c' }, signals: { draw: 'draw' } };
const registry = (list: readonly string[]): Map<string, number> => new Map(list.map((name, index) => [name, index + 1] as const));
const built = await pinnedReturnProjection({ id: 'guestDraws', abi: '2.0', side: 'sim', module: `blobs/wasm/${'0'.repeat(64)}.wasm`, source: 'behaviour/guestDraws.as',
  binding: { shard: true }, pages: 1, onFail: 'hold', on: ['signal'], tick: null, reads: ['field', 'random'], commands: ['channel'], ...names,
  stateVersion: 1, state: [], params: {} }, { fields: registry(['n']), signals: registry(['draw']), channels: registry(['a', 'b', 'c']) },
new Map([['behaviour/guestDraws.as', SOURCE]]), { asLineCeiling: 100, outputCapacity: 8 });
const row = parseReturnProjectionV2({ ...(built.candidate as object), bytes: Buffer.from(built.binary).toString('base64') });

test.each([
  { seed: [7, 9] as const, counter: 41, binding: 3, instance: 2, n: 3 },
  { seed: [0xdeadbeef, 0x01234567] as const, counter: 2 ** 33 + 5, binding: 2 ** 32 + 7, instance: 2 ** 34 + 1, n: 3 },
  { seed: [1, 2] as const, counter: 0, binding: 1, instance: 0, n: 1 },
])('a module draws its guest\'s stream in-module, as the guest does (counter $counter)', ({ seed, counter, binding, instance, n }) => {
  const scope = new Scope('guest-draws'), program = new ReturnProjectionV2(row, scope), adopted: number[] = [];
  try {
    const guest = { guest: { state: () => [seed[0], seed[1], counter, binding, instance] as const, adopt: (next: number) => { adopted.push(next); } } };
    const prepared = program.prepare('draw', { n }, guest);
    const expected = Array.from({ length: n }, (_unused, k) => guestDraw(seed, binding, instance, counter + k));
    expect(['a', 'b', 'c'].slice(0, n).map(name => prepared.values[name])).toEqual(expected);
    prepared.accept();
    expect(adopted).toEqual([counter + n]);
  } finally { scope.dispose(); }
});
