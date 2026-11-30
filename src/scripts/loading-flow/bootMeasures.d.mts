export interface BootRun { readonly visit: string; readonly ready: boolean; readonly card: { readonly total: number; readonly start: number; readonly download: number; readonly load: number };
  readonly gpu?: string; readonly rate?: number; readonly probe?: { readonly ms: number } }
export interface BootMeasure { readonly value: number; readonly contentKey: string; readonly detail: Record<string, number>;
  readonly host?: { readonly gpu: string; readonly probeMs: number; readonly rate: number } }
export function bootMeasures(runs: readonly BootRun[], o: { zone: string; profile: string; pin: string | undefined; timeout: number }): { measures: Record<string, BootMeasure> };
export function bootProfile(browser: string, throttle: number, hosted?: boolean): string;
