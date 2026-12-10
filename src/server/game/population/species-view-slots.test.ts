import { expect, test } from 'vitest';
import { Color, Mesh, MeshStandardMaterial, Object3D } from 'three';
import { restoreCoat, speciesViewSlots, type SpeciesViewActor } from '../../../client/game/population/speciesViewSlots';

// G600 L7 / L8: every live actor of a kind as a view pool, slots stable per identity
const actor = (id: string, kind = 'balbal'): SpeciesViewActor => ({ entityId: id, kind, mesh: new Object3D(), position: { x: 1, y: 2, z: 3 },
  yaw: 0.5, alive: true, mem: { rise: 0.25 }, attackPhase: -1, scale: 1.5, seed: 7, yOffset: 0 });

test('slots keep their actor through death, free on despawn and reuse the lowest free slot', () => {
  const a = actor('a'), b = actor('b'), c = actor('c'), other = actor('x', 'eagle');
  let live: SpeciesViewActor[] = [a, other, b];
  const slots = speciesViewSlots(() => live, 'balbal', 3, (x, z) => x + z);
  slots.refresh?.();
  expect([0, 1, 2].map(slot => slots.actor(slot)?.identity ?? null)).toEqual(['a', 'b', null]);
  live = [a, b]; Object.assign(a, { alive: false }); slots.refresh?.();
  expect(slots.actor(0)?.identity).toBe('a'); expect(slots.actor(0)?.alive).toBe(false);
  live = [b, c]; slots.refresh?.();
  expect([0, 1, 2].map(slot => slots.actor(slot)?.identity ?? null)).toEqual(['c', 'b', null]);
});

test('fields read memory, then the named actor values, then 0; set writes visual fields only', () => {
  const a = actor('a'), slots = speciesViewSlots(() => [a], 'balbal', 1, () => 9);
  slots.refresh?.();
  const view = slots.actor(0);
  if (view === null) throw new Error('Missing slot');
  expect([view.field('rise'), view.field('scale'), view.field('seed'), view.field('attackPhase'), view.field('absent')]).toEqual([0.25, 1.5, 7, -1, 0]);
  expect([view.field('has:rise'), view.field('has:absent'), view.field('has:scale')]).toEqual([1, 0, 0]);
  expect(view.ground).toBe(9); expect([view.x, view.y, view.z, view.yaw]).toEqual([1, 2, 3, 0.5]);
  view.set('yOffset', 0.4); expect(a.yOffset).toBe(0.4);
  expect(() => { view.set('hp', 1); }).toThrow('not visual');
  expect(speciesViewSlots(() => null, 'balbal', 2, () => 0).actor(0)).toBeNull();
});

// HOST-AUDIT HA16: a module dims a carcass's coat (`tint`, a share of its own colour) and fades it (`fade`)
test('set tints an unshared coat as a share of its own colour and fades a body once', () => {
  const coat = new MeshStandardMaterial({ color: new Color(0.5, 0.4, 0.2) }), shared = new MeshStandardMaterial({ color: new Color(1, 1, 1) });
  const fades: string[] = [];
  const a = { ...actor('a'), mesh: new Mesh(undefined, coat), fadeOut: () => { fades.push('a'); } };
  const b = { ...actor('b'), mesh: new Mesh(undefined, shared) }, c = { ...actor('c'), mesh: new Mesh(undefined, shared) };
  const slots = speciesViewSlots(() => [a, b, c], 'balbal', 3, () => 0);
  slots.refresh?.();
  slots.actor(0)?.set('tint', 0.5); slots.actor(0)?.set('tint', 0.5);
  expect(coat.color.toArray()).toEqual([0.25, 0.2, 0.1]);
  slots.actor(0)?.set('tint', 1); expect(coat.color.toArray()).toEqual([0.5, 0.4, 0.2]);
  slots.actor(1)?.set('tint', 0.5); expect(shared.color.toArray()).toEqual([1, 1, 1]);
  slots.actor(0)?.set('fade', 0.4); slots.actor(0)?.set('fade', 1); slots.actor(0)?.set('fade', 1);
  expect(fades).toEqual(['a']);
  // a body never tinted keeps what else colours it (a flash), and a share written again changes nothing
  const own = new MeshStandardMaterial({ color: new Color(0.3, 0.3, 0.3) }), d = { ...actor('d'), mesh: new Mesh(undefined, own) };
  const lone = speciesViewSlots(() => [d], 'balbal', 1, () => 0); lone.refresh?.();
  own.color.setRGB(1, 0, 0); lone.actor(0)?.set('tint', 1); expect(own.color.toArray()).toEqual([1, 0, 0]);
});

// HOST-AUDIT HA16: a retained home's next entry makes new programs; the coat the last one dimmed stays dimmed (its 1 is
// not theirs), its own colour is kept (a dim again is a share of its own, never of the dimmed), and restoreCoat undoes it
test('a coat outlives its program: a new program keeps it, dims it from its own, and restoreCoat gives it back', () => {
  const coat = new MeshStandardMaterial({ color: new Color(0.5, 0.4, 0.2) }), a = { ...actor('a'), mesh: new Mesh(undefined, coat) };
  const first = speciesViewSlots(() => [a], 'balbal', 1, () => 0); first.refresh?.();
  first.actor(0)?.set('tint', 0.5);
  const next = speciesViewSlots(() => [a], 'balbal', 1, () => 0); next.refresh?.();
  next.actor(0)?.set('tint', 1); expect(coat.color.toArray()).toEqual([0.25, 0.2, 0.1]);
  next.actor(0)?.set('tint', 0.5); next.actor(0)?.set('tint', 0.25); expect(coat.color.toArray()).toEqual([0.125, 0.1, 0.05]);
  restoreCoat(a); expect(coat.color.toArray()).toEqual([0.5, 0.4, 0.2]);
  restoreCoat(actor('never')); restoreCoat(a); expect(coat.color.toArray()).toEqual([0.5, 0.4, 0.2]);
});

// HOST-AUDIT HA15: a module takes a body out of the draw at once (`hide`, a page's shot forager vanishing) and back at 0
test('hide takes a body out of the draw at once and shows only a body it hid', () => {
  const a = actor('a'), b = actor('b'), slots = speciesViewSlots(() => [a, b], 'balbal', 2, () => 0);
  slots.refresh?.();
  slots.actor(0)?.set('hide', 1);
  expect(a.mesh.visible).toBe(false);
  slots.actor(0)?.set('hide', 0);
  expect(a.mesh.visible).toBe(true);
  b.mesh.visible = false; slots.actor(1)?.set('hide', 0);
  expect(b.mesh.visible, 'never hidden by a program: its own view keeps it').toBe(false);
});
