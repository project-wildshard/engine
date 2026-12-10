import { expect, test } from 'vitest';
import type { ToonLightingRow } from '@wildshard/format/toonLighting';
import { coverLighting } from '../src/client/game/looks/streamedCover';
import { ownOrShardToonLighting, shardToonLighting, STYLE_TOON_LIGHTING, styleToonLighting, toonLighting, toonLightingRow,
  type ToonLightingSource } from '../src/client/game/looks/toonLighting';

// HOST-AUDIT HA7 (format 0.110): a toon look may leave its lighting to the `look/look` style's toon preset, and the held
// arms and a streamed cover theirs to the look's. A row naming its own reads it; one naming none reads the preset under
// the engine's id; a look with neither is refused by name. Both shapes light the same uniforms.
const OWN: ToonLightingRow = { id: 'fixture.day-light', initial: { uToonLift: [0.07, 0.035, 0.2], uToonRim: [1.3, 0.95, 0.6], uCloudShadow: 0.6,
  uToonNight: 0, uSeaLevel: -10000, uCloudTime: 0 } };
const PRESET = { preset: 'toon' as const, params: { lift: [0.07, 0.035, 0.2], rim: [1.3, 0.95, 0.6], cloudShadow: 0.6, night: 0 } as Record<string, number | [number, number, number]> };

/** A product with a toon look naming `own` (or none) and a look style of `style` (or none). */
function product(own: ToonLightingRow | undefined, style: typeof PRESET | undefined): ToonLightingSource {
  const toon = own === undefined ? {} : { lighting: own };
  return { has: (name: string) => name === 'look/toon', section: () => toon, shardfile: { look: style === undefined ? {} : { style: { lighting: style } } } } as unknown as ToonLightingSource;
}
const values = (row: ToonLightingRow): unknown => {
  const u = toonLighting(row);
  return [u.uToonLift.value.toArray(), u.uToonRim.value.toArray(), u.uCloudShadow.value, u.uToonNight.value, u.uSeaLevel.value, u.uCloudTime.value];
};

test('HA7: a toon look names its own lighting, else the style\'s toon preset; neither is refused', () => {
  expect(toonLightingRow(OWN, PRESET)).toBe(OWN);
  const style = toonLightingRow(undefined, PRESET);
  expect(style).toEqual({ ...OWN, id: STYLE_TOON_LIGHTING });
  expect(() => toonLightingRow(undefined, undefined)).toThrow('look/toon names no lighting');
  expect(() => toonLightingRow(undefined, { preset: 'painted' })).toThrow('look/look style.lighting is not the toon preset');
  // a preset without params lights nothing, over no sea
  expect(styleToonLighting({ preset: 'toon' })?.initial).toEqual({ uToonLift: [0, 0, 0], uToonRim: [0, 0, 0], uCloudShadow: 0, uToonNight: 0, uSeaLevel: -10000, uCloudTime: 0 });
});

test('HA7: the look, sky, held arms, streamed cover and world updates read one lighting in either shape', () => {
  const named = product(OWN, undefined), styled = product(undefined, PRESET);
  // the look and its sky (toonLightingRow over look/toon's row), world updates (shardToonLighting)
  expect(shardToonLighting(named)).toBe(OWN);
  expect(shardToonLighting(styled).id).toBe(STYLE_TOON_LIGHTING);
  // the held arms: while the look names its own, theirs, else the look's; once the look's is the style's, the style's
  const other: ToonLightingRow = { ...OWN, id: 'fixture.arms-light' };
  expect(ownOrShardToonLighting(undefined, named)).toBe(OWN);
  expect(ownOrShardToonLighting(other, named)).toBe(other);
  expect(ownOrShardToonLighting(OWN, styled).id).toBe(STYLE_TOON_LIGHTING);
  expect(ownOrShardToonLighting(undefined, styled).id).toBe(STYLE_TOON_LIGHTING);
  // with no toon look light at all, the arms' own
  expect(ownOrShardToonLighting(OWN, product(undefined, undefined))).toBe(OWN);
  // the streamed cover: its row's id, else the look's
  expect(coverLighting(OWN.id, undefined)).toBe(OWN.id);
  expect(coverLighting(undefined, () => shardToonLighting(styled).id)).toBe(STYLE_TOON_LIGHTING);
  expect(() => coverLighting(undefined, undefined)).toThrow('names no lighting');
  // every uniform the readers share is equal between the two shapes
  expect(values(shardToonLighting(styled))).toEqual(values(shardToonLighting(named)));
  expect(toonLighting(shardToonLighting(styled))).toBe(toonLighting(ownOrShardToonLighting(undefined, styled)));
});
