export const REPO: string;
export const BOX: string;
export const WORKER: string;
export const SIGNING_KEY_FILE: string;
export const ITEM_MS: number;
export interface Ran { status: number | null; stdout: string; stderr: string; timedOut: boolean }
export interface PreflightDeps {
  home: string;
  readFile: (path: string) => string | undefined;
  run: (file: string, args: string[], timeoutMs: number) => Promise<Ran>;
  fetchStatus: (url: string) => Promise<number>;
  workflow: string;
  wrangler: string;
  pinnedKey?: string;
  /** FER19: the browser slots as a release sees them (browser-usage.mjs browserStatus). */
  browsers?: () => { total: number; releaseSlots: number; holders: number[]; outside: number[] };
}
export interface Result { item: string; status: 'PASS' | 'MISSING' | 'BROKEN'; detail?: string }
export function workflowSecrets(text: string): string[];
export function productionChecks(deps: PreflightDeps): { item: string; check: () => Promise<Result> }[];
export function preflight(checks: { item: string; check: () => Promise<Result> }[], ms?: number): Promise<{ pass: boolean; results: Result[]; lines: string[] }>;
