export interface Pin { slug: string; shardVersion: string; hash: string; uploadNumber?: number; bytes?: number }
export interface Head { slug: string; hash: string; shardVersion?: string; uploadNumber?: number }
export interface Recipe { cookVersion: string; cookHash: string; sameOutputFrom?: string }
export const PREFILL_COMMAND: string;
export function indexKeys(pins: readonly Pin[], recipe: Recipe): { pin: Pin; key: string }[];
export function missingCooks(pins: readonly Pin[], recipe: Recipe, read: (key: string) => Promise<{ status: number; revision?: string; revisions?: string[] }>, validator: string): Promise<Pin[]>;
export function prefillHeads<H extends Head>(missing: readonly Pin[], heads: readonly (readonly H[])[]): { copies: (H | Head)[][]; orphans: Head[] };
export function productionOnlyHeads(pins: readonly Pin[], live: readonly Head[]): Pin[];
export function prefillRefusal(missing: readonly Pin[], recipe: Recipe, env: NodeJS.ProcessEnv): string | undefined;
export function cookPrefill(root: string, options?: { check?: boolean; scratch?: string; store?: string; log?: (line: string) => void; env?: NodeJS.ProcessEnv }): Promise<{ cooked: string[] }>;
export const SWEEP_BEFORE_SHARE: number;
export function cookWithRoom<Row extends { hash: string; state: string; detail?: string }>(options: { used: () => Promise<number>; sweep: () => Promise<void>; recook: (only?: ReadonlySet<string>) => Promise<readonly Row[]>; budget: number; log: (line: string) => void }): Promise<Row[]>;
export function cookCaches(home?: string, brotli?: string): { encodes: string; parts: string };
export const COOK_CACHE_DAYS: number;
export function pruneCookCache(folder: string, now: number, days?: number): number;
export function cacheEnv(env: NodeJS.ProcessEnv, caches: { encodes: string; parts: string }): { COOK_ENCODE_CACHE: string; COOK_PART_CACHE: string };
export function poolSlots(parallelism?: number): number;
export const PIN_BYTES_PER_SECOND: number;
/** FER2c (v0.1.108): an index read from the direct store when there is one, else the CDN. */
export function indexReader(direct: { get: (key: string) => Promise<Uint8Array | undefined> } | undefined, cdn: (key: string) => Promise<Uint8Array | undefined>): (key: string) => Promise<{ status: number; revision?: string; revisions?: string[] }>;
export function lastSeconds(store: { list: (prefix: string) => Promise<readonly { key: string; modified: number }[]>; get: (key: string) => Promise<Uint8Array | undefined> }, pins: readonly Pin[]): Promise<Map<string, number>>;
