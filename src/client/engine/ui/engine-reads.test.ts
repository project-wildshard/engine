// @vitest-environment happy-dom
// HOST-AUDIT HA28: the HUD serves the engine reads it draws (health, ammo) to declared widgets, for its own life.
import { afterEach, expect, test } from 'vitest';
import { installBrowserScopeEnvironment } from '../app/view/scopeEnvironment';
import { HUD } from './HUD';
import { engineRead } from './engineReads';
import type { WeaponUi } from '../../../shared/engine/combat/Equipment';

const sword: WeaponUi = { name: 'Sword', icon: 'sword' as WeaponUi['icon'], touch: 'melee', lockOn: false, melee: true, tracers: false, swapIcon: '' };
const bow: WeaponUi = { ...sword, name: 'Bow', touch: 'bow', ammo: { label: 'Arrows', segments: 6 } };
let hud: HUD | undefined;
afterEach(() => { hud?.scope.dispose(); hud = undefined; document.body.replaceChildren(); });

test('the HUD serves its health and ammo reads while it lives', () => {
  installBrowserScopeEnvironment();
  document.body.innerHTML = '<div id="hud"></div>';
  hud = new HUD({ pointerLock: false, weaponUi: sword, maxBolts: 0 });
  expect(engineRead('player.health')).toBeUndefined(); // nothing drawn yet
  hud.setState({ weaponUi: sword, loaded: false, reloading: false, health: 62, maxHealth: 120, pos: { x: 0, z: 0 }, yaw: 0, kills: 0 });
  expect(engineRead('player.health')).toBe(62); expect(engineRead('player.health.max')).toBe(120);
  expect(engineRead('ammo.count')).toBeUndefined(); expect(engineRead('ammo.max')).toBeUndefined(); // a sword loads nothing
  hud.setState({ weaponUi: bow, bolts: 4, maxBolts: 6, reserve: 12, loaded: true, reloading: false, health: 62, maxHealth: 120, pos: { x: 0, z: 0 }, yaw: 0, kills: 0 });
  expect(engineRead('ammo.count')).toBe(4); expect(engineRead('ammo.max')).toBe(6); expect(engineRead('ammo.reserve')).toBe(12);
  hud.scope.dispose(); hud = undefined;
  expect(engineRead('player.health')).toBeUndefined();
});

test('the combat layer serves the aimed or locked enemy as the target reads', async () => {
  installBrowserScopeEnvironment();
  document.body.innerHTML = '<div id="hud"></div>';
  const THREE = await import('three');
  const { Combat } = await import('./Combat');
  const { lockOn } = await import('../player/AimTargets');
  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 500);
  const boar = { alive: true, hidden: false, label: 'Boar', hp: 30, maxHp: 50 }, wolf = { alive: true, hidden: false, label: 'Wolf', hp: 8, maxHp: 20 };
  const animals = { animals: [boar, wolf], nearRay: () => null } as unknown as ConstructorParameters<typeof Combat>[1];
  const combat = new Combat({ onUpdate: () => undefined } as unknown as ConstructorParameters<typeof Combat>[0], animals, {}, camera);
  try {
    expect(engineRead('target.name')).toBeUndefined();
    combat.aimed = boar as never;
    expect([engineRead('target.name'), engineRead('target.health'), engineRead('target.health.max')]).toEqual(['Boar', 30, 50]);
    lockOn.state = 'locked'; lockOn.target = wolf as never;
    expect(engineRead('target.name')).toBe('Wolf');
  } finally { lockOn.state = 'off'; lockOn.target = null; combat.scope.dispose(); }
  expect(engineRead('target.name')).toBeUndefined();
});
