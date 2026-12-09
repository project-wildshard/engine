import { expect, test } from 'vitest';
import { ammoKindOf, touchModeOf, type WeaponUi } from '../src/shared/engine/combat/Equipment';

const ammo = { label: 'Ammo', segments: 6 };
type Ui = Pick<WeaponUi, 'touch' | 'ammo' | 'verbs'>;

test('HA14: an item row\'s ammo kind is what the HUD reads, over its legacy touch mode', () => {
  const rows: [Ui, ReturnType<typeof ammoKindOf>][] = [
    [{ touch: 'melee' }, null],
    // the legacy reading, unchanged for a row with no kind
    [{ touch: 'bow', ammo }, 'arrow'],
    [{ touch: 'ranged', ammo }, 'bolt'],
    [{ touch: 'ranged', ammo: { ...ammo, magazine: true } }, 'round'],
    [{ touch: 'throwing', ammo }, 'round'],
    // the row's own kind wins
    [{ touch: 'ranged', ammo: { ...ammo, kind: 'draw' } }, 'arrow'],
    [{ touch: 'bow', ammo: { ...ammo, kind: 'single' } }, 'bolt'],
    [{ touch: 'bow', ammo: { ...ammo, kind: 'magazine' } }, 'round'],
  ];
  for (const [ui, kind] of rows) expect(ammoKindOf(ui)).toBe(kind);
});

test('HA14: a row with no touch mode takes the layout its verbs press, the format\'s legacy verbs read backwards', () => {
  const rows: [Ui, ReturnType<typeof touchModeOf>][] = [
    [{}, 'melee'],
    [{ verbs: [{ action: 'attack', press: 'tap' }, { action: 'heavy', press: 'charge' }, { action: 'lock', press: 'toggle' }] }, 'melee'],
    [{ verbs: [{ action: 'attack', press: 'draw' }, { action: 'aim', press: 'toggle' }] }, 'bow'],
    [{ verbs: [{ action: 'attack', press: 'tap' }, { action: 'aim', press: 'charge' }] }, 'throwing'],
    [{ verbs: [{ action: 'attack', press: 'tap' }, { action: 'aim', press: 'toggle' }] }, 'ranged'],
    // a legacy mode still wins while a row has one
    [{ touch: 'bow', verbs: [{ action: 'attack', press: 'tap' }] }, 'bow'],
  ];
  for (const [ui, mode] of rows) expect(touchModeOf(ui)).toBe(mode);
  // the HUD's ammo words follow the verbs on a row with no mode
  expect(ammoKindOf({ ammo, verbs: [{ action: 'attack', press: 'draw' }] })).toBe('arrow');
  expect(ammoKindOf({ ammo, verbs: [{ action: 'attack', press: 'tap' }, { action: 'aim', press: 'toggle' }] })).toBe('bolt');
});
