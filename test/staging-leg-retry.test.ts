// @vitest-environment node
// Meta LEAN-RELEASE LR5 (D6): a failed staging leg runs once more in place before the train holds. A retry that passes
// writes `FLAKE vX.Y.Z <leg>: <first error>`; two failures hold. Made-up legs only.
import {expect, test} from 'vitest';
import {candidateLegs, retryLeg} from '../src/scripts/page-release/staging-deploy.mjs';

const harness = (answers: (string | Error)[]) => {
  const flakes: string[] = [], logs: string[] = [], tries: number[] = [];
  const run = (attempt: number) => {
    tries.push(attempt);
    const answer = answers[attempt - 1] ?? 'ok';
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  };
  const problem = (value: string | undefined) => (value === 'ok' ? undefined : `${value ?? 'nothing'} held`);
  return {flakes, logs, tries, input: {leg: 'zone entry', release: 'v0.1.117', run, problem, flake: (line: string) => { flakes.push(line); }, log: (line: string) => { logs.push(line); }}};
};

test('a leg that passes first time runs once and writes no FLAKE', async () => {
  const rig = harness(['ok']);
  expect(await retryLeg(rig.input)).toBe('ok');
  expect(rig.tries).toEqual([1]);
  expect(rig.flakes).toEqual([]);
});

test('a leg that passes on the second try passes, with a FLAKE receipt naming the first error', async () => {
  const held = harness(['pine -> dunes', 'ok']);
  expect(await retryLeg(held.input)).toBe('ok');
  expect(held.tries).toEqual([1, 2]);
  expect(held.flakes).toEqual(['FLAKE v0.1.117 zone entry: pine -> dunes held']);
  const died = harness([new Error('browser died\n  at x'), 'ok']);
  expect(await retryLeg(died.input)).toBe('ok');
  expect(died.flakes).toEqual(['FLAKE v0.1.117 zone entry: browser died']);
});

test('two failures hold: the second answer stands and no FLAKE is written', async () => {
  const twice = harness(['a -> b', 'c -> d']);
  expect(await retryLeg(twice.input)).toBe('c -> d');
  expect(twice.tries).toEqual([1, 2]);
  expect(twice.flakes).toEqual([]);
  const thrown = harness(['a -> b', new Error('gone again')]);
  await expect(retryLeg(thrown.input)).rejects.toThrow('gone again');
  expect(thrown.flakes).toEqual([]);
  // Through the candidate legs, the held second answer is the train's hold.
  const legs = await candidateLegs({build: 'b'.repeat(40), qa: () => Promise.resolve('ok'), tour: () => retryLeg(harness(['x', 'y']).input),
    qaProblem: () => undefined, tourProblem: (value: string | undefined) => (value === 'ok' ? undefined : `${value ?? ''} held`)});
  expect(legs).toMatchObject({problem: 'y held', step: 'zone entry'});
});
