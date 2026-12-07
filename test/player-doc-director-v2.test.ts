// WASM-HOST H7, its last part: a seat's chapter script part in the player doc, before and after the Driftwood director's
// ABI v2 port (H13, fixtures/numeric-ports/director.v2.as). The Driftwood room runs with the v2 port as its director; the
// seat's chapter part holds the port's four state slots, far smaller than the v0 guest's memory checkpoint (recorded before
// v0 was deleted), and a doc saved with it seats again and resumes from them.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { DedicatedRoom } from '../src/server/host/dedicated/dedicatedRoom';
import { bookOf, clock, enter, post, quit, readBack, rooms, run, shippedInput, SHARD } from './fixtures/dedicatedDoc';
import { numericGuest } from './fixtures/sdk-built/scriptGuests';

const read = (name: string): string => readFileSync(new URL(`./fixtures/numeric-ports/${name}`, import.meta.url), 'utf8');
const V2_FILE = 'directors/driftwood-finale.v2.wasm';
/** WASM-HOST H13: the shipped v0 director's chapter part and its stored form, recorded on 2026-12-06 before the engine stopped
 *  running ABI v0 (and before Driftwood shipped its own v2 director, which this test's port now stands beside). */
const V0_PART_CHARS = 136_976, V0_STORED_CHARS = 2_758;

/** Driftwood's shipped input with its director module swapped for `bytes` (the declaration names the new hash). */
async function withDirector(bytes: Uint8Array): Promise<Awaited<ReturnType<typeof shippedInput>>> {
  const input = await shippedInput(SHARD), product = input.product;
  if (product === undefined) throw new Error('Driftwood input has no product');
  const module = createHash('sha256').update(bytes).digest('hex');
  const main = JSON.parse(new TextDecoder().decode(await product.file('directors/main.json'))) as { declaration: { module: string }; module: { module: string; file?: string }; stages: { script: string } };
  const patched = new TextEncoder().encode(JSON.stringify({ ...main, declaration: { ...main.declaration, module }, module: { ...main.module, module, file: V2_FILE },
    stages: { ...main.stages, script: module } }));
  const file = async (name: string): Promise<Uint8Array> => name === 'directors/main.json' ? patched : name === V2_FILE ? Uint8Array.from(bytes) : product.file(name);
  return { ...input, product: new Proxy(product, { get: (target, key, receiver) => key === 'file' ? file : Reflect.get(target, key, receiver) as unknown }) };
}
async function boot(bootId: string, input: Awaited<ReturnType<typeof shippedInput>>): Promise<DedicatedRoom> {
  const room = await DedicatedRoom.boot({ slug: SHARD, build: '', bootId, input, now: () => clock, post });
  rooms.push(room);
  return room;
}
/** A seat's chapter part as its doc holds it, after `ticks`. */
function chapterPart(room: DedicatedRoom, device: string): { id: string; text: string } {
  const parts = bookOf(room, device).exported(), id = Object.keys(parts).find(name => name.startsWith('chapter:'));
  if (id === undefined) throw new Error(`No chapter part in ${Object.keys(parts).join(', ')}`);
  return { id, text: parts[id] ?? '' };
}

test('a seat\'s chapter part holds the v2 director\'s state slots, not the v0 guest\'s memory, and resumes from them', { timeout: 60_000 }, async () => {
  const v2 = await numericGuest('director', { 'director.ts': read('director.v2.as') });
  const after = await boot('h7-v2', await withDirector(v2)), lead = enter(after, 'device:lead');
  run(after, [lead], 30);
  const v2Part = chapterPart(after, 'device:lead');
  expect(v2Part.id).toMatch(/^chapter:/u);
  const script = (text: string): { host: { modules: { memory: number[] | string }[] } } => JSON.parse((JSON.parse(text) as { script: string }).script) as never;
  const kept = script(v2Part.text).host.modules.map(row => row.memory);
  // The v2 port keeps four f64 state slots (32 bytes, in its one 128-byte state row); v0 kept its guest's whole memory.
  expect(kept.every(memory => Array.isArray(memory) && memory.length <= 128)).toBe(true);
  // Measured 2026-12-06: 136,976 characters with v0, 5,797 with the v2 port (L88's "137 KB of mostly nothing" was v0's).
  console.info(`H7: Driftwood chapter part ${V0_PART_CHARS} chars with the v0 director, ${v2Part.text.length} with the v2 port`);
  expect(v2Part.text.length * 10).toBeLessThan(V0_PART_CHARS);

  // the doc round-trips: the seat leaves, comes back to a fresh room on the v2 port, and its slots come back as saved
  const saved = quit(lead), doc = readBack(saved);
  if (doc === null) throw new Error('No doc');
  // the doc stores each part compressed (`z:`); the v0 seat's was what L88 called "137 KB of mostly nothing"
  const stored = doc.book.parts[v2Part.id];
  expect(typeof stored).toBe('string');
  console.info(`H7: stored in the doc as ${V0_STORED_CHARS} chars with v0, ${String(stored?.length)} with the v2 port`);
  // Measured 2026-12-06: stored 2,758 characters with v0, 1,848 with the v2 port (the v0 checkpoint compresses well)
  expect(stored?.length ?? Infinity).toBeLessThan(V0_STORED_CHARS);
  const again = await boot('h7-v2-again', await withDirector(v2)), back = enter(again, 'device:lead', saved);
  expect(script(chapterPart(again, 'device:lead').text).host.modules.map(row => row.memory)).toEqual(kept);
  run(again, [back], 3);
  expect(bookOf(again, 'device:lead').restarted).toEqual([]);
});
