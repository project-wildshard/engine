import { expect, test } from 'vitest';
import { forestHearthParams } from './forestPage';

// HOST-AUDIT HA12 (cabin life, `hearth`): a page whose hearth look reads the graph inputs names no hearth params, and the
// page then writes none each frame; a page that names them keeps its writes.
const named = { hearth: 'pine-hearth-smoke', sunParam: 'sunColour', lampsParam: 'lamps', shadeParam: 'shade', nightShade: 0.8 };

test('a page naming its hearth params keeps its per-frame writes', () => {
  expect(forestHearthParams({ id: 'b', ...named })).toEqual(named);
});

test('a page naming none writes none', () => {
  expect(forestHearthParams({ id: 'b' })).toBe(null);
});
