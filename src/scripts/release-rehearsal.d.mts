export const LANE: string;
export const COOKED: string;
export const STAGING_PAGE: string;
export function receiptsPath(env?: Record<string, string | undefined>): string;
export function parseFixes(log: string): { sha: string, stage: string, why: string }[];
export function missingFixes<T extends { sha: string, stage: string }>(fixes: readonly T[], carries: (sha: string) => boolean, stage?: string): T[];
export function rehearsalVerdict(log: string, sha: string): { pass: boolean, why: string } | undefined;
export function heldStage(log: string, tag: string): string | undefined;
export function rerunRefusal(log: string, tag: string, carries: (sha: string) => boolean): string | undefined;
export function standingVerdict(log: string, sha: string, carries?: (fix: string, sha: string) => boolean): { pass: boolean, why: string } | undefined;
export function rehearsedCuts(shas: readonly string[], log: string, carries?: (fix: string, sha: string) => boolean): { shas: string[], refusal?: string };
export function prefillAnswer(status: number | null, output: string): { slugs: string[] } | { why: string };
export function prefillLeaves(table: { zones: { slug: string, index: string }[] }, slugs: readonly string[],
  readIndex: (key: string) => Promise<unknown>, rejudge: (indexes: unknown[]) => Promise<unknown[]>): Promise<{ overlay: Map<string, unknown>, fresh: string[] }>;
export const STAGING_RELEASE: string;
export function indexesAtCheck(table: { zones: { slug: string, index: string }[] }, slugs: readonly string[], readIndex: (key: string) => Promise<unknown>,
  prefillRejudge: (indexes: unknown[]) => Promise<unknown[]>, after: readonly ((indexes: unknown[]) => Promise<unknown[]>)[]):
  Promise<{ overlay: Map<string, unknown>, fresh: string[], changed: number[] }>;
export function rehearse(steps: { name: string, run: () => Promise<string> }[]): Promise<{ pass: boolean, step?: string, why: string, lines: string[] }>;
export const SCRIPT_CHECKS: readonly { name: string, args: readonly string[] }[];
export function checkScripts(tree: string, checks?: readonly { name: string, args: readonly string[] }[]): Promise<string>;
export function verdictLine(sha: string, verdict: { pass: boolean, step?: string, why: string }): string;
export function rehearseCandidate(root: string, sha: string, options?: { checkout?: string, notes?: string }): Promise<{ pass: boolean, step?: string, why: string, lines: string[] }>;
export function rehearsalLock(root: string, waitMs?: number): (() => void) | undefined;
export function failLine(out: string, status: number | null): string;
