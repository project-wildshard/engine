import { installCatalogueFixture } from './fixtures/bootSetup';
import { afterEach, expect, test, vi } from 'vitest';
import { Scope } from '@wildshard/engine/app/scope';
import * as runtime from '../src/client/game/shardfile/runtimeFolder';
import type { FolderOptions } from '../src/client/game/shardfile/folder';
import { findShard } from '../src/client/game/shard/registry';
import { clearPlacedSpawns, markBehindRooms } from '../src/client/game/boot/placedSpawn';
import { gridShardfileEdges, gridShardfileFarBytes, gridShardfileKept, readGridShardfileFar, readGridShardfileNear } from '../src/client/game/grid/folders';
import { ResidencyAllocator } from '../src/shared/game/grid/allocator';

// Fix preview PV33 (meta docs/plans/MULTI-REPO-SAGA/2026-11-26-opus-fix-preview-PLAN.md; J494): on 11-28 staging's page baked
// Glowfen 0.0.8 while its rooms ran 0.0.9 (NB2 marks it behind). Entering Pine read Glowfen's edges, its spawn rows were withheld,
// and the read fell through to the page origin: `/shardfiles/glowfen/sections/world/edge.json` 404 and the entry sat at
// "Cell edges 24/25 · a file isn't there". A behind neighbour is read from nowhere: its helpers refuse, so its cell closes.
await installCatalogueFixture();
const SLUG = 'driftwood-isle', ROOMS = 'b'.repeat(64);

const scopes: Scope[] = [], restores: (() => void)[] = [];
afterEach(() => { clearPlacedSpawns(); vi.restoreAllMocks(); for (const restore of restores.splice(0).reverse()) restore(); for (const scope of scopes.splice(0)) scope.dispose(); });
function pageGlobal(name: string, value: unknown): void {
  const held = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  restores.push(() => { if (held === undefined) Reflect.deleteProperty(globalThis, name); else Object.defineProperty(globalThis, name, held); });
}
/** Every read the helpers make, at the page origin: none is served, as staging's page serves no zone files. */
function page(): { reads: string[]; owner: () => { allocator: ResidencyAllocator; scope: Scope } } {
  pageGlobal('location', { href: 'https://staging.test/' });
  if (findShard(SLUG)?.shardfile === undefined) throw new Error('Missing catalogue zone');
  const reads: string[] = [];
  const missing = (address: string): Promise<never> => { reads.push(new URL(address, 'https://staging.test/').pathname); return Promise.reject(new Error('404')); };
  const options: FolderOptions = { base: 'https://staging.test/', offline: false, hash: () => Promise.resolve('0'.repeat(64)),
    fetch: (address: string) => missing(address), buildRead: (address: string) => missing(address) };
  vi.spyOn(runtime, 'browserShardfileOptions').mockReturnValue(options);
  const owner = (): { allocator: ResidencyAllocator; scope: Scope } => { const scope = new Scope('behind reads'); scopes.push(scope); return { allocator: new ResidencyAllocator({}), scope }; };
  return { reads, owner };
}
const helpers = (owner: Parameters<typeof gridShardfileEdges>[1]): Promise<unknown>[] =>
  [gridShardfileEdges(SLUG, owner), gridShardfileFarBytes(SLUG), gridShardfileKept(SLUG), readGridShardfileFar(SLUG, true), readGridShardfileNear(SLUG)]
    .map(pending => pending ?? Promise.resolve(null));

test('a neighbour whose rooms run an upload the page has not loaded is never read at the page origin', async () => {
  const f = page();
  markBehindRooms(SLUG, ROOMS);
  const answers = await Promise.allSettled(helpers(f.owner()));
  expect(answers.map(answer => answer.status)).toEqual(['rejected', 'rejected', 'rejected', 'rejected', 'rejected']);
  for (const answer of answers) if (answer.status === 'rejected') expect(String(answer.reason)).toContain(`its rooms run upload ${ROOMS.slice(0, 8)}`);
  expect(f.reads).toEqual([]);
});

test('the same neighbour, once the page runs what its rooms run, is read as before', async () => {
  // the control: without the mark the helpers do read (here every read 404s, so they fail on their own)
  const f = page();
  await Promise.allSettled(helpers(f.owner()));
  expect(f.reads.length).toBeGreaterThan(0);
});
