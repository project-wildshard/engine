import type { SimHost } from '@wildshard/engine/sim';

/** What a reader may ask of a player's bag: how many of an item, and spending some. */
export interface BagItems { readonly count: (id: string) => number; readonly take: (id: string, n?: number) => boolean }
/** HOST-AUDIT HA17: the host's bags, for a reader that spends a player's item (a taming's `item`). */
export interface HostBags { readonly of: (player: string) => BagItems }

const books = new WeakMap<SimHost, HostBags>();
/** Register the host's bags until its scope ends (the owned book does, `installPlayerOwned`). */
export function registerHostBags(host: SimHost, bags: HostBags): void {
  books.set(host, bags); host.scope.onDispose(() => { if (books.get(host) === bags) books.delete(host); });
}
/** The host's bags, or undefined when nothing owns them. */
export function hostBags(host: SimHost): HostBags | undefined { return books.get(host); }
