import { expect, test } from 'vitest';
import { QuestStepRunner, type QuestStepFrame, type QuestStepSignal } from './steps';
import { QuestStepDecision, type QuestStepDecisionRows } from './stepDecision';

// HOST-AUDIT HA19 (lane quest-wasm): the generic step host on a zone's decision answers each finished step as the
// step runner does on the same rows. The rows are a two-step chain shaped like the first zone's (a paid talk gated on two
// flags, a follow), both answered on one channel; the program is a stand-in for the zone's compiled one, deciding those rows' conditions.
const RULES = { version: 1, guards: [], steps: [
  { id: 'payment', kind: 'talk', target: 'keeper', when: { all: ['errand:thanked'], none: ['errand:paid'] },
    effects: [{ kind: 'flag', flag: 'errand:paid' }, { kind: 'item', item: 'ribbon', count: 3 }, { kind: 'item', item: 'resin', count: 4 }] },
  { id: 'guide', kind: 'follow', target: 'guide', effects: [{ kind: 'flag', flag: 'followed:guide' }] },
] };
const PROGRAM = { bytes: '', script: { abi: '2.0', binding: { shard: true }, commands: ['channel'], id: 'zone.life', module: `blobs/wasm/${'c'.repeat(64)}.wasm`,
  on: ['signal'], onFail: 'hold', pages: 1, params: {}, reads: ['field'], side: 'sim', source: 'behaviour/life.as', state: [], stateVersion: 1, tick: null,
  fields: { thanked: 'quest.thanked', paid: 'quest.paid' }, signals: { talkKeeper: 'quest.talkKeeper', followGuide: 'quest.followGuide' },
  channels: { accept: 'accept' } } };
const DECISION = {
  program: PROGRAM,
  signals: { 'quest.talkKeeper': { kind: 'talk', target: 'keeper' }, 'quest.followGuide': { kind: 'follow', target: 'guide' } },
  observations: { 'quest.thanked': { source: { flag: 'errand:thanked' }, on: 'quest.talkKeeper' }, 'quest.paid': { source: { flag: 'errand:paid' }, on: 'quest.talkKeeper' } },
  actions: { 'quest.talkKeeper': { accept: RULES.steps[0]?.effects ?? [] }, 'quest.followGuide': { accept: RULES.steps[1]?.effects ?? [] } },
} as unknown as QuestStepDecisionRows;
const asked: { signal: string; values: Readonly<Record<string, number>> }[] = [];
/** The zone program's decision, as its `quest.as` writes it. */
const program = { project(signal: string, values: Readonly<Record<string, number>>): Readonly<Record<string, number>> {
  asked.push({ signal, values });
  if (signal === 'quest.talkKeeper') return { accept: values['quest.thanked'] === 1 && values['quest.paid'] !== 1 ? 1 : 0 };
  if (signal === 'quest.followGuide') return { accept: 1 };
  throw new Error(`Unknown signal ${signal}`);
} };

const FLAGS = ['errand:thanked', 'errand:paid', 'followed:guide', 'other'];
const SIGNALS: QuestStepSignal[] = [{ kind: 'talk', target: 'keeper' }, { kind: 'talk', target: 'stranger' }, { kind: 'follow', target: 'guide' },
  { kind: 'follow', target: 'keeper' }, { kind: 'kill', target: 'guide' }, { kind: 'interact', target: 'keeper' }];

test('quest-wasm: the decision host answers every step as the runner does, frame for frame', () => {
  const runner = new QuestStepRunner(RULES), host = new QuestStepDecision(program, DECISION);
  let fired = 0;
  for (let mask = 0; mask < 1 << FLAGS.length; mask++) for (const inventory of [undefined, { ribbon: 1 }]) for (const signal of SIGNALS) {
    const frame: QuestStepFrame = { flags: FLAGS.filter((_flag, i) => (mask & 1 << i) !== 0), ...inventory === undefined ? {} : { inventory } };
    const run = (steps: { signal: typeof runner.signal }) => { try { return steps.signal(signal, frame); } catch (error) { return { refused: String(error) }; } };
    const before = run(runner), after = run(host);
    expect(after, `${signal.kind} ${signal.target} ${frame.flags.join(',')} ${String(inventory !== undefined)}`).toEqual(before);
    if (Array.isArray(before) && before.length > 0) fired++;
  }
  expect(fired).toBeGreaterThan(0);
  expect(host.writes.toSorted()).toEqual(runner.writes.toSorted());
});

test('quest-wasm: the host asks only the named signal, with only that signal\'s observations', () => {
  const host = new QuestStepDecision(program, DECISION);
  asked.length = 0;
  host.signal({ kind: 'follow', target: 'guide' }, { flags: ['errand:thanked'] });
  host.signal({ kind: 'talk', target: 'stranger' }, { flags: [] });
  host.signal({ kind: 'talk', target: 'keeper' }, { flags: ['errand:thanked'], inventory: {} });
  expect(asked).toEqual([{ signal: 'quest.followGuide', values: {} }, { signal: 'quest.talkKeeper', values: { 'quest.thanked': 1, 'quest.paid': 0 } }]);
});
