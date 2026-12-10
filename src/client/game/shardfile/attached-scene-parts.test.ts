// HOST-AUDIT HA16: an attached world-scene step lends each part it publishes to the page's view programs as an
// `object` by its published id, for as long as the scenes' owner lives.
import { expect, test } from 'vitest';
import { Mesh } from 'three';
import { Scope } from '@wildshard/engine/app/scope';
import { attachScenePart, attachedScenePart } from './worldScenes';
import type { ShardContext } from '../shard/context';

test('an attached part is found by its published id until its owner ends', () => {
  const product = { slug: 'ha16-attach' } as unknown as ShardContext['product'], owner = new Scope('ha16-attach'), part = new Mesh();
  try {
    expect(attachedScenePart(product, 'pool.trickle')).toBeUndefined();
    attachScenePart(product, 'pool.trickle', part, owner);
    expect(attachedScenePart(product, 'pool.trickle')).toBe(part);
    expect(attachedScenePart({ slug: 'other' } as unknown as ShardContext['product'], 'pool.trickle')).toBeUndefined();
    expect(() => attachScenePart(product, 'pool.trickle', new Mesh(), owner)).toThrow('Duplicate attached scene part');
  } finally { owner.dispose(); }
  expect(attachedScenePart(product, 'pool.trickle')).toBeUndefined();
  const next = new Scope('ha16-attach-next');
  try { attachScenePart(product, 'pool.trickle', part, next); expect(attachedScenePart(product, 'pool.trickle')).toBe(part); } finally { next.dispose(); }
});
