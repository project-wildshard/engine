export interface Stage { name: string; start: string; end?: string }
export interface ReleaseTimes { tag: string; stages: Stage[] }
/** FER12: the folder of every release's clock; WS_RELEASE_TIMES_DIR moves it. */
export function timesDir(env?: NodeJS.ProcessEnv): string;
export function timesFile(tag: string, env?: NodeJS.ProcessEnv): string;
/** Every finished stage, by start. */
export function readTimes(file: string, tag: string): ReleaseTimes;
/** A clock over one release's file: `stage` ends the open stage and starts the next, `end` ends the open one. */
export function stageClock(file: string, tag: string, now?: () => Date): { stage(name: string): void; end(): void };
/** `TIMES vX.Y.Z <minutes> min, train start to merge-back`, once the merge-back has ended. */
export function timesLine(times: ReleaseTimes, last?: string): string | undefined;
