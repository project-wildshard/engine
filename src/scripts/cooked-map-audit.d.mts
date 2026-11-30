export type Channel = 'production' | 'staging';
export type HeadState = 'ok' | 'no-map' | 'map-404' | 'no-index';
export interface HeadRow {channel: Channel; build: string; slug: string; shardVersion: string; hash: string; from: string[]; state: HeadState; detail?: string}
export const COOKED: string;
export const MISSING: readonly HeadState[];
export function mapKeys(slug: string): string[];
export function auditCookedMaps(ports?: {fetch?: typeof fetch; channels?: readonly Channel[]; cooked?: string; releases?: string; now?: () => number}): Promise<HeadRow[]>;
export function auditLines(rows: readonly HeadRow[]): string[];
