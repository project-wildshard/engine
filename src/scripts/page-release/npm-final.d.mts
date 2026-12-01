export interface NpmFinalDeps {
  latest: () => Promise<string | undefined>;
  existingRun: (tag: string) => Promise<number | undefined>;
  dispatch: (tag: string) => Promise<number>;
  watch: (run: number) => Promise<string>;
  log: (line: string) => void;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  waitMs?: number;
  pollMs?: number;
}
export function npmFinal(tag: string, deps: NpmFinalDeps): Promise<{version: string, run?: number, already: boolean}>;
export function npmStart(tag: string, deps: Omit<NpmFinalDeps, 'watch'>): Promise<{version: string, run?: number, already: boolean}>;
export function cliDeps(root: string, log: (line: string) => void): NpmFinalDeps;
export function finishedConclusion(view: () => {status?: string, conclusion?: string}, sleep: (ms: number) => Promise<unknown>, now: () => number,
  limitMs?: number, everyMs?: number): Promise<string>;
export const DIST_TAGS: string;
export function latestVersion(tags: () => Promise<unknown>, view: () => string): Promise<string | undefined>;
export const LATEST_MS: number;
export function proveLatest(tag: string, check: () => Promise<{version: string, run?: number}>, receipt: (text: string) => void): Promise<number>;
export function detach(input: {tag: string, root: string, log: string, script?: string, env?: NodeJS.ProcessEnv}): number | undefined;
