export interface BootReference { readonly probeMs: { readonly webkit: number; readonly chromium: number }; readonly host: string; readonly measured: string; readonly why: string }
export function readBootReference(): BootReference;
export function softwareGpu(gpu: string): boolean;
export const WEBKIT_SLOWEST: number;
export const CHROMIUM_SPREAD: number;
export function calibratedThrottle(throttle: number, probeMs: number, referenceMs: number): number;
export function hostVerdict(run: { browser: string; throttle: number; gpu: string; probeMs: number; platform?: string }, reference: BootReference): { ok: boolean; why: string };
