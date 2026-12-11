interface Job { name: string; conclusion: string; status: string }
export interface Run {
  databaseId: number; headSha: string; status: string; conclusion: string; jobs: Job[];
  workflowName?: string; event?: string; headBranch?: string; displayTitle?: string;
}
export interface Alias { build?: string; channel?: string; serial?: number; deployment?: { id?: string } }
export interface Leg { build?: string; release?: string; kind?: string; status?: string; hold?: boolean; roomsSerial?: number; deploymentId?: string }

export const trainSha: RegExp;
export const trainTag: RegExp;
export function watchTrainRun(id: number, watch: () => Promise<void>, readRun: (id: number) => Run,
  settle?: { tries?: number, pause?: () => Promise<void> }): Promise<Run>;
export function archiveAccepted(ready: { digest: string } | undefined, uploadedHere: boolean, localDigest: string,
  published: { uploader?: string; version?: unknown } | undefined, expected: { build: string; version: string; preparation: boolean }): boolean;
export function archiveRefusal(ready: { digest: string } | undefined, uploadedHere: boolean, localDigest: string,
  published: { uploader?: string; version?: unknown } | undefined, expected: { build: string; version: string; preparation: boolean }): string | undefined;
export function provesNpmNext(run: Run, build: string): boolean;
export function nextAdmission(build: string, tag: string, ci: number, alias?: Alias, candidate?: Leg):
  { staging_build: string; staging_qualification: string } | undefined;
export function provesTrainCi(run: Run, build: string): boolean;
export function provesTrainSource(run: Run, build: string): boolean;
export function provesReleaseReuse(run: Run, build: string, tag: string, cut: string, cwd: string): boolean;
export function attributionGap(env: Record<string, string | undefined>, prepared: boolean): string | undefined;
export function runFromRest(run: {id: number, head_sha: string, status: string, conclusion: string | null, name?: string,
  event?: string, head_branch?: string, display_title?: string}, jobs: {jobs: {name: string, status: string, conclusion: string | null}[]}): Run;
export function retryRead<T>(read: () => T, opts?: {tries?: number, pauseMs?: number, pause?: (ms: number) => void}): T;
export function fullCommitArgs(args: readonly string[]): readonly string[];
export function localAttemptDir(saved: string, held: (dir: string) => boolean): string;
export function passedLocalQa(proofs: string, folder: string, passes: (file: string) => boolean): string | undefined;
export function heldStagingAttempt(proofs: string, folder: string, held: (file: string) => boolean): string | undefined;
export function releaseCiAdmission(build: string, ci: number): { staging_build: string; staging_qualification: string };
export function gateInputsMoved(log: string): boolean;
export function cutTree(root: string, sha: string, dir: string): string;
export const HOLD_LOG_BYTES: number;
export function writeHold(dir: string, reason: string): string;
export function treeDirt(tree: string, step: string): string | undefined;
export function holdLine(input: { tag: string, stage: string, error: string, pair?: string, evidence?: string,
  verdict?: { findings?: readonly { scenario?: string, key?: string, severity?: string, text?: string }[] } }): string;
/** FER12: the staging train's stages, in order. */
export const TRAIN_STAGES: readonly string[];
export const TRAIN_ORDER: readonly string[];
export const TRAIN_BESIDE: readonly string[];
export function taggedRefusal(tag: string): string;
export function trainCut(env: NodeJS.ProcessEnv): string | undefined;
export function mainWorkflowRefusal(rows: readonly { databaseId: number, name?: string, event?: string, headBranch?: string, headSha?: string, status?: string, conclusion?: string }[], sha: string): string | undefined;
export function stepFailure(file: string, log: string, code: number | null, signal: string | null, text: string): string;
export function assetWaitPolls(uploadedHere: boolean): number;
export function commandTimeout(file: string, args: readonly string[]): number;
export function commandFailure(file: string, args: readonly string[], error: unknown, timeoutMs: number): string;
