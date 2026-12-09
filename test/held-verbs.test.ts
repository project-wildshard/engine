import { expect, test } from 'vitest';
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
