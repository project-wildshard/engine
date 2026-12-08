import type {CpuLease, holdCpu} from './cpu-admission.mjs';
export const BROWSER_CORES: number;
export const COOK_CPU_WAITS: number;
export function cookCpuSlots(want: number, capacity: number): number;
export function withCookCpu<T>(want: number, log: (line: string) => void, work: (slots: number) => Promise<T>,
  options?: {hold?: typeof holdCpu; env?: NodeJS.ProcessEnv; cores?: number}): Promise<T>;
export type {CpuLease};
