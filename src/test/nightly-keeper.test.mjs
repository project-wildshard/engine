// Meta QA 11-25 row 142: GitHub fires nightly.yml's 07:17 UTC cron 7 to 11 hours late, so nightly-keeper.yml dispatches
// a release proof when none started in 20 h, and main-watch alarms once, as a receipt, when none started in 26 h.
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {afterAll, expect, test} from 'vitest';
import {KICK_MS, STALE_MS, jobGreenReceipts, kickDue, newestRelease, staleReceipt, verdictReceipt} from '../scripts/nightly-keeper.ts';
import {sweep} from '../scripts/main-watch.mjs';

mkdirSync(resolve('tmp'), {recursive: true});
const scratch = mkdtempSync(resolve('tmp/nightly-keeper-'));
afterAll(() => rmSync(scratch, {recursive: true, force: true}));

const now = Date.parse('2026-11-26T12:15:00Z');
const hoursAgo = (h) => new Date(now - h * 3_600_000).toISOString();
const nightly = (id, h, extra = {}) => ({id, head_sha: String(id).padEnd(40, 'a'), status: 'completed', conclusion: 'failure',
  event: 'schedule', created_at: hoursAgo(h), ...extra});
// The 11-26 shape: the last scheduled run 11-25 17:58 UTC (18.3 h before 12:15), and today's 07:17 cron not yet fired.
const scheduled = nightly(45670286813, 18.28);
const diagnostic = nightly(45301754503, 1, {event: 'workflow_dispatch', display_title: 'nightly', conclusion: 'success'});

test('the newest release nightly skips diagnostics and cancelled runs', () => {
  const cancelled = nightly(9, 2, {event: 'workflow_dispatch', display_title: 'nightly release proof', conclusion: 'cancelled'});
  expect(newestRelease([diagnostic, cancelled, scheduled, null])?.id).toBe(scheduled.id);
  const running = nightly(10, 0.5, {event: 'workflow_dispatch', display_title: 'nightly release proof', status: 'in_progress', conclusion: null});
  expect(newestRelease([scheduled, running])?.id).toBe(10);
  expect(newestRelease([diagnostic])).toBeNull();
});

test('the keeper dispatches only when no release nightly started in 20 h', () => {
  expect(KICK_MS).toBe(20 * 3_600_000);
  expect(kickDue([scheduled], now)).toEqual({due: false, why: 'release nightly 45670286813 (schedule, completed) started 18.3 h ago, within 20.0 h'});
  expect(kickDue([nightly(1, 20.5)], now).due).toBe(true);
  expect(kickDue([diagnostic], now)).toEqual({due: true, why: 'no release nightly on main'});
  // A running release proof counts: the next push's keeper never dispatches a second.
  const running = nightly(2, 0.1, {event: 'workflow_dispatch', display_title: 'nightly release proof', status: 'queued', conclusion: null});
  expect(kickDue([running, nightly(1, 30)], now).due).toBe(false);
});

test('the stale alarm fires past 26 h, once per newest run', () => {
  expect(STALE_MS).toBe(26 * 3_600_000);
  expect(staleReceipt([scheduled], now, '')).toBeNull();
  const old = nightly(45464478966, 26.5);
  const line = staleReceipt([old, diagnostic], now, '');
  expect(line).toMatch(/^main NIGHTLY STALE newest 45464478966 \(started 26\.5 h ago at .* on 4546447896\): no release nightly in the last 26\.0 h, so no night proves main \(an Alarm, never a release hold\); .*Dispatch: gh workflow run nightly -R project-wildshard\/engine --ref main -f pins_channel=production$/u);
  expect(staleReceipt([old], now, `12:00 UTC main-watch ${line}\n`)).toBeNull();
  // A newer stale run alarms again; none at all alarms as "newest none".
  expect(staleReceipt([nightly(45464478967, 27)], now, `12:00 UTC main-watch ${line}\n`)).toMatch(/newest 45464478967 /u);
  expect(staleReceipt([], now, '')).toMatch(/^main NIGHTLY STALE newest none \(no release nightly on main\)/u);
});

test('main-watch writes the alarm as a receipt line, once', () => {
  const state = join(scratch, 'state.json');
  writeFileSync(state, '{"judged":[],"dispatched":[]}\n');
  const receipts = [];
  const io = {repo: 'project-wildshard/engine', state, runs: () => [], tip: () => 'f'.repeat(40), now: () => now,
    commits: () => [], changes: () => new Map(), contains: () => true, agents: () => new Map(), panes: () => [],
    send: () => true, prompt: () => false, fixers: () => [], dispatch: () => {}, failed: () => ({names: [], logs: []}), annotations: () => '',
    receipts: () => receipts.map(line => `12:00 UTC main-watch ${line}`).join('\n'), receipt: line => { receipts.push(line); },
    nightlyRuns: () => [nightly(45670286813, 30), diagnostic]};
  sweep(io);
  sweep(io);
  expect(receipts.filter(line => line.startsWith('main NIGHTLY STALE newest 45670286813 '))).toHaveLength(1);
  // A fresh release nightly ends the alarm; an unreadable list is a receipt too, never silence.
  sweep({...io, nightlyRuns: () => [scheduled]});
  expect(receipts.filter(line => line.startsWith('main NIGHTLY STALE'))).toHaveLength(1);
  sweep({...io, nightlyRuns: () => { throw new Error('HTTP 502'); }});
  expect(receipts.at(-1)).toBe('nightly status unavailable: HTTP 502');
});

// Meta FAST-ENGINE-RELEASE FER15: every nightly since 11-27 but one was red, and nobody saw it until TC22 held a tag.
test('the newest finished release nightly gets one verdict receipt, red naming its failed jobs', () => {
  const proof = (id, h, extra = {}) => nightly(id, h, {event: 'workflow_dispatch', display_title: 'nightly release proof', ...extra});
  const jobs = () => [{name: 'plan', conclusion: 'success'}, {name: 'chromium heads 0', conclusion: 'failure'},
    {name: 'webkit heads 1', conclusion: 'cancelled'}, {name: 'ring3', conclusion: 'skipped'}, {name: 'report', conclusion: 'failure'}];
  const red = proof(46496009417, 2);
  expect(verdictReceipt([red], '', jobs)).toBe('main NIGHTLY RED 4649600941 run 46496009417: chromium heads 0, webkit heads 1 (skipped: ring3)');
  // Once per run: the receipts already hold it.
  expect(verdictReceipt([red], `12:00 UTC main-watch main NIGHTLY RED 4649600941 run 46496009417: chromium heads 0\n`, jobs)).toBeNull();
  // A running, cancelled or diagnostic run is no verdict: the newest finished release nightly is judged.
  const running = proof(46504160501, 0.5, {status: 'in_progress', conclusion: null});
  const cancelled = proof(46504160502, 0.4, {conclusion: 'cancelled'});
  expect(verdictReceipt([running, cancelled, diagnostic, red], '', jobs)).toMatch(/^main NIGHTLY RED 4649600941 run 46496009417: /u);
  expect(verdictReceipt([running, diagnostic], '', jobs)).toBeNull();
  // A green newer run is its own receipt (it clears the alarm); report alone is named when nothing else failed.
  expect(verdictReceipt([red, proof(46504160503, 0.2, {conclusion: 'success'})], '', () => [{name: 'plan', conclusion: 'success'}])).toBe('main NIGHTLY green 4650416050 run 46504160503');
  expect(verdictReceipt([red], '', () => [{name: 'report', conclusion: 'failure'}])).toBe('main NIGHTLY RED 4649600941 run 46496009417: report');
  // An unreadable job list still writes the red.
  expect(verdictReceipt([red], '', () => { throw new Error('HTTP 502'); })).toBe('main NIGHTLY RED 4649600941 run 46496009417: jobs unread (HTTP 502)');
});

// 12-02, lane opus-cookcache: release proof run 47007693431 skipped cook-cache, and its bare green cleared meta's cook-cache
// alarm from run 46810273745 before cook-cache was proven. A green names what it skipped; a single-job dispatch that ran a
// job green says so, so meta clears a red job only on a run that ran it.
test('a green verdict names the jobs it skipped, and a later single-job dispatch names the jobs it proved', () => {
  const proof = (id, h, extra = {}) => nightly(id, h, {event: 'workflow_dispatch', display_title: 'nightly release proof', ...extra});
  const green = proof(47007693431, 3, {conclusion: 'success'});
  const releaseJobs = () => [{name: 'plan', conclusion: 'success'}, {name: 'cook-cache', conclusion: 'skipped'},
    {name: 'native-contention', conclusion: 'skipped'}, {name: 'chromium heads 0', conclusion: 'success'}, {name: 'report', conclusion: 'success'}];
  const line = verdictReceipt([green], '', releaseJobs);
  expect(line).toBe('main NIGHTLY green 4700769343 run 47007693431 (skipped: cook-cache, native-contention)');
  // Older readers still parse it, and it is written once.
  expect(line).toMatch(/^main NIGHTLY green ([0-9a-f]{7,40}) run (\d+)/u);
  expect(verdictReceipt([green], `04:20 UTC main-watch ${line}\n`, releaseJobs)).toBeNull();
  // An unreadable job list is said, never a bare green that proves everything.
  expect(verdictReceipt([green], '', () => { throw new Error('HTTP 502'); })).toBe('main NIGHTLY green 4700769343 run 47007693431 (jobs unread: HTTP 502)');

  // The cook_cache_only dispatch after it (run 47034987056): its own receipt, a prefix older readers ignore.
  const cookOnly = nightly(47034987056, 1, {event: 'workflow_dispatch', display_title: 'nightly', conclusion: 'success'});
  const cookJobs = (id) => id === 47034987056 ? [{name: 'cook-cache', conclusion: 'success'}, {name: 'api-health', conclusion: 'skipped'},
    {name: 'plan', conclusion: 'skipped'}] : releaseJobs();
  expect(jobGreenReceipts([cookOnly, green], '', cookJobs)).toEqual(['main NIGHTLY JOB green 4703498705 run 47034987056: cook-cache']);
  expect(jobGreenReceipts([cookOnly, green], '04:20 UTC main-watch main NIGHTLY JOB green 4703498705 run 47034987056: cook-cache\n', cookJobs)).toEqual([]);
  // Only a finished green dispatch newer than the newest finished release nightly counts; a schedule or release proof never.
  const older = nightly(46900000000, 5, {event: 'workflow_dispatch', display_title: 'nightly', conclusion: 'success'});
  const failed = nightly(47034987057, 0.5, {event: 'workflow_dispatch', display_title: 'nightly', conclusion: 'failure'});
  const running = nightly(47034987058, 0.4, {event: 'workflow_dispatch', display_title: 'nightly', status: 'in_progress', conclusion: null});
  expect(jobGreenReceipts([older, failed, running, green], '', cookJobs)).toEqual([]);
  // An unreadable job list writes nothing yet: the next sweep reads it again.
  expect(jobGreenReceipts([cookOnly, green], '', () => { throw new Error('HTTP 502'); })).toEqual([]);
});

test('main-watch writes the nightly verdict as a receipt line, once', () => {
  const state = join(scratch, 'verdict.json');
  writeFileSync(state, '{"judged":[],"dispatched":[]}\n');
  const receipts = [];
  const io = {repo: 'project-wildshard/engine', state, runs: () => [], tip: () => 'f'.repeat(40), now: () => now,
    commits: () => [], changes: () => new Map(), contains: () => true, agents: () => new Map(), panes: () => [],
    send: () => true, prompt: () => false, fixers: () => [], dispatch: () => {}, failed: () => ({names: [], logs: []}), annotations: () => '',
    receipts: () => receipts.map(line => `12:00 UTC main-watch ${line}`).join('\n'), receipt: line => { receipts.push(line); },
    nightlyRuns: () => [scheduled], nightlyJobs: () => [{name: 'webkit heads 3', conclusion: 'failure'}]};
  sweep(io);
  sweep(io);
  expect(receipts).toEqual(['main NIGHTLY RED 4567028681 run 45670286813: webkit heads 3']);
});
