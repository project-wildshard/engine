// Meta FAST-ENGINE-RELEASE FER17: one case for each of v0.1.108's five holds, at the gate that now stops it before a cut.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { heldStage, missingFixes, parseFixes, prefillAnswer, prefillLeaves, rehearse, rehearsalVerdict, rehearsedCuts, rerunRefusal, verdictLine } from '../src/scripts/release-rehearsal.mjs';
import { decide, eligibleGreen } from '../src/scripts/release-timer.mjs';

const CUT = '51958dbd3ac5849dff8848777e2c1ef1b966470e', NEXT = 'a'.repeat(40);
const FIXES = [
  '04:30 UTC opus-fer RELEASE-FIX 5af03ed69 prepare: the timer\'s notes fit repo-kit\'s rule',
  '04:30 UTC opus-fer RELEASE-FIX 99b6d67c9 cook prefill: the prefill reads R2, not a year-cached CDN index',
  '04:30 UTC opus-fer RELEASE-FIX 14f72d0ad signed candidate: an index keeps each validator\'s verdict',
].join('\n');
const due = { status: 'overdue', tag: 'v0.1.107', newCommits: 40, cutAt: '2026-11-30T00:00:00Z' };
const noon = Date.parse('2026-12-01T17:00:00Z');

describe('v0.1.108\'s five holds', () => {
  test('1. the timer\'s notes (01:13 UTC): a rehearsal that repo-kit refused leaves the sha uncut, and the timer says so', async () => {
    const verdict = await rehearse([{ name: 'fixes', run: async () => 'carries all 3' },
      { name: 'notes', run: async () => { throw new Error('Error: release: notes need one to five plain-language bullets'); } },
      { name: 'prefill', run: async () => { throw new Error('never reached'); } }]);
    expect(verdict).toMatchObject({ pass: false, step: 'notes' });
    const log = `04:40 UTC cook-ahead ${verdictLine(NEXT, verdict)}`;
    expect(rehearsalVerdict(log, NEXT)).toEqual({ pass: false, why: 'notes: Error: release: notes need one to five plain-language bullets' });
    const runs = [{ headSha: NEXT, conclusion: 'success' }], git = (args: string[]) => (args[0] === 'rev-list' ? '40' : '');
    expect(eligibleGreen(runs, 'b'.repeat(40), git, sha => rehearsalVerdict(log, sha)?.pass === true)).toBeNull();
    const unrehearsed = eligibleGreen(runs, 'b'.repeat(40), git)?.sha;
    expect(decide({ due, green: true, eligible: null, ...(unrehearsed === undefined ? {} : { unrehearsed }), now: noon }))
      .toMatchObject({ start: false, why: expect.stringContaining(`green main ${NEXT.slice(0, 10)} has no passing rehearsal`) });
    expect(eligibleGreen(runs, 'b'.repeat(40), git, sha => rehearsalVerdict(`${log}\n05:00 UTC cook-ahead REHEARSAL PASS ${NEXT}: ok`, sha)?.pass === true)?.sha).toBe(NEXT);
  });

  test('2. hand-written notes (03:53 UTC): a first cut runs repo-kit\'s dry prepare of its notes before the preflight', () => {
    const train = readFileSync(join(import.meta.dirname, '../src/scripts/release-train.ts'), 'utf8');
    const dry = train.indexOf("[tag, '--prepare', '--dry-run', '--from', source.headSha, '--notes', notes]");
    expect(dry).toBeGreaterThan(0);
    expect(dry).toBeLessThan(train.indexOf("'src/scripts/release-preflight.mjs', 'production', tag"));
    expect(train.indexOf("enter('local QA')")).toBeGreaterThan(dry);
  });

  test('3. stale CDN indexes (02:56 UTC): only the zones the prefill would cook are re-judged; the rest are read as the page reads them', async () => {
    expect(prefillAnswer(0, 'cook prefill: 27 of 27 pinned zones have an index at cook 1.37.0 3594812326c4, validator 451c57a41c3b')).toEqual({ slugs: [] });
    expect(prefillAnswer(1, 'Error: 2 zone(s) have no index at cook 1.37.0 3594812326c4, validator 451c57a41c3b: glowfen, pine-hollow')).toEqual({ slugs: ['glowfen', 'pine-hollow'] });
    expect(prefillAnswer(1, 'Error: https://cooked.wildshard.io/x answered 503')).toEqual({ why: 'Error: https://cooked.wildshard.io/x answered 503' });
    const table = { zones: [{ slug: 'glowfen', index: 'g/index.json' }, { slug: 'pine-hollow', index: 'p/index.json' }, { slug: 'mossgate', index: 'm/index.json' }] };
    const read = async (key: string) => (key === 'p/index.json' ? undefined : { key, verdict: { revision: 'old' } });
    const rejudge = async (indexes: unknown[]) => indexes.map(index => ({ ...(index as object), verdict: { revision: 'page' } }));
    const left = await prefillLeaves(table, ['glowfen', 'pine-hollow'], read, rejudge);
    expect([...left.overlay.keys()]).toEqual(['g/index.json']);
    expect(left.overlay.get('g/index.json')).toMatchObject({ verdict: { revision: 'page' } });
    expect(left.fresh).toEqual(['pine-hollow']);
    expect((await prefillLeaves(table, [], read, rejudge)).overlay.size).toBe(0);
  });

  test('4. cook-ahead re-judged the indexes mid-release (04:03 UTC): a cut without the fix fails its rehearsal', () => {
    const fixes = parseFixes(FIXES);
    expect(fixes.map(fix => fix.stage)).toEqual(['prepare', 'cook prefill', 'signed candidate']);
    const carries = (sha: string) => sha !== '14f72d0ad';
    expect(missingFixes(fixes, carries).map(fix => fix.sha)).toEqual(['14f72d0ad']);
    const log = `${FIXES}\n04:50 UTC cook-ahead REHEARSAL FAIL ${CUT} fixes: the cut lacks 14f72d0ad (signed candidate: an index keeps each validator's verdict)`;
    expect(rehearsedCuts([CUT], log)).toMatchObject({ shas: [], refusal: expect.stringContaining(`${CUT.slice(0, 10)}, failed it: fixes: the cut lacks 14f72d0ad`) });
    expect(rehearsedCuts([NEXT, CUT], `${log}\n05:10 UTC cook-ahead REHEARSAL PASS ${NEXT}: ok`)).toEqual({ shas: [NEXT] });
    expect(rehearsedCuts([NEXT], '').refusal).toContain('has none');
  });

  test('5. the rerun reused cut 51958dbd3a (04:27 UTC): a rerun refuses a cut older than its held stage\'s fix', () => {
    const log = `${FIXES}\n04:03 UTC codex-ms HOLD v0.1.108 train. signed candidate: signed candidate failed. See x.`;
    expect(heldStage(log, 'v0.1.108')).toBe('signed candidate');
    expect(heldStage(log, 'v0.1.109')).toBeUndefined();
    expect(rerunRefusal(log, 'v0.1.108', sha => sha !== '14f72d0ad')).toMatch(/^v0\.1\.108 held at signed candidate, and its cut predates the fix for it \(14f72d0ad: /u);
    expect(rerunRefusal(log, 'v0.1.108', () => true)).toBeUndefined();
    expect(rerunRefusal(log.replace('signed candidate: signed', 'staging: signed'), 'v0.1.108', () => false)).toBeUndefined();
    const train = readFileSync(join(import.meta.dirname, '../src/scripts/release-train.ts'), 'utf8');
    expect(train).toMatch(/rerunRefusal\(receipts, tag, fix => ancestor\(fix, intended\)\)/u);
    expect(train).toMatch(/rehearsedCuts\(/u);
  });
});
