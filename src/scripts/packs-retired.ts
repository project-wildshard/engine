// RETIRE-PACKS-BUCKET RP1 (meta J555): the wildshard-packs bucket and its address retire. Every tracked file that
// still names them is on test/packs-retired.allow.json with its line count, and the list only shrinks: a new file or
// a higher count fails, and a file whose count fell must be lowered (or dropped) in the list in the same commit.
// project/ (history) and docs/tasks/asks/ (Jake's words as asked) are not read.
// RP16: the push gate runs this as the static check `check:packs-retired` on every push (.githooks/push-checks.mjs),
// because related Vitest selection never maps a changed file to test/packs-retired.test.ts (458d77a0f reached main
// red). One `git grep`, well under a second.
//   node src/scripts/packs-retired.ts   (exit 1 when refused)
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const LIST = 'test/packs-retired.allow.json';
const NAMES = ['wildshard' + '-packs', 'packs\\.wildshard\\.io', 'R2_' + 'PACKS', 'R2_BUCKET_' + 'PACKS'];
const SKIP = ['project/', 'docs/tasks/asks/', LIST, 'test/packs-retired.test.ts', 'src/scripts/packs-retired.ts'];

/** Lines per tracked file that name the retired bucket. */
export function packsHits(root: string): Record<string, number> {
  let out = '';
  try {
    out = execFileSync('git', ['grep', '-c', '-I', '-E', NAMES.join('|'), '--', '.', ...SKIP.map(path => `:(exclude)${path}`)], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
  } catch (error) {
    if ((error as { status?: number }).status === 1) return {};
    throw error;
  }
  const hits: Record<string, number> = {};
  for (const line of out.split('\n').filter(Boolean)) {
    const at = line.lastIndexOf(':');
    hits[line.slice(0, at)] = Number(line.slice(at + 1));
  }
  return hits;
}

export function judgePacks(hits: Record<string, number>, allowed: Record<string, number>): { added: string[]; stale: string[] } {
  const added = Object.entries(hits).filter(([path, count]) => count > (allowed[path] ?? 0)).map(([path, count]) => `${path} (${count}, allowed ${allowed[path] ?? 0})`);
  const stale = Object.entries(allowed).filter(([path, count]) => (hits[path] ?? 0) < count).map(([path, count]) => `${path} (${hits[path] ?? 0}, listed ${count})`);
  return { added, stale };
}

/** The verdict for a checkout. */
export function packsVerdict(root: string): { added: string[]; stale: string[] } {
  const allowed = JSON.parse(readFileSync(join(root, LIST), 'utf8')) as Record<string, number>;
  return judgePacks(packsHits(root), allowed);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const { added, stale } = packsVerdict(root);
  for (const line of added) console.error(`  X new reference to the retired packs bucket: ${line}; point it at cooked.wildshard.io (wildshard-cooked)`);
  for (const line of stale) console.error(`  X lower or drop in ${LIST} (the list only shrinks): ${line}`);
  if (added.length > 0 || stale.length > 0) process.exit(1);
}
