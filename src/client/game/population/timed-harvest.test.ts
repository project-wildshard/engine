import { expect, test } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import { Color, Mesh, MeshStandardMaterial } from 'three';
import { TimedHold, type HoldBody } from './timedHarvest';
import { speciesViewSlots, type SpeciesViewActor } from './speciesViewSlots';
import { harvestTimeOf, harvestViewValues, holdReading } from './timedHarvestBook';

// HOST-AUDIT HA16: a species' timed harvest (format 0.106 `harvestTime`), read off the row
test('a harvest time reads seconds, tool and keep, and refuses anything else', () => {
  expect(harvestTimeOf(undefined)).toBeNull();
  expect(harvestTimeOf({ seconds: 1.5 })).toEqual({ seconds: 1.5, tool: false, keep: false });
  expect(harvestTimeOf({ seconds: 1.5, tool: true, keep: true })).toEqual({ seconds: 1.5, tool: true, keep: true });
  expect(harvestTimeOf({ seconds: 1.5, step: 'litter' })).toEqual({ seconds: 1.5, tool: false, keep: false, step: 'litter' });
  for (const bad of [null, 3, { seconds: 0 }, { seconds: -1 }, { seconds: 61 }, { seconds: Number.NaN }, { seconds: 1, tool: 'knife' }, { seconds: 1, keep: 1 },
    { seconds: 1, step: 'lava' }, { seconds: 1, step: 2 }])
    expect(() => harvestTimeOf(bad)).toThrow('Invalid harvest time');
});

interface Body extends HoldBody { faded: number }
const body = (harvestTime: unknown, x = 1): Body => {
  const made: Body = { harvestTime, position: { x, y: 2, z: 3 } as Body['position'], faded: 0, fadeOut: () => { made.faded++; } };
  return made;
};
const setup = (options: { retained?: boolean; previous?: (b: Body, give: () => void) => void; swimming?: boolean } = {}) => {
  const hooks = {}, scope = new Scope('timed-harvest'), log: string[] = [], tool: number[] = [];
  const weapons = { enabled: true, visible: true, setEnabled(on: boolean) { this.enabled = on; } };
  const hold = new TimedHold<Body>(holdReading(hooks, scope), { weapons, retained: options.retained === true, swimming: () => options.swimming === true,
    step: (surface?: string) => { log.push(surface === undefined ? 'step' : `step ${surface}`); }, tool: { update: (t: number, length?: number) => { tool.push(t, length ?? -9); } },
    ...(options.previous === undefined ? {} : { previous: options.previous }) });
  const read = harvestViewValues(hooks);
  if (read === null) throw new Error('Missing harvest values');
  return { hold, weapons, log, tool, read, scope, hooks };
};

test('a timed body holds the player, shows the tool and gives the drops when its seconds are up', () => {
  const { hold, weapons, log, tool, read } = setup(), deer = body({ seconds: 1, tool: true }, 7);
  hold.harvest(deer, () => { log.push('give'); });
  expect([weapons.enabled, weapons.visible, hold.busy]).toEqual([false, false, true]);
  expect(log).toEqual(['step']);
  expect(['active', 'elapsed', 'seconds', 'x', 'y', 'z', 'count'].map(field => read(field))).toEqual([1, 0, 1, 7, 2, 3, 1]);
  hold.update(0.4); hold.update(0.4);
  expect(read('elapsed')).toBeCloseTo(0.8, 12); expect(log).toEqual(['step']);
  hold.update(0.4);
  // the last frame poses the tool at its end; the next hides it
  expect(tool.slice(-2)).toEqual([1.2000000000000002, 1]);
  expect(log).toEqual(['step', 'give']); expect(deer.faded).toBe(1);
  expect([weapons.enabled, weapons.visible, hold.busy, read('active'), read('elapsed'), read('count')]).toEqual([true, true, false, 0, 0, 1]);
  hold.update(0.1); expect(tool.slice(-2)).toEqual([-1, -9]);
});

test('a kept body stays; no tool without one; a swimmer keeps the weapon stowed', () => {
  const { hold, weapons, tool } = setup({ swimming: true }), elk = body({ seconds: 0.5, keep: true });
  hold.harvest(elk, () => undefined); hold.update(0.6);
  expect(elk.faded).toBe(0); expect(tool).toEqual([-1, -9]);
  expect([weapons.enabled, weapons.visible]).toEqual([false, false]);
});

test('an untimed body harvests at once, through the page\'s harvest before it or with a fade', () => {
  const given: string[] = [], plain = setup(), boar = body(undefined);
  plain.hold.harvest(boar, () => { given.push('at once'); });
  expect([given, boar.faded, plain.hold.busy, plain.read('count')]).toEqual([['at once'], 1, false, 0]);
  const chained = setup({ previous: (_b, give) => { given.push('previous'); give(); } }), bear = body(undefined);
  chained.hold.harvest(bear, () => { given.push('drops'); });
  expect(given).toEqual(['at once', 'previous', 'drops']); expect(bear.faded).toBe(0);
});

test('a second harvest mid-hold lands the first one\'s drops; a retained page\'s exit cancels the hold', () => {
  const { hold, weapons, log } = setup({ retained: true }), a = body({ seconds: 2 }), b = body({ seconds: 2 }, 9);
  weapons.visible = false;
  hold.harvest(a, () => { log.push('a'); }); hold.update(0.5);
  hold.harvest(b, () => { log.push('b'); }, () => { log.push('cancel b'); });
  expect(log).toEqual(['step', 'a', 'step']); expect(a.faded).toBe(1);
  hold.interrupt();
  expect(log).toEqual(['step', 'a', 'step', 'cancel b']); expect(hold.busy).toBe(false);
  expect([weapons.enabled, weapons.visible]).toEqual([false, false]);
  hold.enter();
  expect([weapons.enabled, weapons.visible]).toEqual([true, false]);
});

test('the harvest value reads zero on a page with none, and is refused twice a runtime', () => {
  const hooks = {}, scope = new Scope('timed-harvest-twice');
  expect(harvestViewValues(hooks)).toBeNull();
  holdReading(hooks, scope);
  expect(() => holdReading(hooks, scope)).toThrow('Duplicate timed harvest');
  scope.dispose();
  expect(harvestViewValues(hooks)).toBeNull();
});

// HOST-AUDIT HA16: the row's step surface sounds the kneel; a hold left mid-way gives the body its own coat back (the dim
// a view program gave it for the harvest), as the old beat restored a dimmed carcass on leaving a retained home
test('a row\'s step surface sounds the kneel, and an interrupted hold restores the body\'s coat', () => {
  const { hold, log } = setup({ retained: true }), coat = new MeshStandardMaterial({ color: new Color(0.5, 0.4, 0.2) });
  const carcass = { ...body({ seconds: 2, step: 'litter' }), entityId: 'c', kind: 'deer', mesh: new Mesh(undefined, coat), yaw: 0, alive: false,
    mem: {}, attackPhase: -1, scale: 1, seed: 1, yOffset: 0 } as unknown as Body & SpeciesViewActor;
  const slots = speciesViewSlots(() => [carcass], 'deer', 1, () => 0); slots.refresh?.();
  hold.harvest(carcass, () => { log.push('give'); }); slots.actor(0)?.set('tint', 0.5);
  expect(log).toEqual(['step litter']); expect(coat.color.toArray()).toEqual([0.25, 0.2, 0.1]);
  hold.update(0.5); hold.interrupt();
  expect(coat.color.toArray()).toEqual([0.5, 0.4, 0.2]); expect(log).toEqual(['step litter']);
});
