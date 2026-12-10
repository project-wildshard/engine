import { expect, test } from 'vitest';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { assemblyKeeper } from '../src/server/game/shardfile/nativeAssembly';

// HOST-AUDIT HA15: a native assembly's keeper takes the decision rows its own hosts run. A shard-bound row over
// `sim/bodies` is the body scripts' (kept, so the declared host never runs it twice); a shard-bound row that binds no
// actor and no body (a zone's rules over its camps) is no assembly host's, so the declared host runs it; an actorless
// quest row, a row on an undeclared body and a boss row stay the keeper's as before.
const row = (id: string, binding: object, extra: object = {}): object => ({ abi: '2.0', actors: {}, binding, commands: [], id,
  module: `blobs/wasm/${'0'.repeat(64)}.wasm`, on: ['tick'], onFail: 'hold', pages: 1, params: {}, reads: [], side: 'sim',
  source: 'behaviour/rows.as', state: [], stateVersion: 1, tick: 10, timers: [], ...extra });
test('a shard-bound row with no actor and no body is the declared host\'s; every other actorless row stays kept', () => {
  const shard = { creatures: { spawns: [{ id: 'herd.1' }] } } as unknown as Shardfile;
  const sections = new Map<string, unknown>([['sim/scripts', [
    row('camps', { shard: true }),
    row('barrels', { shard: true }, { bodies: { barrel: 'barrel' } }),
    row('quest', { quest: 'q' }),
    row('stranger', { shard: true }, { actors: { a: 'not.declared' } }),
    row('herd', { shard: true }, { actors: { a: 'herd.1' } }),
    row('boss', { shard: true }, { actors: { a: 'herd.1' } }),
  ]]]);
  expect([...assemblyKeeper(shard, sections, new Set(['boss'])).scripts].sort()).toEqual(['barrels', 'boss', 'quest', 'stranger']);
});
