export function laneSession(lane: string, sessions: readonly {address?: string; state?: string; session?: string}[], mentions: (session: string, needle: string, written?: boolean) => number): string | undefined;
export function transcriptFiles(file: string): string[];
export function sessionLookup(hc: (args: string[]) => string, terminals: readonly {address?: string; state?: string; agent?: string}[], home?: string): (lane: string) => string | undefined;
