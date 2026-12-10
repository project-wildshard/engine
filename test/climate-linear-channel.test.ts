import { expect, test } from 'vitest';
import { climateChannelField, climateLinear } from '../src/shared/game/weather/climate';
import { easeField } from '../src/shared/engine/world/easedFields';
import { FIXED_STEP } from '../src/shared/engine/core/fixedStep';

// HOST-AUDIT HA9: a linear channel eases as the old eased field did, step for step, so a field moved onto the one weather
// keeps its beat (the Dunes and Glowfen beats were proved tick for tick in a room, lane w2-generic's journal)
test('a linear climate step is the eased field step, toward and past nothing', () => {
  for (const rate of [0.02, 0.15, 1.5]) {
    let climate = 0.2, field = 0.2;
    for (let tick = 0; tick < 2000; tick++) {
      const target = tick < 900 ? 1 : 0.5;
      climate = climateLinear(climate, target, rate * FIXED_STEP);
      field = easeField(field, target, FIXED_STEP, { rate });
      expect(climate).toBe(field);
    }
  }
});

test('a channel names the declared field it writes, read loosely from a newer format', () => {
  expect(climateChannelField({ id: 'glowfen-glow', field: 'glowfen.glow' })).toBe('glowfen.glow');
  expect(climateChannelField({ id: 'dusk' })).toBeUndefined();
  expect(climateChannelField({ id: 'dusk', field: 3 })).toBeUndefined();
});
