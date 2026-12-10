import { expect, test } from 'vitest';
import { BufferAttribute } from 'three';
import { batchAttributes, writeBatchValues } from './viewProgram';

// HOST-AUDIT HA16: a batch row names one attribute or (format 0.105) up to two, whose components ride one after the other
test('a batch row reads its attribute or its two attributes, in order', () => {
  expect(batchAttributes({ draw: 'd', capacity: 1 })).toEqual([]);
  expect(batchAttributes({ draw: 'd', capacity: 1, attribute: { name: 'aAnim', itemSize: 4 } })).toEqual([{ name: 'aAnim', itemSize: 4 }]);
  expect(batchAttributes({ draw: 'd', capacity: 1, attributes: [{ name: 'aAnim', itemSize: 4 }, { name: 'aAnim2', itemSize: 3 }] }))
    .toEqual([{ name: 'aAnim', itemSize: 4 }, { name: 'aAnim2', itemSize: 3 }]);
  expect(() => batchAttributes({ attribute: { name: 'a', itemSize: 1 }, attributes: [{ name: 'b', itemSize: 1 }] })).toThrow('one attribute or up to two');
  expect(() => batchAttributes({ attributes: [{ name: 'a', itemSize: 1 }, { name: 'b', itemSize: 1 }, { name: 'c', itemSize: 1 }] })).toThrow('one attribute or up to two');
  expect(() => batchAttributes({ attributes: [{ name: 'a', itemSize: 5 }] })).toThrow('Invalid view batch attribute');
});

test('a landed batch splits each copy\'s values over its two attributes', () => {
  const a = new BufferAttribute(new Float32Array(4 * 4), 4), b = new BufferAttribute(new Float32Array(4 * 3), 3);
  // two changed copies from copy 1, seven values each: four of a, then three of b
  const values = Float32Array.from([1, 2, 3, 4, 5, 6, 7, 11, 12, 13, 14, 15, 16, 17]);
  writeBatchValues([{ attribute: a, itemSize: 4 }, { attribute: b, itemSize: 3 }], 7, 1, 2, values);
  expect([...a.array]).toEqual([0, 0, 0, 0, 1, 2, 3, 4, 11, 12, 13, 14, 0, 0, 0, 0]);
  expect([...b.array]).toEqual([0, 0, 0, 5, 6, 7, 15, 16, 17, 0, 0, 0]);
  expect(a.version).toBe(1); expect(b.version).toBe(1);
});
