export function nextTag(tag: string): string;
export function mainGreen(log: string): boolean | undefined;
export function startedBy(log: string, tag: string): string | undefined;
export function decide(input: {
  due: { status: string, tag: string, newCommits: number, cutAt: string, next?: string },
  holder?: { tag: string, lane: string }, started?: string, lane?: string, green: boolean | undefined,
  eligible?: { sha: string, newCommits: number, proof?: string } | null, resume?: string, now: number, timer?: boolean,
}): { start: boolean, tag: string, why: string, resume?: boolean };
export function eligibleGreen(runs: { headSha: string, conclusion: string }[], build: string, readGit: (args: string[]) => string,
  mergeBack?: { commit: string, proof: string } | null): { sha: string, newCommits: number, proof?: string } | null;
export function timerNotes(tag: string, base: string, subjects: readonly string[]): string;
export function trainSteps(input: { tag: string, root: string, notes: string }):
  { name: string, cwd: string, argv: () => string[], env?: () => Record<string, string>, beside?: boolean, after?: string }[];
export function stagingVerdict(tag: string, proofs?: string): string | undefined;
export function signingKey(env?: Record<string, string | undefined>, file?: string): string | undefined;
export const CANCUN_OFFSET_HOURS: number;
export const DAY_HOURS: { from: number, to: number };
export function cancunHour(now: number): number;
export function inReleaseHours(now: number): boolean;
export const PRODUCTION_PAGE: string;
export function doctorKey(pinned: string, env?: Record<string, string | undefined>, file?: string): string | undefined;
export function stepHold(tag: string, step: string, stderr: string, exit: number | string | null): string;
export function stepEnv(base: Record<string, string | undefined>, step: Record<string, string>, lane: string): Record<string, string | undefined>;
export function resumable(refs: readonly string[], log: string, superseded: readonly string[], lane: string): string | undefined;
export function runGroup<S extends { name: string, after?: string }>(group: S[], io: {
  start: (step: S) => { done: Promise<string | undefined>, stop: () => void }, ready: (step: S) => boolean,
  sleep: (ms: number) => Promise<unknown>, pollMs?: number,
}): Promise<{ hold?: string, ran: string[] }>;
export function stageEnded(tag: string, name: string, since: string, file?: string): boolean;
export function parseCut(argv: readonly string[]): string | undefined;
export function cutRuns<Run extends { headSha: string }>(runs: readonly Run[], cut: string | undefined, proof?: string): Run[];
export function publishedRefs(refs: readonly string[], remote: readonly string[]): string[];
export function unpinnedUploads(
  pins: { shards: readonly { slug: string, uploadNumber: number, shardVersion?: string }[] },
  catalogue: { shards: readonly { slug: string, live?: { revision: number, shardVersion?: string } | null, preview?: { revision: number, shardVersion?: string } | null }[] },
): { slug: string, revision: number, version?: string, channels: string[], pin: number, pinVersion?: string }[];
export function unpinnedLines(rows: ReturnType<typeof unpinnedUploads>): string[];
