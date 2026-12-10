/** HOST-AUDIT HA3: src/scripts/zone-words-guard.mjs, for test/zone-words-guard.test.ts. */
export function zoneWordCount(text: string): number;
export function zoneWordOffenders(input: { paths: string[]; read: (path: string) => string }): Record<string, number>;
export function judge(found: Record<string, number>, baseline: Record<string, number>): { added: string[]; shrunk: string[] };
export function zonePathOffenders(paths: readonly string[]): string[];
