import { expect, test } from 'vitest';
import { triggerToasts } from './triggerToasts';

// HOST-AUDIT HA16: a trigger's `toast` (format 0.105) is the line its player sees as the trigger raises its flag
test('a trigger with a toast maps its flag to the line; one without names none', () => {
  const toasts = triggerToasts([
    { id: 'log', kind: 'region', flag: 'secret:log', x: 1, z: 2, radius: 1.5, toast: 'A hollow log. Something was kept here.' },
    { id: 'gate', kind: 'region', flag: 'gate:open', x: 0, z: 0, radius: 3 },
  ]);
  expect([...toasts]).toEqual([['secret:log', 'A hollow log. Something was kept here.']]);
  expect(() => triggerToasts([{ id: 'x', kind: 'region', flag: 'f', toast: '' }])).toThrow('Invalid quest trigger toast');
});
