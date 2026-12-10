import type { Scope } from '@wildshard/engine/app/scope';
import { ownedArray } from '@wildshard/engine/core/ownedBuffer';

/**
 * HOST-AUDIT HA19 (Wave 2): a page owner's moments (a guide standing or fading, a spawn script's puff cue) lent to its view
 * programs as a page array (shardfile/viewPageValues `pageViewArray`), so a shard's view module draws what the moment
 * shows (a puff, a flash) where the engine's one-zone host drew it. Read whole once a frame:
 *
 *   [...head, count, kind, x, y, z, kind, x, y, z, ...]
 *
 * `head` is the owner's live values (a guide's: shown, x, y, z), `count` every moment since the page entered, and then
 * the last moments, moment `n` (from 0) in entry `n % entries`, `entries` the whole entries the array's length holds after
 * the count. A module keeps the count it last read and takes the entries past it, so no frame's rate drops one.
 */
const KEPT = 64;
export class PageMoments {
  private count = 0;
  private readonly ring: Float64Array = ownedArray(Float64Array, KEPT * 4, { owner: 'shardfile/page-moments', asset: 'moments', kind: 'scratch' });
  private readonly head: (out: Float64Array) => void;
  readonly headLength: number;
  constructor(head: (out: Float64Array) => void = () => undefined, headLength = 0) { this.head = head; this.headLength = headLength; }
  /** one moment of `kind` (1 and up) at a point */
  push(kind: number, x: number, y: number, z: number): void {
    const at = (this.count % KEPT) * 4;
    this.ring[at] = kind; this.ring[at + 1] = x; this.ring[at + 2] = y; this.ring[at + 3] = z; this.count++;
  }
  /** the array a program reads, `out.length` values (zeros past what it holds) */
  write(out: Float64Array): void {
    out.fill(0);
    if (out.length < this.headLength + 1) return;
    this.head(out);
    out[this.headLength] = this.count;
    const entries = Math.min(KEPT, Math.floor((out.length - this.headLength - 1) / 4));
    for (let n = Math.max(0, this.count - entries); n < this.count; n++) {
      const from = (n % KEPT) * 4, to = this.headLength + 1 + (n % entries) * 4;
      out.set(this.ring.subarray(from, from + 4), to);
    }
  }
}

const lent = new WeakMap<Scope, Map<string, PageMoments>>();
/** An owner lends its moments to its scope's view programs as the page array `id`, for the scope's life. */
export function lendPageMoments(scope: Scope, id: string, moments: PageMoments): void {
  let book = lent.get(scope); if (book === undefined) { book = new Map(); lent.set(scope, book); }
  if (book.has(id) || scope.disposed || scope.disposing) throw new Error(`Page moments cannot be lent: ${id}`);
  const held = book; held.set(id, moments); scope.onDispose(() => { if (held.get(id) === moments) held.delete(id); });
}
/** The moments lent as `id` on this scope, or undefined (a page that installs them later is read once it has). */
export function pageMoments(scope: Scope, id: string): PageMoments | undefined { return lent.get(scope)?.get(id); }
/** The page arrays whose ids start so are moments (a guide's, by its row id; a quest spawn owner's, by its id). */
export const PAGE_MOMENT_ARRAYS = ['quest.guides.', 'quest.spawns.'] as const;
