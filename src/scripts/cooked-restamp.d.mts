export const IMMUTABLE: string;
export function restampable(key: string): boolean;
export function indexKey(key: string): boolean;
export function restampPlan(keys: readonly string[], indexes: boolean): {keys: string[]; cache: string};
export function copyArgs(bucket: string, key: string, head: {ContentType?: string; ContentEncoding?: string; Metadata?: Record<string, string>; ETag?: string}, cache?: string): string[];
