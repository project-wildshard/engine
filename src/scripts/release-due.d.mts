export interface ReleaseCut { tag: string; build: string; cutAt: string; newCommits: number }
export interface ReleaseDue extends ReleaseCut {
  status: 'no-change' | 'waiting' | 'due' | 'overdue';
  nextWindow: { opens: string; closes: string };
  onDemand: boolean;
  /** FER18: the version after every prepared or tagged one, superseded ones included. */
  next?: string;
}
export function releaseDue(latest: ReleaseCut, now: number): ReleaseDue;
export function latestReleaseRef(refs: string[]): string | undefined;
export function releaseDueFromRefs(refs: string[], readGit: (args: string[]) => string, now: number, superseded?: readonly string[]): ReleaseDue;
export function supersededTags(log: string): string[];
export function supersedeLine(tag: string, by: string, why: string): string;
export function reminderLine(result: ReleaseDue): string;
export function receiptNeeded(result: ReleaseDue, previous: string): { marker: string; needed: boolean };
export function reminderPlist(root: string, userHome: string): string;
export function refreshReminderRefs(root: string, runGit?: (args: string[], root: string) => string): boolean;
export function main(args: string[]): ReleaseDue | undefined;
