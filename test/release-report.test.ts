// @vitest-environment node
// Meta LEAN-RELEASE LR9 (D9): the weekly release report. Receipt lines carry a time, not a date; the date comes from the
// log's order and its stamps. A week's holds, burned versions, flakes and rollbacks, and the audit's quantile. Made-up
// receipts only; the real window's numbers are in the plan row.
import {expect, test} from 'vitest';
import {datedReceipts, quantile, reportReceipt, summarise} from '../src/scripts/release-report.mjs';

const log = [
  '22:58 UTC opus-a land plan/a landed 1111111111 on main (0..1); push; finished=2026-11-30T22:58:01.000Z; 40 s',
  '23:40 UTC codex-ms START v0.1.8 cut from aaaaaaaaaa, main CI 1.',
  '00:20 UTC codex-ms HOLD v0.1.8 train. zone entry: a -> b',
  '2026-12-01T00:30:00.000Z release-timer staging-qa HOLD v0.1.8 P0 K3 play.',
  '01:10 UTC codex-ms START v0.1.9 cut from bbbbbbbbbb, main CI 2.',
  '01:30 UTC codex-ms FLAKE v0.1.9 zone entry: pine -> dunes held (meta LEAN-RELEASE LR5)',
  '20:35 Cancún opus-b ROLLBACK v0.1.9 to v0.1.7 (staging: rooms serial 9, page 1234abcd; cook untouched; meta LEAN-RELEASE LR6)',
].join('\n');

test('receipt dates: a wrapped clock is the next day, a Cancún time is UTC + 5, a stamped line keeps its stamp', () => {
  const rows = datedReceipts(log);
  expect(rows.map(row => new Date(row.at).toISOString().slice(0, 16))).toEqual([
    '2026-11-30T22:58', '2026-11-30T23:40', '2026-12-01T00:20', '2026-12-01T00:30', '2026-12-01T01:10', '2026-12-01T01:30', '2026-12-01T01:35']);
  expect(rows[3]).toMatchObject({lane: 'release-timer', text: 'staging-qa HOLD v0.1.8 P0 K3 play.'});
});

test('the audit quantile is the value at floor(p * (n - 1))', () => {
  expect(quantile([1, 2, 3, 4], 0.5)).toBe(2);
  expect(quantile([1, 2, 3, 4, 5], 0.9)).toBe(4);
  expect(quantile([], 0.5)).toBeUndefined();
});

test('a week: holds per cut version, a burned version, flakes by leg, rollbacks, and the target', () => {
  const at = (iso: string) => Date.parse(iso);
  const report = summarise({
    from: at('2026-11-30T00:00Z'), to: at('2026-12-03T00:00Z'), leads: [0.5, 1, 2, 7], cutLeads: [0.2, 0.4, 1, 3], unshipped: 1,
    cuts: new Map([['v0.1.8', at('2026-11-30T23:40Z')], ['v0.1.9', at('2026-12-01T01:10Z')]]),
    tags: new Map([['v0.1.7', at('2026-11-29T10:00Z')], ['v0.1.9', at('2026-12-01T02:00Z')]]),
    receipts: datedReceipts(log),
  });
  expect(report).toMatchObject({commits: 5, shipped: 4, unshipped: 1, released: ['v0.1.9'], cut: ['v0.1.8', 'v0.1.9'], holds: 2,
    holdsBy: {'v0.1.8': 2, 'v0.1.9': 0}, holdsPerRelease: 1, burned: ['v0.1.8'], flakes: {'zone entry': 1},
    rollbacks: ['ROLLBACK v0.1.9 to v0.1.7']});
  expect(report.hours).toMatchObject({p50: 1, p90: 2, max: 7});
  // The target judges commit to production tag (Jake, grill Q19); the cut is the audit's measure, shown, never judged.
  expect(report.cutHours).toMatchObject({p50: 0.4, p90: 1, max: 3});
  expect(report.misses).toEqual(['1.0 holds per release, target under 0.5', '1 burned (v0.1.8)']);
  expect(reportReceipt(report)).toBe('RELEASE-REPORT 2026-11-30..2026-12-03: p50 1.0 h, p90 2.0 h, 1 releases, 1.0 holds per release, '
    + '1 burned, 1 flakes, 1 rollbacks; target MISSED (holds, burned)');
});
