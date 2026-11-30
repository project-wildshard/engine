export const PRODUCTION_VERSION: string;
export function publishedGap(tag: string, served: { build?: unknown, clientVersion?: unknown } | undefined, build?: string, step?: string): string | undefined;
export function readProduction(): Promise<{ build?: unknown, clientVersion?: unknown } | undefined>;
export function tagBuild(tag: string, cwd: string): string | undefined;
