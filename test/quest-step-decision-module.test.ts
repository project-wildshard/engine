import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import * as v from 'valibot';
import { QuestTableStepRulesSchema } from '@wildshard/format/questRuntime';
import { Scope } from '@wildshard/engine/app/scope';
import { ReturnProgram } from '../src/shared/game/population/returnProgram';
import { QuestStepRunner, type QuestStepFrame, type QuestStepSignal } from '../src/shared/game/quest/steps';
import { QuestStepDecision } from '../src/shared/game/quest/stepDecision';
import { questTalkSteps } from '../src/shared/game/quest/talkSteps';

// HOST-AUDIT HA19 (lane quest-wasm): the first zone's chain, old host against new, step for step. The fixture is that
// zone's step rules, its decision and its compiled life module (zone-life.wasm) as it ships with `boss` and `questWasm` on (the King's
// law, the contracts and `quest.as` folded in), written by the zone repo's test/quest-wasm.test.ts (WS_QUEST_WASM_OUT). The runner
// evaluates the rows; the host asks the module. Every finished step, in every flag state, with and without a pack, gives
// the same effects or the same refusal.
interface Fixture { rules: unknown; decision: unknown; lend: Parameters<typeof ReturnProgram.lendModules>[2][number] }
const fixture = JSON.parse(readFileSync(new URL('fixtures/quest-wasm/zone-steps.json', import.meta.url), 'utf8')) as Fixture;
const binary = new Uint8Array(readFileSync(new URL('fixtures/quest-wasm/zone-life.wasm', import.meta.url)));

test('quest-wasm: the zone\'s step decision answers every step as the runner does on its rows', () => {
  const row = v.parse(QuestTableStepRulesSchema, { id: 'zone', rules: fixture.rules, decision: fixture.decision });
  if (row.decision === undefined) throw new Error('The fixture carries no decision');
  const owner = new Scope('quest-wasm.zone');
  const program = row.decision.program as unknown as { v2: { artifact: { hash: string } } };
  ReturnProgram.lendModules(owner, new Map([[program.v2.artifact.hash, binary]]), [fixture.lend]);
  const runner = new QuestStepRunner(row.rules), host = new QuestStepDecision(ReturnProgram.page(row.decision.program, owner), row.decision);
  const flags = ['errand:thanked', 'errand:paid', 'followed:stag', 'met:ranger'];
  const signals: QuestStepSignal[] = [{ kind: 'talk', target: 'miller' }, { kind: 'talk', target: 'ranger' }, { kind: 'talk', target: 'trader' },
    { kind: 'follow', target: 'stag' }, { kind: 'kill', target: 'antler-king' }, { kind: 'interact', target: 'lantern.pond' }];
  let compared = 0, fired = 0;
  for (let mask = 0; mask < 1 << flags.length; mask++) for (const inventory of [undefined, { 'amber-resin': 2 }]) for (const signal of signals) {
    const frame: QuestStepFrame = { flags: flags.filter((_flag, i) => (mask & 1 << i) !== 0), ...inventory === undefined ? {} : { inventory } };
    const run = (steps: Pick<QuestStepRunner, 'signal'>) => { try { return steps.signal(signal, frame); } catch (error) { return { refused: String(error) }; } };
    const before = run(runner), after = run(host);
    expect(after, `${signal.kind} ${signal.target} [${frame.flags.join(',')}] pack ${String(inventory !== undefined)}`).toEqual(before);
    compared++; if (Array.isArray(before) && before.length > 0) fired++;
  }
  expect(compared).toBe(192);
  // the paid talk fires in its four flag states with a pack, the follow in all sixteen with and without
  expect(fired).toBe(4 + 32);
  expect(host.writes.toSorted()).toEqual(runner.writes.toSorted());
  owner.dispose();
});

// HOST-AUDIT HA19 (lane quest-wasm-3): the page's talk steps. A page whose talks name the quest table's step rules row
// asks that row's decision on the page's own copy of the module, through the same host; its talks, old rows against new.
test('quest-wasm-3: the page\'s talks ask the zone\'s decision as its runner did', () => {
  const row = v.parse(QuestTableStepRulesSchema, { id: 'zone', rules: fixture.rules, decision: fixture.decision });
  if (row.decision === undefined) throw new Error('The fixture carries no decision');
  const owner = new Scope('quest-wasm-3.page'), program = row.decision.program as unknown as { v2: { artifact: { hash: string } } };
  ReturnProgram.lendModules(owner, new Map([[program.v2.artifact.hash, binary]]), [fixture.lend]);
  const page = (rows: unknown): ReturnType<typeof ReturnProgram.page> => ReturnProgram.page(rows, owner);
  const old = questTalkSteps(fixture.rules, undefined, page), now = questTalkSteps({ table: 'zone' }, { stepRules: [row] }, page);
  expect(old).toBeInstanceOf(QuestStepRunner);
  expect(now).toBeInstanceOf(QuestStepDecision);
  const flags = ['errand:thanked', 'errand:paid', 'followed:stag', 'met:ranger'];
  let fired = 0;
  for (let mask = 0; mask < 1 << flags.length; mask++) for (const target of ['miller', 'ranger', 'trader']) {
    const frame: QuestStepFrame = { flags: flags.filter((_flag, i) => (mask & 1 << i) !== 0), inventory: { 'amber-resin': 2 } };
    const before = old.signal({ kind: 'talk', target }, frame);
    expect(now.signal({ kind: 'talk', target }, frame), `${target} [${frame.flags.join(',')}]`).toEqual(before);
    if (before.length > 0) fired++;
  }
  expect(fired).toBe(4);
  expect(() => questTalkSteps({ table: 'other' }, { stepRules: [row] }, page)).toThrow();
  owner.dispose();
});
