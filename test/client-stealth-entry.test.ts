// HOST-AUDIT HA20: the senses page's crouch. The old stealth entry's tests left with it (plan/ha20-delete).
import { expect, test } from 'vitest';
import { Scope } from '../src/shared/engine/app/scope';
import { App } from '../src/client/engine/app/app';
import type { ShardContext } from '../src/client/game/shard/context';
import { installSensesView } from '../src/client/game/shardfile/sensesView';
import { createShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { emptyShardfile } from '../src/shared/host/author';
import { legacyDouble } from '@wildshard/engine/test/FakeGame';

const senses = {version: 1, cover: [{id: 'tall', kind: 'field', tags: [], notice: 0, crouch: true, still: false, worldField: {id: 'grass', channel: 0, min: 0.5}}], ambush: {damage: 2, crit: 0}};
test('the senses page lets the player crouch: held always, the toggle latching on each press', () => {
  const answers: ((request: {want: boolean; via: 'toggle' | 'hold'}) => {allowed: boolean; latched: boolean})[] = [];
  const ctx = {answer: (_name: string, fn: (typeof answers)[number]) => { answers.push(fn); }} as unknown as Pick<ShardContext, 'answer'>;
  expect(installSensesView(ctx, {version: 1, ambush: {damage: 2, crit: 0}}), 'senses that read no crouch take none').toBe(false);
  expect(installSensesView(ctx, senses)).toBe(true);
  const [answer] = answers; if (answer === undefined) throw new Error('No crouch answer');
  expect(answer({want: true, via: 'hold'})).toEqual({allowed: true, latched: false});
  expect(answer({want: true, via: 'toggle'})).toEqual({allowed: false, latched: true});
  expect(answer({want: true, via: 'toggle'}), 'a held key is one press').toEqual({allowed: false, latched: true});
  expect(answer({want: false, via: 'toggle'})).toEqual({allowed: false, latched: true});
  expect(answer({want: true, via: 'toggle'})).toEqual({allowed: false, latched: false});
});
test('HA20: the senses crouch stands on the entered scope with the plan\'s prepare-play phase, never on a resident one', async () => {
  const { installClientPhase } = await import('../src/client/game/shardfile/clientPlan');
  const product = createShardFolder({slug: 'orchard', revision: 1, shardfile: emptyShardfile({slug: 'orchard', name: 'Orchard', author: 'Test', revision: 1, seed: 1}),
    sections: new Map<string, unknown>([['actors/senses', senses]]), files: new Map(), read: () => Promise.reject(new Error('no file read'))});
  const run = async (lifetime: 'resident' | 'entered' | undefined): Promise<boolean> => {
    const scope = new Scope('senses-phase'), app = new App();
    const ctx = legacyDouble<ShardContext>({scope, app, product, answer(name, fn) { app.events.answer(name, fn, scope); }});
    try {
      await installClientPhase(ctx, {version: 1, features: []} as never, 'prepare-play', scope, lifetime);
      return app.events.ask('player.crouch', {want: true, via: 'hold'}).allowed;
    } finally { scope.dispose(); }
  };
  expect(await run('entered'), 'a regional entry').toBe(true);
  expect(await run(undefined), 'a page').toBe(true);
  expect(await run('resident'), 'the resident half outlives the entry').toBe(false);
});
