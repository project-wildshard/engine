export const LANE: string;
export const LABEL: string;
export const TICK_SECONDS: number;
export function nextTag(tag: string): string;
export function mainGreen(log: string): boolean | undefined;
export function startedBy(log: string, tag: string): string | undefined;
export function decide(input: {
  due: { status: string, tag: string, newCommits: number, cutAt: string, next?: string },
  holder?: { tag: string, lane: string }, started?: string, green: boolean | undefined,
  eligible?: { sha: string, newCommits: number } | null, unrehearsed?: string, resume?: string, now: number,
}): { start: boolean, tag: string, why: string, resume?: boolean };
export function eligibleGreen(runs: { headSha: string, conclusion: string }[], build: string, readGit: (args: string[]) => string, rehearsed?: (sha: string) => boolean):
  { sha: string, newCommits: number } | null;
export function briefLine(decision: { start: boolean, tag: string, why: string }): string;
export function timerNotes(tag: string, base: string, subjects: readonly string[]): string;
export function trainSteps(input: { tag: string, root: string, notes: string }):
  { name: string, cwd: string, argv: () => string[], env?: () => Record<string, string>, beside?: boolean, after?: string }[];
export function stagingVerdict(tag: string, proofs?: string): string | undefined;
export function signingKey(env?: Record<string, string | undefined>, file?: string): string | undefined;
export function timerPlist(root: string, home: string, live: boolean): string;
export const CANCUN_OFFSET_HOURS: number;
export const DAY_HOURS: { from: number, to: number };
export function cancunHour(now: number): number;
export const PRODUCTION_PAGE: string;
export function doctorKey(pinned: string, env?: Record<string, string | undefined>, file?: string): string | undefined;
export function launchdPath(home: string): string;
export function stepHold(tag: string, step: string, stderr: string, exit: number | string | null): string;
export function stepEnv(base: Record<string, string | undefined>, step: Record<string, string>): Record<string, string | undefined>;
export function resumable(refs: readonly string[], log: string, superseded: readonly string[]): string | undefined;
export function runGroup<S extends { name: string, after?: string }>(group: S[], io: {
  start: (step: S) => { done: Promise<string | undefined>, stop: () => void }, ready: (step: S) => boolean,
  sleep: (ms: number) => Promise<unknown>, pollMs?: number,
}): Promise<{ hold?: string, ran: string[] }>;
export function stageEnded(tag: string, name: string, since: string, file?: string): boolean;
