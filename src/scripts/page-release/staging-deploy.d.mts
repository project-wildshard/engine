import type {Phase, QaVerdict} from './flow.mjs';

export const toolsRoot: string;

export function finishQaLeg(options: {
  work: string;
  proof: string;
  name: string;
  code: number | null;
  log: (line: string) => void;
}): QaVerdict;

export function deployStaging(options: {
  root: string;
  build: string;
  release: string;
  source: string;
  out: string;
  observerProof?: string;
  zoneEntryResume?: string;
  localQa?: QaVerdict;
  readState: () => {
    build?: unknown;
    upload?: unknown;
    check?: {deployment: {url: string}; serial: number};
  };
  get: (url: string) => Promise<unknown>;
  phase: (name: Phase, qa?: QaVerdict) => Promise<unknown>;
  log: (line: string) => void;
  waitPacks?: () => Promise<void>;
  flake?: (line: string) => void;
}): Promise<void>;

/** Meta LEAN-RELEASE LR5 (D6): a failed staging leg runs once more; a pass on the retry writes a FLAKE receipt. */
export function retryLeg<T>(input: {
  leg: string;
  release: string;
  run: (attempt: number) => Promise<T>;
  problem: (value: T | undefined) => string | undefined;
  flake: (line: string) => void;
  log: (line: string) => void;
}): Promise<T>;

/** The FLAKE receipt, as the lane running the release. */
export function flakeReceipt(line: string): void;

/** Why a zone-entry tour ended without a verdict (meta FAST-ENGINE-RELEASE FER14). */
export function tourDied(code: number | null, log: string): string;

export function candidateLegs<Q, T>(legs: {
  build: string;
  qa: () => Promise<Q>;
  tour: () => Promise<T>;
  qaProblem: (qa: Q | undefined) => string | undefined;
  tourProblem: (tour: T | undefined) => string | undefined;
  serial?: boolean;
}): Promise<{qa?: Q; tour?: T; problem?: string; step?: 'deploy smoke' | 'zone entry'}>;
export function qaSerial(env?: NodeJS.ProcessEnv): boolean;
