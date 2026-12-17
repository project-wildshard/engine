/** Every `.mp4` under `outDir`, sorted. */
export function junkIn(outDir: string): string[];
/** Throws when a page build holds a video (QA 11-26 row 14). */
export function checkNoJunk(outDir: string): void;
