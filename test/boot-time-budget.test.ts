// PLAY-IN-30S TP9 (J546): Pine's phone boot to PLAY is a budget with a 30 s hard cap; a stuck visit fails it.
import {readFileSync} from 'node:fs';
import {expect, test} from 'vitest';
import {bootMeasures, bootProfile} from '../src/scripts/loading-flow/bootMeasures.mjs';
import {capFor} from '../src/scripts/budgets/files.mjs';

const caps = JSON.parse(readFileSync('budgets/caps.json', 'utf8'));
const card = (total: number) => ({total, start: 700, download: 6000, load: total - 6700});

test('each visit is a boot measure on its zone pin, and the 30 s cap covers WebKit and the slowed Chromium', () => {
  const {measures} = bootMeasures([{visit: 'first', ready: true, card: card(13058.4)}, {visit: 'return', ready: true, card: card(7616)}],
    {zone: 'pine-hollow', profile: bootProfile('webkit', 1), pin: '3a6e68501dfe58aed7d4', timeout: 180000});
  expect(measures['boot/phone/pine-hollow/first']).toEqual({value: 13058, contentKey: 'pine-hollow@3a6e68501dfe', detail: {start: 700, download: 6000, load: 6358}});
  expect(measures['boot/phone/pine-hollow/return']?.value).toBe(7616);
  for (const key of ['boot/phone/pine-hollow/first', `boot/${bootProfile('chromium', 4)}/pine-hollow/first`]) expect(capFor(caps, key)).toMatchObject({hard: 30000, unit: 'ms', decision: 'J546'});
  expect(capFor(caps, 'boot/phone/pine-hollow/return')).toMatchObject({target: 10000});
});

test('a visit that never reached READY reads as the whole timeout, over the hard cap', () => {
  const {measures} = bootMeasures([{visit: 'return', ready: false, card: card(Number.NaN)}], {zone: 'pine-hollow', profile: 'phone', pin: undefined, timeout: 180000});
  expect(measures['boot/phone/pine-hollow/return']).toMatchObject({value: 180000, contentKey: 'pine-hollow@unpinned'});
  expect(measures['boot/phone/pine-hollow/return']?.value).toBeGreaterThan(capFor(caps, 'boot/phone/pine-hollow/return')?.hard ?? 0);
});
