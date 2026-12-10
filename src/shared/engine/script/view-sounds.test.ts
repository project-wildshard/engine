import { expect, test } from 'vitest';
import { VIEW_SOUND_OP, viewSoundAdmits, viewSounds } from './viewProgram';

// HOST-AUDIT HA16 (format 0.104): a program's `sounds` row and its view sound records, read off the rows
test('a sounds row reads its cues and capacity, or none', () => {
  expect(VIEW_SOUND_OP).toBe(103);
  expect(viewSounds({})).toBeNull();
  expect(viewSounds({ sounds: { cues: ['cut-a', 'cut-b'], capacity: 4 } })).toEqual({ cues: ['cut-a', 'cut-b'], capacity: 4 });
  for (const bad of [{ cues: [], capacity: 1 }, { cues: ['a', 'a'], capacity: 1 }, { cues: ['a'], capacity: 0 }, { cues: ['a'], capacity: 17 },
    { cues: Array.from({ length: 33 }, (_, i) => `c${String(i)}`), capacity: 1 }, { cues: [''], capacity: 1 }, null])
    expect(() => viewSounds({ sounds: bad })).toThrow('Invalid view sounds');
});

test('a record names a declared cue, a gain 0..4, placed at a point or unplaced at zero, its last operand zero', () => {
  expect(viewSoundAdmits(2, 1, [4, 5, 6, 0.8, 1, 0])).toBe(true);
  expect(viewSoundAdmits(2, 0, [0, 0, 0, 4, 0, 0])).toBe(true);
  expect(viewSoundAdmits(2, 2, [0, 0, 0, 1, 0, 0])).toBe(false);
  expect(viewSoundAdmits(2, 0, [0, 0, 0, 4.01, 0, 0])).toBe(false);
  expect(viewSoundAdmits(2, 0, [0, 0, 0, -0.1, 0, 0])).toBe(false);
  expect(viewSoundAdmits(2, 0, [1, 0, 0, 1, 0, 0])).toBe(false);
  expect(viewSoundAdmits(2, 0, [0, 0, 0, 1, 0.5, 0])).toBe(false);
  expect(viewSoundAdmits(2, 0, [0, 0, 0, 1, 1, 1])).toBe(false);
});
