// Meta MMO-OBSERVABILITY OB10 (friction F33): the drop card names an AggregateError's inner errors, as the error card does.
import { expect, test } from 'vitest';
import { describeError } from '../../../shared/engine/core/faults';
import { describeDropError } from './dropNotice';

test('the drop card names the inner errors of a load that failed and whose cleanup failed', () => {
  const load = new Error('Discovery of driftwood-isle answered 404'), cleanup = new TypeError('terrain tile mask is gone');
  const aggregate = new AggregateError([load, cleanup], 'Level load and cleanup failed', { cause: load });
  const drop = describeDropError(aggregate);
  expect(drop.message).toBe('AggregateError: Level load and cleanup failed [1/2 Error: Discovery of driftwood-isle answered 404 | 2/2 TypeError: terrain tile mask is gone]');
  expect(drop.message).toBe(describeError(aggregate).message);
  expect(drop.stack).toContain('Caused by: TypeError: terrain tile mask is gone');
  expect(describeDropError(load).message).toBe('Error: Discovery of driftwood-isle answered 404');
});

test('TP14: the card marking one step on every paint reads the stored step once', async () => {
  const { DropNotes } = await import('./dropNotice');
  const values = new Map<string, unknown>();
  let reads = 0;
  const notes = new DropNotes({
    read: (key) => { reads += 1; return (values.get(key) ?? null) as never; },
    write: (key, value) => { values.set(key, value); }, clear: (key) => { values.delete(key); },
  });
  notes.markStep({ world: 'pine-hollow', name: 'Pine Hollow', step: 'Start' });
  notes.markStep({ step: 'Home region' });
  reads = 0;
  for (let paint = 0; paint < 50; paint++) notes.markStep({ step: 'Home region' });
  expect(reads).toBe(0);
  notes.markStep({ step: 'Spawn detail' });
  expect((values.get('step') as { step: string; trail: string[] }).step).toBe('Spawn detail');
  // the player left: the breadcrumb is gone, and a later mark of the same step writes it again
  notes.leftByPlayer();
  notes.markStep({ step: 'Spawn detail' });
  expect((values.get('step') as { step: string }).step).toBe('Spawn detail');
});
