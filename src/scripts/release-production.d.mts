export const REPO: string;
export const PRODUCTION_PAGE: string;
export const BEFORE_TAG: readonly string[];
export interface ProductionStep {
  name: string;
  cwd: string;
  argv?: () => string[];
  env?: () => Record<string, string>;
  act?: () => Promise<string | undefined>;
  always?: boolean;
  gate?: () => Promise<string | undefined>;
  proof?: () => Promise<boolean>;
}
export interface Ledger { tag: string; build?: string; steps: Record<string, { at: string; note?: string }> }
export function runLedger(input: {
  steps: ProductionStep[];
  ledger: { read: () => Ledger; write: (ledger: Ledger) => void };
  run: (step: ProductionStep) => Promise<string | undefined>;
  log: (line: string) => void;
  now?: () => Date;
}): Promise<{ ran: string[]; skipped: string[] }>;
export class StepError extends Error { constructor(step: string, why: string); step: string; why: string }
export function fileLedger(file: string, tag: string, build: string): { read: () => Ledger; write: (ledger: Ledger) => void };
export function publishVerdict(run: { publish?: string; pointers?: string; held?: string }, pointersMatch: () => boolean): { stop?: string; note?: string };
export function productionGap(served: { build?: unknown } | undefined, build: string): string | undefined;
export function productionSteps(input: {
  tag: string; root: string; clone: string; need: (what: string) => string;
  build: () => string; cloneAt: () => string | undefined; uploaded: () => boolean; tagged: () => string | undefined;
  served: () => Promise<{ build?: unknown } | undefined>;
  tagRun: () => Promise<{ publish?: string; pointers?: string; held?: string }>;
  pointersMatch: () => boolean;
}): ProductionStep[];
export function tagRunAnswer(run: { status: string }, jobs: readonly { name: string; status?: string; conclusion?: string }[]): { publish?: string; pointers?: string } | undefined;
