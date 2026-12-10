export const LANE: string;
export const LABEL: string;
export function cookLockPath(env?: Record<string, string | undefined>): string;
export function decideAhead(input: {
  gpuHeld: boolean, green: boolean | undefined, newest?: { sha: string, cookHash: string }, holder?: { tag: string, lane: string },
  release?: { tag: string, lane: string } | undefined, missing?: number,
}): { cook: boolean, why: string };
export function errorLine(stderr: string | null | undefined): string | undefined;
export function prefillWait(holder: { pid: number, tag: string, lane: string } | undefined, cookHash: string, parent?: number): 'wait' | 'go';
export function lockfHeld(file: string): boolean;
export function launchdPath(home: string): string;
export function aheadPlist(root: string, home: string, live: boolean): string;
