import { expect, test } from 'vitest';
import { Group, Mesh, type Color, type ShaderMaterial } from 'three';
import { Scope } from '@wildshard/engine/app/scope';
import type { ShardContext } from '../shard/context';
import { installViewPuffs } from './clientViewProgram';

// HOST-AUDIT HA19 (Wave 2): a view program's own puff pools, lent to its rows as objects `<id>.<n>`
test('each puff pool stands its count of hidden dome spheres in its colour, named for the program, gone with the scope', () => {
  const scope = new Scope('view-puffs'), parent = new Group(), ctx = { scope } as unknown as ShardContext;
  const objects = installViewPuffs(ctx, { puffs: [{ id: 'lead', color: [0.75, 1.6, 2], count: 3 }, { id: 'spawn', color: [0.5, 0.5, 0.5], count: 2 }] }, parent);
  expect([...objects.keys()]).toEqual(['lead.0', 'lead.1', 'lead.2', 'spawn.0', 'spawn.1']);
  expect(parent.children).toHaveLength(5);
  const lead = objects.get('lead.1');
  expect(lead).toBeInstanceOf(Mesh);
  const material = (lead as Mesh).material as ShaderMaterial;
  expect(lead?.visible).toBe(false);
  expect((material.uniforms['uColor'] as { value: Color }).value.toArray()).toEqual([0.75, 1.6, 2]);
  expect([material.uniforms['uAlpha']?.value, material.uniforms['uTime']?.value]).toEqual([0, 0]);
  expect(installViewPuffs(ctx, {}, parent).size).toBe(0);
  expect(() => installViewPuffs(ctx, { puffs: [{ id: 'bad', color: [1, 1], count: 2 }] }, parent)).toThrow(/puff pool/u);
  expect(() => installViewPuffs(ctx, { puffs: [{ id: 'many', color: [1, 1, 1], count: 17 }] }, parent)).toThrow();
  scope.dispose();
  expect(parent.children).toHaveLength(0);
});
