import { expect, test, vi } from 'vitest';
import { heldVerbSlots } from '../src/client/engine/input/gameplay';

// HOST-AUDIT HA14: a held row's touch verbs reach the touch layout. Its attack, aim, heavy and lock stay the layout's own
// discs (the mode reads them, `touchModeOf`); the verbs past them fill the two verb slots, in the row's order.
test('a held row\'s verbs past the layout\'s discs fill the verb slots, first two in order', () => {
  expect(heldVerbSlots(undefined)).toEqual({});
  expect(heldVerbSlots([{ action: 'attack', press: 'draw' }, { action: 'aim', press: 'toggle' }])).toEqual({});
  expect(heldVerbSlots([
    { action: 'attack', press: 'tap' }, { action: 'ammo.next', press: 'tap', label: 'Bolts', icon: 'shard:bolt' },
    { action: 'mode.toggle', press: 'hold' }, { action: 'use', press: 'tap' },
  ])).toEqual({
    'verb.1': { action: 'ammo.next', label: 'Bolts', icon: 'shard:bolt' },
    'verb.2': { action: 'mode.toggle', label: 'mode.toggle', icon: '', hold: true },
  });
});

test('HA28: a movement mode\'s declared verbs ride the verb slots while the player is in that mode', async () => {
  const { app } = await import('../src/client/engine/app/runtime');
  const { modeVerbsContext } = await import('../src/client/engine/input/gameplay');
  const { Scope } = await import('../src/shared/engine/app/scope');
  const log: string[] = [], systems: { run: (dt: number) => void }[] = [];
  const input = { register: (def: { id: string; touch: { verbs: unknown } }) => { log.push(`register ${def.id} ${JSON.stringify(def.touch.verbs)}`); },
    push: (id: string) => { log.push(`push ${id}`); }, pop: (id: string) => { log.push(`pop ${id}`); } };
  vi.spyOn(app, 'input', 'get').mockReturnValue(input as never);
  vi.spyOn(app, 'addSystem').mockImplementation(((spec: { run: (dt: number) => void }) => { systems.push(spec); }) as never);
  const scope = new Scope('mode-verbs');
  let mode = 'foot';
  modeVerbsContext([{ mode: 'ride', verbs: [{ action: 'gallop', press: 'hold', label: 'Gallop' }] }, { mode: 'swim', verbs: [{ action: 'jump', press: 'tap' }] }], () => mode, scope);
  const step = (): void => { for (const system of systems) system.run(1 / 60); };
  step(); mode = 'ride'; step(); step(); mode = 'swim'; step(); mode = 'foot'; step();
  expect(log).toEqual([
    'register mode.verbs.ride {"verb.1":{"action":"gallop","label":"Gallop","icon":"","hold":true}}',
    'push mode.verbs.ride', 'pop mode.verbs.ride', // a swim row of only disc verbs fills no slot, so it takes no context
  ]);
  scope.dispose(); vi.restoreAllMocks();
});
