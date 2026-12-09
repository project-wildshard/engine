import { expect, test } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import { engineRead } from '@wildshard/engine/ui/engineReads';
import { serveQuestReads } from './story';

// HOST-AUDIT HA28: the story's quest reads: the active step's objective with its counter, and the counter itself.
test('the active chapter serves its step line and counter as the quest reads', () => {
  let active: { current: { objective: string } | null; counter: () => { n: number; of: number } | null } | null = null;
  const scope = new Scope('quest-reads');
  serveQuestReads({ get active() { return active as never; } }, scope);
  expect(engineRead('quest.step')).toBeUndefined();
  active = { current: { objective: 'Light the lamps ({n}/{of})' }, counter: () => ({ n: 2, of: 5 }) };
  expect([engineRead('quest.step'), engineRead('quest.count'), engineRead('quest.count.max')]).toEqual(['Light the lamps (2/5)', 2, 5]);
  scope.dispose();
  expect(engineRead('quest.step')).toBeUndefined();
});
