// SHARD-AUTHORING SA48 (meta SHARD-AUTHORING-PLAN): the content of a shard the API placed after this page was built, and how the page
// installs it. RETIRE-PACKS-BUCKET RP4 (J555): it is read from wildshard-cooked only, by `cookedZones.ts` (`cookedZone`, keyed by the
// page's zone table's cook and the placement's shard version); the packs bucket's `index/<build>/<hash>.json` and `loose/<hash>/`
// reader that stood here is gone with the bucket. HERO-GATE HG4: a card of three images its index maps is the zone's hero.
import { installCookedMembers, installCookedObjects } from '@wildshard/engine/boot/contentBase';
import type { CookedZone } from './cookedZones';
import { installPlacedSpawn, type PlacedSpawn } from '../boot/placedSpawn';

/** HG4: a hero's three images, by address. */
export interface PlacedHero { readonly thumb: string; readonly portrait: string; readonly landscape: string }
/** What a placed slug needs to enter: its spawn rows and its header's admission row; and its hero (HG4), when the upload carried one. */
export interface PlacedContent { readonly spawn: PlacedSpawn; readonly verdict: Readonly<Record<string, unknown>> | null; readonly card?: PlacedHero;
  readonly cooked?: Pick<CookedZone, 'objects' | 'members'> }

/** Make a placed slug's content this page's: its spawn rows for the download, and its admission row beside the build's own. */
export function installPlacedContent(content: PlacedContent, replaceCooked = false): void {
  if (content.cooked !== undefined) {
    installCookedObjects(content.cooked.objects, replaceCooked);
    installCookedMembers(content.cooked.members, replaceCooked);
  }
  installPlacedSpawn(content.spawn);
  const verdicts: unknown = Reflect.get(globalThis, '__WS_SHARDFILE_VERDICTS__');
  if (content.verdict === null || !Array.isArray(verdicts)) return;
  // one row a path: a later learn of another upload replaces this page's earlier one (the build's own paths are never placed slugs)
  const at = verdicts.findIndex((row: unknown) => typeof row === 'object' && row !== null && Reflect.get(row, 'path') === content.verdict?.['path']);
  if (at === -1) verdicts.push(content.verdict); else verdicts.splice(at, 1, content.verdict);
}
