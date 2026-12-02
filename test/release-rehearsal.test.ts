// Meta FAST-ENGINE-RELEASE FER17: one case for each of v0.1.108's five holds, at the gate that now stops it before a cut.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { checkScripts, failLine, heldStage, rehearsalLock, indexesAtCheck, missingFixes, parseFixes, prefillAnswer, prefillLeaves, rehearse, rehearsalVerdict, rehearsedCuts, rerunRefusal, SCRIPT_CHECKS, standingVerdict, verdictLine } from '../src/scripts/release-rehearsal.mjs';
import { decide, eligibleGreen } from '../src/scripts/release-timer.mjs';
import { admittedRevisions } from '../src/shared/game/shardfile/cookedPackPaths';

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

  test('2. hand-written notes (03:53 UTC): a first cut runs repo-kit\'s dry prepare of its notes right after the preflight', () => {
    const train = readFileSync(join(import.meta.dirname, '../src/scripts/release-train.ts'), 'utf8');
    const dry = train.indexOf("[tag, '--prepare', '--dry-run', '--from', source.headSha, '--notes', notes]");
    expect(dry).toBeGreaterThan(train.indexOf("'src/scripts/release-preflight.mjs', 'production', tag"));
    expect(dry).toBeLessThan(train.indexOf("enter('train clone')"));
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

// Meta FAST-ENGINE-RELEASE FER20: v0.1.110's rehearsal said 27 of 27 and staging refused 20. Between them the staging step had
// restarted the box cook on staging's signed build, v0.1.108's 5ea7da71 (validator 451c, code from before 14f72d0ad); it
// re-judged the 20 indexes its validator did not admit and replaced each whole, dropping v0.1.110's b57b row.
test('the rehearsal reads the indexes after staging\'s cook re-judges them, as the staging check does', async () => {
  const table = { zones: [{ slug: 'brasscap-mesa', index: 'b/index.json' }, { slug: 'driftwood-isle', index: 'd/index.json' }] };
  const held = new Map<string, unknown>([
    ['b/index.json', { slug: 'brasscap-mesa', verdict: { revision: '5ccb' }, verdicts: { b57b: { revision: 'b57b' } } }],
    ['d/index.json', { slug: 'driftwood-isle', verdict: { revision: '451c' }, verdicts: { b57b: { revision: 'b57b' } } }],
  ]);
  const read = async (key: string) => held.get(key);
  const none = async (indexes: unknown[]) => indexes;
  type Rows = { verdict?: { revision: string }, verdicts?: Record<string, { revision: string }> };
  const replaces = async (indexes: unknown[]) => (indexes as Rows[]).map(index => (index.verdict?.revision === '451c' ? index : { ...index, verdict: { revision: '451c' }, verdicts: undefined }));
  const merges = async (indexes: unknown[]) => (indexes as Rows[]).map(index => (admittedRevisions(index).includes('451c') ? index : { ...index, verdicts: { ...index.verdicts, '451c': { revision: '451c' } } }));
  const admitted = (overlay: Map<string, unknown>) => table.zones.filter(row => admittedRevisions(overlay.get(row.index) as Rows).includes('b57b')).map(row => row.slug);
  const candidate = async (indexes: unknown[]) => (indexes as Rows[]).map(index => (admittedRevisions(index).includes('b57b') ? index : { ...index, verdicts: { ...index.verdicts, b57b: { revision: 'b57b' } } }));
  expect((await indexesAtCheck(table, [], read, none, [])).overlay.size).toBe(0);
  const old = await indexesAtCheck(table, [], read, none, [replaces]);
  expect(admitted(old.overlay)).toEqual(['driftwood-isle']);
  expect(old.changed).toEqual([1]);
  // The go-live check now waits (--wait-admission) while the box cook on the candidate's build puts the row back.
  const waited = await indexesAtCheck(table, [], read, none, [replaces, candidate]);
  expect(admitted(waited.overlay)).toEqual(['brasscap-mesa', 'driftwood-isle']);
  expect(waited.changed).toEqual([1, 1]);
  expect(admitted((await indexesAtCheck(table, [], read, none, [merges])).overlay)).toEqual(['brasscap-mesa', 'driftwood-isle']);
  const rehearsal = readFileSync(join(import.meta.dirname, '../src/scripts/release-rehearsal.mjs'), 'utf8');
  expect(rehearsal).toMatch(/\[stagingRejudge, rejudgeAt\(clone, validator, true\)\]/u);
  expect(rehearsal).toMatch(/indexesAtCheck\(parsed, slugs, readIndex, rejudgeAt\(clone, validator, false\), after\)/u);
  expect(rehearsal).toMatch(/stagingRejudge = rejudgeAt\(stagingTree, revision, true\)/u);
});

// FER14 (v0.1.110, 12-01): the rehearsal passed a cut whose candidate tour could not start; go-live found it, twice.
describe('scripts: every script past local QA starts at the candidate', () => {
  test('tonight\'s cycle: a tour entry under a top-level await whose import comes back to it fails the step', async () => {
    const tree = mkdtempSync(join(tmpdir(), 'fer14-cycle-'));
    try {
      mkdirSync(join(tree, 'src/scripts/page-release'), { recursive: true });
      // v0.1.110's shape: the tour awaits main(), main imports the candidate module, whose flow.mjs imports the tour back.
      writeFileSync(join(tree, 'src/scripts/zone-entry-tour.mjs'), [
        "export const smokeGap = () => undefined;",
        "async function main() { await import('./staging-qa-candidate.mjs'); return 0; }",
        "if (process.argv[1] === import.meta.filename) { process.exitCode = await main(); }",
      ].join('\n'));
      writeFileSync(join(tree, 'src/scripts/staging-qa-candidate.mjs'), "import './page-release/flow.mjs';\n");
      writeFileSync(join(tree, 'src/scripts/page-release/flow.mjs'), "import { smokeGap } from '../zone-entry-tour.mjs';\nexport const gap = smokeGap;\n");
      await expect(checkScripts(tree, [{ name: 'zone-entry tour', args: ['src/scripts/zone-entry-tour.mjs', '--check'] }]))
        .rejects.toThrow(/^zone-entry tour exited 13: Warning: Detected unsettled top-level await/u);
    } finally { rmSync(tree, { recursive: true, force: true }); }
  }, 60_000);

  test('the tour, staging QA and the page-release flow start at this tree', async () => {
    expect(SCRIPT_CHECKS.map(check => check.name)).toEqual(['zone-entry tour', 'staging QA', 'page-release flow']);
    await expect(checkScripts(join(import.meta.dirname, '..'))).resolves.toBe('zone-entry tour, staging QA, page-release flow start at the candidate');
  }, 120_000);

  test('the rehearsal runs the step at the candidate, before the page', () => {
    const rehearsal = readFileSync(join(import.meta.dirname, '../src/scripts/release-rehearsal.mjs'), 'utf8');
    expect(rehearsal.indexOf("{name: 'scripts', run: () => checkScripts(clone)}")).toBeGreaterThan(rehearsal.indexOf("{name: 'prefill',"));
    expect(rehearsal.indexOf("{name: 'page',")).toBeGreaterThan(rehearsal.indexOf("{name: 'scripts',"));
  });
});

// Meta FAST-ENGINE-RELEASE FER28: after 4f843a29e1's RELEASE-FIX (17:54 UTC) the timer would still have cut 88ee1b8545,
// whose REHEARSAL PASS predated the fix. A pass counts only while its sha carries every release fix logged so far.
test('FER28: a pass from before a release fix the sha lacks is stale; it counts again once the sha carries the fix', () => {
  const OLD = '88ee1b8545' + '0'.repeat(30), FIX = '4f843a29e1';
  const log = `17:10 UTC cook-ahead REHEARSAL PASS ${OLD}: ok\n17:54 UTC opus-fer27 RELEASE-FIX ${FIX} staging: a redial keeps the walker's place`;
  const runs = [{ headSha: OLD, conclusion: 'success' }], build = 'b'.repeat(40);
  const lacks = (fix: string, sha: string) => !(fix === FIX && sha === OLD), carries = () => true;
  // Ancestry as the timer reads it: `git merge-base --is-ancestor <fix> <sha>` throws when the sha lacks the fix.
  const git = (held: boolean) => (args: string[]): string => {
    if (args[0] === 'rev-list') return '4';
    if (held && args[0] === 'merge-base' && args[2] === FIX && args[3] === OLD) throw new Error('not an ancestor');
    return '';
  };
  const viaGit = (held: boolean) => (fix: string, sha: string) => { try { git(held)(['merge-base', '--is-ancestor', fix, sha]); return true; } catch { return false; } };

  expect(rehearsalVerdict(log, OLD)?.pass).toBe(true);
  expect(standingVerdict(log, OLD, lacks)).toEqual({ pass: false, why: expect.stringContaining(`predates the release fix it lacks (${FIX} staging:`) });
  expect(eligibleGreen(runs, build, git(true), sha => standingVerdict(log, sha, viaGit(true))?.pass === true)).toBeNull();
  expect(rehearsedCuts([OLD], log, lacks)).toMatchObject({ shas: [], refusal: expect.stringContaining('failed it: its pass predates the release fix') });

  expect(standingVerdict(log, OLD, carries)).toEqual({ pass: true, why: 'ok' });
  expect(eligibleGreen(runs, build, git(false), sha => standingVerdict(log, sha, viaGit(false))?.pass === true)).toEqual({ sha: OLD, newCommits: 4 });
  expect(rehearsedCuts([OLD], log, carries)).toEqual({ shas: [OLD] });

  // The timer and the train both read the fixes at decision time.
  const timer = readFileSync(join(import.meta.dirname, '../src/scripts/release-timer.mjs'), 'utf8');
  expect(timer).toMatch(/standingVerdict\(log, sha, carries\)/u);
  expect(readFileSync(join(import.meta.dirname, '../src/scripts/release-train.ts'), 'utf8')).toMatch(/rehearsedCuts\([^\n]*receipts, ancestor\)/u);
});

test('FER31: one rehearsal at a time; a second gets no lock while the first holds it', () => {
  const root = mkdtempSync(join(tmpdir(), 'rehearsal-lock-'));
  try {
    const first = rehearsalLock(root, 0);
    expect(first).toBeTypeOf('function');
    expect(rehearsalLock(root, 0)).toBeUndefined();
    first?.();
    const again = rehearsalLock(root, 0);
    expect(again).toBeTypeOf('function');
    again?.();
  } finally { rmSync(root, {recursive: true, force: true}); }
});

describe('a failed step names its cause (FER14, the cede44b6b rehearsal)', () => {
  test('the Error line wins over the Node banner and the stack', () => {
    const out = [
      'file:///kit/scripts/release-branch.mjs:663',
      '  if (refusal !== undefined) throw new Error(refusal)',
      '                                   ^',
      '',
      'Error: release: --from cede44b6b97f has no exact-SHA green main ci; the newest green main is 95acae008059',
      '    at file:///kit/scripts/release-branch.mjs:663:36',
      '    at ModuleJob.run (node:internal/modules/esm/module_job:439:25)',
      '',
      'Node.js v24.18.1',
    ].join('\n');
    expect(failLine(out, 1)).toBe('Error: release: --from cede44b6b97f has no exact-SHA green main ci; the newest green main is 95acae008059');
  });

  test('a plain refusal keeps its last line, and silence names the exit', () => {
    expect(failLine('checking\nrefused: the tree is dirty\n', 2)).toBe('refused: the tree is dirty');
    expect(failLine('', 3)).toBe('exit 3');
  });
});
