export const LISTING_MS: number;
export const EVERY_MS: number;
export function nextVersion(tag: string, build: string): string;
export function tarballUrl(version: string): string;
export function verifyListing(input: {
  version: string;
  view: () => Promise<{ version?: string; dist?: { tarball?: string; integrity?: string } }>;
  sha512: (url: string) => Promise<string | undefined>;
  now: () => number;
  wait: (ms: number) => Promise<unknown>;
  deadlineMs?: number;
  everyMs?: number;
}): Promise<{ ok: true; integrity: string } | { ok: false; why: string }>;
