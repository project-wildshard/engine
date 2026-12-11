// HOST-AUDIT HA19: a quest section's place guides (`quests/quests` `placeGuides`) as the quest page reads them: none on a
// format that has no such list, each row's schedule and height, the source its asks are lent under; a malformed row or a
// repeated id refuses.
import { expect, test } from 'vitest';
import { placeGuideRows, placeGuideSource } from './placeGuides';

const GULLS = { id: 'gulls', wander: 50, idle: 10, idleSpeed: 0.4, cooldown: 90, retry: 8, below: 300 };

test('HA19: the place guide rows of a quest section, and where each lends its asks', () => {
  expect(placeGuideRows({ quests: [] })).toEqual([]);
  expect(placeGuideRows(undefined)).toEqual([]);
  const [row] = placeGuideRows({ quests: [], placeGuides: [GULLS] });
  expect(row).toEqual(GULLS);
  expect(placeGuideSource(GULLS)).toBe('quest.placeGuides.gulls');
  const { below: _below, ...anyHeight } = GULLS;
  expect(placeGuideRows({ placeGuides: [anyHeight] })[0]?.below).toBeUndefined();
});

test('HA19: a malformed place guide row, or two of one id, refuses', () => {
  expect(() => placeGuideRows({ placeGuides: [{ ...GULLS, idle: -1 }] })).toThrow();
  expect(() => placeGuideRows({ placeGuides: [{ ...GULLS, wander: 'soon' }] })).toThrow();
  expect(() => placeGuideRows({ placeGuides: [GULLS, GULLS] })).toThrow('Place guide ids repeat');
});
