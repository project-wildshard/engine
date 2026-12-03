export const TARGET: Readonly<{p50Hours: number; p90Hours: number; holdsPerRelease: number; burned: number}>;
export function byVersion(a: string, b: string): number;
export function quantile(sorted: number[], p: number): number | undefined;
export interface Receipt { at: number; lane: string; text: string }
export function datedReceipts(text: string): Receipt[];
export interface Report {
  from: string;
  to: string;
  commits: number;
  shipped: number;
  unshipped: number;
  hours: {min?: number; p25?: number; p50?: number; p75?: number; p90?: number; max?: number};
  cutHours: {min?: number; p25?: number; p50?: number; p75?: number; p90?: number; max?: number};
  released: string[];
  cut: string[];
  holds: number;
  holdsBy: Record<string, number>;
  holdsPerRelease: number;
  burned: string[];
  flakes: Record<string, number>;
  rollbacks: string[];
  misses: string[];
}
export function summarise(input: {from: number; to: number; leads: number[]; cutLeads?: number[]; unshipped: number; cuts: Map<string, number>;
  tags: Map<string, number>; receipts: Receipt[]}): Report;
export function reportLines(report: Report): string[];
export function reportReceipt(report: Report): string;
