import { expect, test, vi } from 'vitest';
import { FixedMemory, fixedMemoryCensus, freshScriptMemory, prewarmFixedMemories } from '../src/shared/engine/script/fixedMemory';

// WASM-HOST H13: the v0 instance lease tests went with the v0 host; an ABI v2 module keeps no instance to lease

test('virgin growable reservations match both page limits and never accept returned fixed storage', async () => {
  const fixed = new FixedMemory(1, true), retired = fixed.value; fixed.retire();
  await prewarmFixedMemories([0, 0, 0, 0], () => Promise.resolve(), [{ initial: 1, maximum: 64, count: 2 }]);
  const before = fixedMemoryCensus(), different = freshScriptMemory(2, 64);
  expect(different.buffer.byteLength).toBe(2 * 65536);
  expect(fixedMemoryCensus()).toMatchObject({ hits: before.hits, misses: before.misses + 1, available: before.available });
  const first = freshScriptMemory(1, 64), second = freshScriptMemory(1, 64);
  expect(first).not.toBe(second); expect(first).not.toBe(retired); expect(second).not.toBe(retired);
  new Uint8Array(first.buffer).fill(91); expect(first.grow(1)).toBe(1);
  expect(second.buffer.byteLength).toBe(65536); expect(new Uint8Array(second.buffer).every(value => value === 0)).toBe(true);
  expect(second.grow(63)).toBe(1); expect(() => second.grow(1)).toThrow();
});

test('all virgin descriptors and combined bounds refuse before the first allocation', async () => {
  const memory = vi.spyOn(WebAssembly, 'Memory');
  try {
    for (const demand of [
      [{ initial: 1, maximum: 2, count: 1 }, { initial: 1, maximum: 0, count: 1 }],
      [{ initial: 1, maximum: 2, count: 1 }, { initial: 1, maximum: 2, count: 1 }],
      [{ initial: 1, maximum: 64, count: 45 }],
      [{ initial: 4, maximum: 64, count: 40 }],
    ]) await expect(prewarmFixedMemories([1, 0, 0, 0], () => Promise.resolve(), demand)).rejects.toThrow('Invalid virgin');
    const sparse: { initial: number; maximum: number; count: number }[] = []; sparse.length = 1;
    await expect(prewarmFixedMemories([1, 0, 0, 0], () => Promise.resolve(), sparse)).rejects.toThrow();
    expect(memory).not.toHaveBeenCalled();
  } finally { memory.mockRestore(); }
});

test('the full-route reserve fits the approved 45-memory and unchanged 10 MiB bounds', async () => {
  await prewarmFixedMemories([35, 0, 1, 0], () => Promise.resolve(), [
    { initial: 1, maximum: 2, count: 5 }, { initial: 1, maximum: 64, count: 4 },
  ]);
  expect(fixedMemoryCensus()).toMatchObject({ available: 45, bytes: 47 * 65536 });
  const before = fixedMemoryCensus(), memory = vi.spyOn(WebAssembly, 'Memory');
  try {
    for (let i = 0; i < 5; i++) freshScriptMemory(1, 2);
    for (let i = 0; i < 4; i++) freshScriptMemory(1, 64);
    expect(memory).not.toHaveBeenCalled();
    expect(fixedMemoryCensus()).toMatchObject({ hits: before.hits + 9, virginHits: before.virginHits + 9, misses: before.misses, available: 36 });
  } finally { memory.mockRestore(); }
});
