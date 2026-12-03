/** ENGINE-BENCHMARKS EB18: the cook seconds trend (cook-seconds.mjs). */
export interface CookRow { slug: string; shardVersion: string; cookVersion: string; cookHash: string; seconds: number; modified: number }
export interface Store { list: (prefix: string) => Promise<readonly { key: string; modified: number }[]>; get: (key: string) => Promise<Uint8Array | undefined> }
export interface SlowerCook { slug: string; shardVersion: string; newest: CookRow; median: number; ratio: number; before: number }
export const SLOWER: number;
export const LAST: number;
export function readCooks(store: Store, slugs: readonly string[]): Promise<CookRow[]>;
export function cookOrder(a: CookRow, b: CookRow): number;
export function series(rows: readonly CookRow[]): Map<string, CookRow[]>;
export function slowerCooks(rows: readonly CookRow[]): SlowerCook[];
export function slowerLine(flag: SlowerCook, tag: string | undefined): string;
export function cookedStore(env: NodeJS.ProcessEnv, folder: string | undefined): Store;
