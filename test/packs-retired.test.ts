// RETIRE-PACKS-BUCKET RP1 (meta J555): the wildshard-packs bucket and its address retire; the guard and its rules
// live in src/scripts/packs-retired.ts. RP16: the push gate runs it on every push as `check:packs-retired`.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { staticChecks } from '../.githooks/push-checks.mjs';
import { LIST, judgePacks, packsVerdict } from '../src/scripts/packs-retired.ts';

const ROOT = join(import.meta.dirname, '..');

describe('wildshard-packs is retired (RP1)', () => {
  it('fails a new file or a higher count, and a list entry the code no longer needs', () => {
    expect(judgePacks({ 'a.ts': 1 }, { 'a.ts': 1 })).toEqual({ added: [], stale: [] });
    expect(judgePacks({ 'a.ts': 2, 'b.ts': 1 }, { 'a.ts': 1 }).added).toEqual(['a.ts (2, allowed 1)', 'b.ts (1, allowed 0)']);
    expect(judgePacks({}, { 'a.ts': 1 }).stale).toEqual(['a.ts (0, listed 1)']);
  });

  it('every tracked file that names the bucket is on the list, at its count', () => {
    const { added, stale } = packsVerdict(ROOT);
    expect(added, 'new reference to the retired packs bucket: point it at cooked.wildshard.io (wildshard-cooked)').toEqual([]);
    expect(stale, `lower or drop these in ${LIST}: the list only shrinks`).toEqual([]);
  });

  // RP16: 458d77a0f named the retired origin and reached main red, as related selection never picks this file.
  it('runs in the push gate on every push', () => {
    const gate = staticChecks().find(check => check.name === 'check:packs-retired');
    expect(gate?.commands).toEqual([[process.execPath, 'src/scripts/packs-retired.ts']]);
  });
});
