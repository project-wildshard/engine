export const IMMUTABLE: string;
export function restampable(key: string): boolean;
export function copyArgs(bucket: string, key: string, head: {ContentType?: string; ContentEncoding?: string; Metadata?: Record<string, string>}): string[];
