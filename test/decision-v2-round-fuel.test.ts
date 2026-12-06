// WASM-HOST (found writing H12): a v2 decision call answers its reads in rounds (DecisionModuleV2), each round re-run
// from the rewound image. The call's fuel is the sum over all its rounds: a guest whose reads chain (each answer names
// the next read, so each round finds one new miss) must not run up to 16 times its budget by spending just under the
// budget every round. Today's charge is the sum; a call whose rounds together pass the budget is refused, and its whole
// spend still reaches the tick's fuel.
import { describe, expect, test } from 'vitest';
import { DecisionModuleV2 } from '../src/shared/engine/script/decisionModuleV2';
import { decisionGuest } from './fixtures/decisionHarness';

// Six chained reads: each read's argument is the last answer plus one, so round n answers n reads and misses one more.
// Before each read the guest burns a loop whose bound depends on the tick, so no compiler folds it away.
const BODY = `let a:f64=0;
for(let r:i32=0;r<6;r++){let s:f64=0;for(let i:i32=0;i<i32(tick())+400;i++){s+=f64(i)*0.5;}a=read(1,a+1+(s<0?1:0),0);}`;

interface Run { readonly fuel: number; readonly rounds: number; readonly error: unknown }
async function run(limit: number): Promise<Run> {
  let reads = 0;
  const module = new DecisionModuleV2(await decisionGuest(BODY), 1, [7, 0], {
    read: (_op: number, a: number): number => { reads++; return a + 1; },
    list: () => 0,
  });
  module.rewind(); module.begin(limit);
  module.prepare({ binding: 1, self: 0, instance: 0, rng: 0, lastCall: 0, tick: 6, states: 0, params: 0 });
  let error: unknown = null;
  try { module.invoke('ws_handle'); } catch (caught) { error = caught; }
  return { fuel: module.fuel, rounds: reads + 1, error };
}

describe('a v2 decision call pays for every round', () => {
  test('the charge is the sum of its rounds, and a call over budget across rounds is refused', async () => {
    const free = await run(50_000_000);
    expect(free.error).toBeNull();
    expect(free.rounds).toBe(7);
    // Every round runs the same six loops, so one round costs at most a seventh of the whole (it misses early in no round).
    const round = Math.ceil(free.fuel / free.rounds);
    // A budget that covers any one round but not all seven together.
    const budget = round * 3;
    const tight = await run(budget);
    expect(tight.error).toBeInstanceOf(Error);
    expect(String(tight.error)).toMatch(/fuel/u);
    // The refused call still charged everything it ran, and never more than its budget.
    expect(tight.fuel).toBe(budget);
  });
});
