import { expect, test } from 'vitest';
import { ammoKindOf, type WeaponUi } from '../src/shared/engine/combat/Equipment';

const ammo = { label: 'Ammo', segments: 6 };
type Ui = Pick<WeaponUi, 'touch' | 'ammo'>;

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
