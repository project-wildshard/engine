// HOST-AUDIT HA7 (`look/toon`, G5, lane ha7-5): a toon section's rest (fog, shadow rig, ground, sky dome and puffs) has
// generic homes on `look/look`: `look.style.fog`, `look.style.shadows`, `look.ground` and `look.backdrop` (format 0.118;
// `ha7-toon` fills them). On every pinned product with a toon look, the product with the rows and no section must draw
// what the product with the section drew: the same generated shader text for every graph the look names, the same
// drawn inputs (the ramp fog, the shadow rig, the ground's files and materials, the sky the backdrop builds from), and
// the same server day.
// oxlint-disable-next-line import/no-nodejs-modules -- The proof reads each pinned product's files.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { FORMAT_MIGRATIONS } from '@wildshard/format/formatMigrations';
import { parseToonLook } from '@wildshard/format/toonLook';
import { compileClassicGraph } from '../src/client/engine/render/graph/glslMaterial';
import { ToonLook } from '../src/client/engine/render/families/toon';
import { drawnToonLook } from '../src/client/game/looks/toonLook';
import { toonSkyDay } from '../src/shared/game/looks/daySkyInput';
import { hasToonLook, toonLookRow, type ToonLookProduct } from '../src/shared/game/looks/toonLookSource';
import { builtFolder } from '../src/test/game/builtFolder';
import { FROZEN_TOON, frozenToon } from './fixtures/frozenToon';

interface PinRow { readonly slug: string }
type Json = Record<string, unknown>;
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const REPAIRS = ['ha6-day-sky', 'ha6-sky-leftovers', 'ha7-look-style'];

/** A product over these sections and the look they hold. */
function productOf(slug: string, sections: ReadonlyMap<string, unknown>): ToonLookProduct & { readonly slug: string } {
  const look = (sections.get('look/look') as { look: Json }).look;
  return { slug, has: (name: string) => sections.has(name), section: ((name: string) => sections.get(name)) as ToonLookProduct['section'], shardfile: { look } };
}

/** Every pinned toon look: the product with the section (after the day and style repairs) and with the rows alone. */
function pinned(): readonly { readonly slug: string; readonly folder: string; readonly before: ReturnType<typeof productOf>; readonly after: ReturnType<typeof productOf> }[] {
  const pins = (read('test/pins/shardfiles.json') as { shards: readonly PinRow[] }).shards;
  const step = FORMAT_MIGRATIONS.find(row => row.id === 'ha7-toon');
  if (step === undefined) throw new Error('the pinned format has no ha7-toon step');
  // Driftwood r28 ships its toon look as rows: the section they join back into, beside a look without them, is the toon
  // subject (test/fixtures/frozenToon.ts)
  const frozen = frozenToon();
  const subjects = [...pins.flatMap(pin => {
    const folder = builtFolder(pin.slug), file = join(folder, 'sections/look/toon.json');
    return existsSync(file) ? [{ slug: pin.slug, folder, look: read(join(folder, 'sections/look/look.json')), toon: read(file), days: read(join(folder, 'sections/world/days.json')) }] : [];
  }), { slug: FROZEN_TOON, folder: frozen.folder, look: frozen.look, toon: frozen.bare, days: frozen.days }];
  return subjects.map(({ slug, folder, look, toon, days }) => {
    const sections = new Map<string, unknown>([['look/look', structuredClone(look)], ['look/toon', structuredClone(toon)], ['world/days', structuredClone(days)]]);
    const shard = { index: read(join(folder, 'shard.json')) as Json, sections, mounts: new Map<string, unknown>() };
    for (const id of REPAIRS) { const repair = FORMAT_MIGRATIONS.find(row => row.id === id); if (repair?.repairs?.(shard) === true) repair.apply(shard); }
    const before = productOf(slug, new Map(structuredClone([...sections])));
    if (step.repairs?.(shard) !== true) throw new Error(`${slug}: ha7-toon repairs nothing`);
    step.apply(shard);
    sections.delete('look/toon');
    return { slug, folder, before, after: productOf(slug, sections) };
  });
}

/** The graph ids a toon look draws: its ground, slab, kit variants, dome and cumulus. */
function graphIds(product: ToonLookProduct): readonly string[] {
  const row = toonLookRow(product);
  return [row.ground.materials.ground, row.ground.materials.slab, ...Object.values(row.ground.kit), row.sky.dome.look, row.sky.clouds.look];
}

/** Each named graph's generated shader text and uniform names, compiled as the look's materials are (its toon look). */
function shaders(folder: string, product: ToonLookProduct): Record<string, unknown> {
  const look = product.shardfile.look as { materials: Record<string, { file?: string; graph?: unknown }>; familyLooks: { toon?: ConstructorParameters<typeof ToonLook>[0] } };
  return Object.fromEntries(graphIds(product).map(id => {
    const entry = look.materials[id];
    if (entry === undefined) throw new Error(`no look material ${id}`);
    const graph = entry.file === undefined ? entry.graph : read(join(folder, 'blobs/json', `${entry.file}.json`));
    const { material } = compileClassicGraph(graph, { toon: new ToonLook(look.familyLooks.toon ?? {}) });
    return [id, { vertex: material.vertexShader, fragment: material.fragmentShader, uniforms: Object.keys(material.uniforms).sort() }];
  }));
}

test('the look rows draw the toon look the section drew: same shader text and drawn inputs (HA7)', () => {
  const pins = pinned();
  expect(pins.length, 'pins with a toon look').toBeGreaterThan(0);
  for (const { slug, folder, before, after } of pins) {
    expect(hasToonLook(after), slug).toBe(true);
    const was = toonLookRow(before), now = toonLookRow(after);
    // the rows' look takes the rows' id, not the section's (the joined section already has the rows' id)
    if (slug !== FROZEN_TOON) expect(now.id, slug).not.toBe(was.id);
    expect(drawnToonLook(after, now), slug).toEqual(drawnToonLook(before, was));
    expect(JSON.stringify(drawnToonLook(after, now)), slug).toBe(JSON.stringify(drawnToonLook(before, was)));
    const text = shaders(folder, before);
    expect(Object.keys(text).length, slug).toBeGreaterThan(4);
    expect(shaders(folder, after), slug).toEqual(text);
  }
});

test('the server reads the backdrop\'s sky when there is no section, and runs the same day (HA7)', () => {
  for (const { slug, before, after } of pinned()) {
    const days = (after.section('world/days') as { rows: { days: readonly unknown[] } }).rows.days[0];
    const { day: _day, cycleSeconds: _cycle, ...bare } = toonLookRow(before).sky;
    expect(toonLookRow(after).sky, slug).toEqual(parseToonLook({ ...toonLookRow(before), sky: bare }).sky);
    expect(toonSkyDay(toonLookRow(after).sky, days as never), slug).toEqual(toonSkyDay(parseToonLook({ ...toonLookRow(before), sky: bare }).sky, days as never));
  }
});

test('a product with neither rows nor a section draws no toon look (HA7)', () => {
  const sections = new Map<string, unknown>([['look/look', { look: { style: { lighting: { preset: 'toon' } } } }]]);
  const product = productOf('none', sections);
  expect(hasToonLook(product)).toBe(false);
  expect(() => toonLookRow(product)).toThrow(/look\/look rows/u);
});
