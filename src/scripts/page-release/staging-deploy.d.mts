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
}): Promise<void>;

/** Why a zone-entry tour ended without a verdict (meta FAST-ENGINE-RELEASE FER14). */
export function tourDied(code: number | null, log: string): string;

export function candidateLegs<Q, T>(legs: {
  build: string;
  qa: () => Promise<Q>;
  tour: () => Promise<T>;
  qaProblem: (qa: Q | undefined) => string | undefined;
  tourProblem: (tour: T | undefined) => string | undefined;
}): Promise<{qa?: Q; tour?: T; problem?: string; step?: 'deploy smoke' | 'zone entry'}>;
