// SHARD-AUTHORING SA46 (meta SHARD-AUTHORING-PLAN): the card of a shard the API placed after this page was built. The placement file
// (`placedCells.ts`) names its cell, but the build bakes no title row for it: a new author's slug uploaded since. Its row comes from
// the API's catalogue entry (`GET /api/catalogue/shards/<slug>`, which answers the three game origins with CORS), carded plainly by
// name (`catalogueTitleRow`): the API hosts no uploaded shard's images. Any failure (offline, a 404, no CORS, junk, a name that is
// not a name) gives no row, and the cell stays out as before.
import * as v from 'valibot';
import { Scope } from '@wildshard/engine/app/scope';
import { apiOrigin } from '@wildshard/engine/core/apiOrigin';
import { catalogueTitleRow, type TitleManifest } from '../shard/titleList';

/** At most this many entries are asked for at once (a browser's six connections to one HTTP/1.1 origin). Every placed slug the build
 *  lacks is asked for (SHARD-SOURCE SS-JP2: staging placed six uploads after v0.1.34's build, and a four-lookup cap left one zone with
 *  no card), in turns of this many, all inside `CARD_DEADLINE_MS`. One entry is ~0.7 KB and ~0.1 to 0.3 s from staging's API. */
export const CARD_PARALLEL = 6;
/** The lookups' own deadline, inside the placement file's 3 s: a slow API never costs the cells the build already cards. */
export const CARD_DEADLINE_MS = 1500;
const NAME_CHARS = 80;
/** An entry is about 1.5 KB; anything past this is not one. */
const ENTRY_BYTES = 64 * 1024;
const EntrySchema = v.looseObject({ slug: v.string(), name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(NAME_CHARS)) });

export interface CardPorts {
  readonly fetch: typeof fetch;
  /** The API's origin (`VITE_API_ORIGIN`, '' for the page's own). */
  readonly api?: string;
  readonly signal: AbortSignal;
  /** The first new row's `order`: after the build's rows. */
  readonly order: number;
  readonly deadlineMs?: number;
}

// the name is the slug itself, byte for byte: a one-word name that is its slug capitalised is a real name (SHARD-SOURCE SS14e)
const unnamed = (slug: string, name: string): boolean => new Set([slug]).has(name.trim());
/** `mu9-auto-20261116` → `Mu9 Auto 20261116` */
const slugName = (slug: string): string => slug.split(/[-_]+/u).filter(word => word !== '').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');

/** `slug`'s answer at `url` read by `schema`, or undefined for any failure or an answer about another slug. Never throws. */
async function catalogueRead<T extends { readonly slug: string }>(url: string, slug: string, schema: v.GenericSchema<unknown, T>, bytes: number,
  ports: Pick<CardPorts, 'fetch' | 'signal'>): Promise<T | undefined> {
  try {
    // called bare: a browser's `fetch` called as a method of another object throws Illegal invocation
    const read = ports.fetch, response = await read(url, { cache: 'no-store', credentials: 'omit', redirect: 'error', signal: ports.signal });
    if (!response.ok) { await response.body?.cancel(); return undefined; }
    const text = await response.text();
    if (text.length > bytes) return undefined;
    const answer = v.safeParse(schema, JSON.parse(text));
    return answer.success && new Set([slug]).has(answer.output.slug) ? answer.output : undefined;
  } catch { return undefined; }
}

/** One slug's catalogue row, or undefined for anything but an entry that names this slug. Never throws. */
async function catalogueCard(slug: string, order: number, ports: CardPorts): Promise<TitleManifest | undefined> {
  const entry = await catalogueRead(`${ports.api ?? apiOrigin()}/api/catalogue/shards/${encodeURIComponent(slug)}`, slug, EntrySchema, ENTRY_BYTES, ports);
  if (entry === undefined) return undefined;
  // STAGING-BUGBASH SB12: an upload named only by its slug (staging's `mu9-auto-20261116`, an auto-placement test) is a test
  // placement: a Developer sees it under a readable name, a player not at all
  return unnamed(slug, entry.name) ? { ...catalogueTitleRow(slug, slugName(slug), order), status: 'hidden' } : catalogueTitleRow(slug, entry.name, order);
}

const ShardVersion = v.pipe(v.string(), v.regex(/^\d+\.\d+\.\d+$/u));
const Pointer = v.nullish(v.looseObject({ hash: v.string(), shardVersion: ShardVersion }));
const PointersSchema = v.looseObject({ slug: v.string(), live: Pointer, preview: Pointer });
const VersionsSchema = v.looseObject({ slug: v.string(), versions: v.array(v.looseObject({ hash: v.string(), shardVersion: ShardVersion })) });
/** One upload's row in the versions list is ~190 bytes; a list past this is not one. */
const VERSIONS_BYTES = 512 * 1024;

/** Incident 2026-12-10 (lane updating-incident): the shard version of the upload `hash` of `slug`, or undefined. The signed placement
 *  file names only the cells the baked grid lacks, so a baked slug uploaded after the cut has no row to name its version, and the page
 *  could never follow its rooms onto it: every baked zone uploaded after v0.1.138's cut sat on the updating card for good.
 *  Lane pointer-guard (2026-12-11): read by the hash itself, from every upload the slug holds (`GET /api/catalogue/shards/<slug>/versions`,
 *  CORS to the game origins), never by which upload a channel pointer names. The rooms name the upload they run, and the pointer may
 *  name another: staging's pointer named an upload whose rooms notice had failed while the rooms ran the pin, and a page that asked the
 *  pointer for the rooms' upload found no version. The entry's pointers are read only when the list is unreadable (an API without it).
 *  The version only picks the cooked index's path; the index itself is checked against the raw hash and this page's validator, so a
 *  wrong answer enters nothing. Never throws. */
export async function catalogueShardVersion(slug: string, hash: string, ports: Pick<CardPorts, 'fetch' | 'api' | 'signal'>): Promise<string | undefined> {
  const entry = `${ports.api ?? apiOrigin()}/api/catalogue/shards/${encodeURIComponent(slug)}`;
  const listed = await catalogueRead(`${entry}/versions`, slug, VersionsSchema, VERSIONS_BYTES, ports);
  // a list that does not hold the hash is the answer: no pointer can name an upload the slug does not hold
  if (listed !== undefined) return listed.versions.find(row => row.hash === hash)?.shardVersion;
  const pointers = await catalogueRead(entry, slug, PointersSchema, ENTRY_BYTES, ports);
  return [pointers?.live, pointers?.preview].find(pointer => pointer?.hash === hash)?.shardVersion;
}

/** The plain title rows of `slugs` the API's catalogue names, in their order; slugs it does not know are left out. */
export async function catalogueCards(slugs: readonly string[], ports: CardPorts): Promise<readonly TitleManifest[]> {
  const asked = [...new Set(slugs)];
  const scope = new Scope('grid.placed-cards'), abort = new AbortController(), stop = (): void => { abort.abort(); };
  try {
    scope.timeout(ports.deadlineMs ?? CARD_DEADLINE_MS, stop);
    if (ports.signal.aborted) stop(); else scope.listen(ports.signal, 'abort', stop);
    const own = { ...ports, signal: abort.signal };
    const rows: (TitleManifest | undefined)[] = asked.map(() => undefined);
    let next = 0;
    // CARD_PARALLEL workers take the next slug in turn; none starts a lookup once the deadline or the page has given up
    const worker = async (): Promise<void> => {
      for (let n = next++; n < asked.length && !abort.signal.aborted; n = next++) rows[n] = await catalogueCard(asked[n] ?? '', ports.order + n, own);
    };
    await Promise.all(Array.from({ length: Math.min(CARD_PARALLEL, asked.length) }, worker));
    return rows.filter(row => row !== undefined);
  } finally { scope.dispose(); }
}
