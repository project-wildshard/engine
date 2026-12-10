import { expect, test } from 'vitest';
import type { ToonLightingRow } from '@wildshard/format/toonLighting';
import { coverLighting } from '../src/client/game/looks/streamedCover';
import { coverToonLighting, ownOrShardToonLighting, shardToonLighting, STYLE_TOON_LIGHTING, styleToonLighting, toonLighting, toonLightingOf,
  toonLightingRow, type ToonLightingSource } from '../src/client/game/looks/toonLighting';

// HOST-AUDIT HA7 (format 0.110): a toon look may leave its lighting to the `look/look` style's toon preset, and the held
// arms and a streamed cover theirs to the look's. A row naming its own reads it; one naming none reads the preset under
// the engine's id for that shard; a look with neither is refused by name. Both shapes light the same uniforms.
const OWN: ToonLightingRow = { id: 'fixture.day-light', initial: { uToonLift: [0.07, 0.035, 0.2], uToonRim: [1.3, 0.95, 0.6], uCloudShadow: 0.6,
  uToonNight: 0, uSeaLevel: -10000, uCloudTime: 0 } };
const PRESET = { preset: 'toon' as const, params: { lift: [0.07, 0.035, 0.2], rim: [1.3, 0.95, 0.6], cloudShadow: 0.6, night: 0 } as Record<string, number | [number, number, number]> };
const STYLED = `${STYLE_TOON_LIGHTING}:fixture`;

/** A product `slug` with a toon look naming `own` (or none, or no toon look at all) and a look style of `style`. */
function product(own: ToonLightingRow | undefined | null, style: typeof PRESET | undefined, slug = 'fixture'): ToonLightingSource {
  const toon = own === undefined || own === null ? {} : { lighting: own };
  return { slug, has: (name: string) => name === 'look/toon' && own !== null, section: () => toon,
    shardfile: { look: style === undefined ? {} : { style: { lighting: style } } } } as unknown as ToonLightingSource;
}
const values = (row: ToonLightingRow): unknown => {
  const u = toonLighting(row);
  return [u.uToonLift.value.toArray(), u.uToonRim.value.toArray(), u.uCloudShadow.value, u.uToonNight.value, u.uSeaLevel.value, u.uCloudTime.value];
};

test('HA7: a toon look names its own lighting, else the style\'s toon preset; neither is refused', () => {
  expect(toonLightingRow(OWN, PRESET, 'fixture')).toBe(OWN);
  expect(toonLightingRow(undefined, PRESET, 'fixture')).toEqual({ ...OWN, id: STYLED });
  expect(() => toonLightingRow(undefined, undefined, 'fixture')).toThrow('look/toon names no lighting');
  expect(() => toonLightingRow(undefined, { preset: 'painted' }, 'fixture')).toThrow('look/look style.lighting is not the toon preset');
  // a preset without params lights nothing, over no sea
  expect(styleToonLighting({ preset: 'toon' }, 'fixture')?.initial).toEqual({ uToonLift: [0, 0, 0], uToonRim: [0, 0, 0], uCloudShadow: 0, uToonNight: 0, uSeaLevel: -10000, uCloudTime: 0 });
});

test('HA7: the look, sky, held arms, streamed cover and world updates read one lighting in either shape', () => {
  const named = product(OWN, undefined), styled = product(undefined, PRESET);
  // the look and its sky (toonLightingRow over look/toon's row), world updates (shardToonLighting)
  expect(shardToonLighting(named)).toBe(OWN);
  expect(shardToonLighting(styled).id).toBe(STYLED);
  // the held arms: while the look names its own, theirs, else the look's; once the look's is the style's, the style's
  const other: ToonLightingRow = { ...OWN, id: 'fixture.arms-light' };
  expect(ownOrShardToonLighting(undefined, named)).toBe(OWN);
  expect(ownOrShardToonLighting(other, named)).toBe(other);
  expect(ownOrShardToonLighting(OWN, styled).id).toBe(STYLED);
  expect(ownOrShardToonLighting(undefined, styled).id).toBe(STYLED);
  // with no toon look light at all, the arms' own
  expect(ownOrShardToonLighting(OWN, product(undefined, undefined))).toBe(OWN);
  // the streamed cover: as the arms
  expect(coverToonLighting(undefined, named)).toBe(OWN.id);
  expect(coverToonLighting(other.id, named)).toBe(other.id);
  expect(coverToonLighting(OWN.id, styled)).toBe(STYLED);
  expect(coverToonLighting(undefined, styled)).toBe(STYLED);
  expect(coverLighting(OWN.id, undefined)).toBe(OWN.id);
  expect(() => coverLighting(undefined, undefined)).toThrow('names no lighting');
  // every uniform the readers share is equal between the two shapes
  expect(values(shardToonLighting(styled))).toEqual(values(shardToonLighting(named)));
  expect(toonLighting(shardToonLighting(styled))).toBe(toonLighting(ownOrShardToonLighting(undefined, styled)));
});

test('HA7: a cover in a shard whose look admitted nothing finds the preset; two shards keep two states', () => {
  const bare = product(null, PRESET, 'fixture-bare');
  const id = coverToonLighting(undefined, bare);
  expect(id).toBe(`${STYLE_TOON_LIGHTING}:fixture-bare`);
  expect(toonLightingOf(id).uCloudShadow.value).toBe(0.6);
  const first = toonLighting(shardToonLighting(product(undefined, PRESET, 'fixture-one')));
  first.uCloudTime.value = 10;
  const second = toonLighting(shardToonLighting(product(undefined, { preset: 'toon', params: { cloudShadow: 0.2 } }, 'fixture-two')));
  expect(second).not.toBe(first);
  expect([second.uCloudShadow.value, second.uCloudTime.value]).toEqual([0.2, 0]);
});

test('HA7: an authored row taking a preset id is refused by name', () => {
  const taken: ToonLightingRow = { ...OWN, id: `${STYLE_TOON_LIGHTING}:fixture` };
  expect(() => ownOrShardToonLighting(taken, product(OWN, undefined))).toThrow('takes an id the engine keeps for style presets');
  expect(() => coverToonLighting(taken.id, product(undefined, PRESET))).toThrow('takes an id the engine keeps for style presets');
  expect(() => shardToonLighting(product(taken, undefined))).toThrow('takes an id the engine keeps for style presets');
});
