import { expect, test } from 'vitest';
import type { ClientFeatureRow } from '@wildshard/format/clientPlan';
import { withTablePages } from '../src/shared/game/quest/tablePageParts';
import fixture from './fixtures/quest-page/zone-plan.json' with { type: 'json' };

// HOST-AUDIT HA19 (lane quest-page, format 0.118): a zone's real plan, off (its page plan rows) and on (its page row's
// entry instead), as the zone's own test writes them (WS_QUEST_PAGE_OUT). The page row stands for the very rows the plan
// dropped: the admitted features are equal, so every installer, loan and moment of the page runs on the same rows.
const canon = (value: unknown): unknown => Array.isArray(value) ? value.map(canon) : value !== null && typeof value === 'object'
  ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1).map(([key, item]) => [key, canon(item)])) : value;
const sorted = (rows: readonly unknown[]): string[] => rows.map(row => JSON.stringify(canon(row))).sort();

test('quest-page: a zone\'s page row installs the rows its plan dropped', () => {
  const off = fixture.off as unknown as ClientFeatureRow[], on = fixture.on as unknown as ClientFeatureRow[];
  expect(on.length).toBeLessThan(off.length);
  expect(sorted(withTablePages(on, fixture.section))).toEqual(sorted(off));
  // HOST-AUDIT HA19 (lane gaps): the delete. The off plan's page rows are refused; only a table page stands them
  expect(() => withTablePages(off, { quests: { pages: [] } })).toThrow(/not a plan row/);
});
