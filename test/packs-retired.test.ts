// RETIRE-PACKS-BUCKET RP1 (meta J555): the wildshard-packs bucket and its address retire. Every tracked file that
// still names them is on test/packs-retired.allow.json with its line count, and the list only shrinks: a new file or
// a higher count fails, and a file whose count fell must be lowered (or dropped) in the list in the same commit.
// project/ (history) and docs/tasks/asks/ (Jake's words as asked) are not read.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
const LIST = 'test/packs-retired.allow.json';
const NAMES = ['wildshard' + '-packs', 'packs\\.wildshard\\.io', 'R2_' + 'PACKS', 'R2_BUCKET_' + 'PACKS'];
const SKIP = ['project/', 'docs/tasks/asks/', LIST, 'test/packs-retired.test.ts'];

function packsHits(root: string): Record<string, number> {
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

function judgePacks(hits: Record<string, number>, allowed: Record<string, number>): { added: string[]; stale: string[] } {
  const added = Object.entries(hits).filter(([path, count]) => count > (allowed[path] ?? 0)).map(([path, count]) => `${path} (${count}, allowed ${allowed[path] ?? 0})`);
  const stale = Object.entries(allowed).filter(([path, count]) => (hits[path] ?? 0) < count).map(([path, count]) => `${path} (${hits[path] ?? 0}, listed ${count})`);
  return { added, stale };
}

describe('wildshard-packs is retired (RP1)', () => {
  it('fails a new file or a higher count, and a list entry the code no longer needs', () => {
    expect(judgePacks({ 'a.ts': 1 }, { 'a.ts': 1 })).toEqual({ added: [], stale: [] });
    expect(judgePacks({ 'a.ts': 2, 'b.ts': 1 }, { 'a.ts': 1 }).added).toEqual(['a.ts (2, allowed 1)', 'b.ts (1, allowed 0)']);
    expect(judgePacks({}, { 'a.ts': 1 }).stale).toEqual(['a.ts (0, listed 1)']);
  });

  it('every tracked file that names the bucket is on the list, at its count', () => {
    const allowed = JSON.parse(readFileSync(join(ROOT, LIST), 'utf8')) as Record<string, number>;
    const { added, stale } = judgePacks(packsHits(ROOT), allowed);
    expect(added, 'new reference to the retired packs bucket: point it at cooked.wildshard.io (wildshard-cooked)').toEqual([]);
    expect(stale, `lower or drop these in ${LIST}: the list only shrinks`).toEqual([]);
  });
});
