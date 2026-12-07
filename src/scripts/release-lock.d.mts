export type Holder = { pid: number, tag: string, lane: string, started: string };
export function lockPath(env?: NodeJS.ProcessEnv): string;
export function alive(pid: number): boolean;
export function readHolder(file: string): Holder | undefined;
export function running(file?: string): Holder | undefined;
export function releaseBot(env?: NodeJS.ProcessEnv, file?: string): boolean;
export function takeLock(input: { file?: string, pid: number, tag: string, lane: string, parent?: number, now?: () => Date }):
  { ok: true, took: boolean, stale?: Holder } | { ok: false, holder: Holder, message: string };
export function dropLock(input: { file?: string, pid: number }): boolean;
export function dropOnExit(file?: string): void;
