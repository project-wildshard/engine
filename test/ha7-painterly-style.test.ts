// HOST-AUDIT HA7 (`look.painterly`, G5): a painterly shard may name no `look.painterly` page row; its light is then the
// `look/look` style's `painterly` lighting preset (format 0.110's `ha7-look-style` writes the row's shade and rim
// there). On every pinned product with the row, the plan with the row taken out and the style the repair writes must
// install the painterly light the row did: the same uniforms after the page's first update, and the same painted sun.
// oxlint-disable-next-line import/no-nodejs-modules -- The proof reads each pinned product's sections.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Color, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { FORMAT_MIGRATIONS } from '@wildshard/format/formatMigrations';
import { parseClientPlan, type ClientFeatureRow } from '@wildshard/format/clientPlan';
import type { LookStyle } from '@wildshard/format/lookStyle';
import { painterlyUniforms } from '@wildshard/engine/world/painterly';
import { admitClientPlan, CLIENT_FEATURES } from '../src/client/game/shardfile/clientPlan';
import type { ShardContext } from '../src/client/game/shard/context';
import { createShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { emptyShardfile } from '../src/shared/host/author';
import { builtFolder } from '../src/test/game/builtFolder';

interface PinRow { readonly slug: string }
type Lighting = NonNullable<LookStyle['lighting']>;
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const KEYS = Object.keys(painterlyUniforms) as (keyof typeof painterlyUniforms)[];
type Snapshot = Record<string, number | readonly number[]>;
const snapshot = (): Snapshot => Object.fromEntries(KEYS.map(key => {
  const value: unknown = painterlyUniforms[key].value;
  return [key, typeof value === 'number' ? value : (value as Color | Vector3).toArray()];
}));
const restore = (from: Snapshot): void => {
  for (const key of KEYS) {
    const at = from[key], uniform = painterlyUniforms[key] as { value: unknown };
    if (typeof at === 'number') uniform.value = at; else (uniform.value as Color | Vector3).fromArray(at as number[]);
  }
};

/** Install a plan's painterly row as the page does (a world with a sky, its update run once) and read the uniforms. */
function drawn(row: ClientFeatureRow, start: Snapshot): Snapshot {
  restore(start);
  const systems: { readonly run: (dt: number) => void }[] = [];
  const sky = { csm: { lights: [{ color: new Color(1, 0.9, 0.8), intensity: 2.5 }] }, sunDir: new Vector3(0.3, 0.8, 0.2) };
  const ctx = { game: { runtime: { world: { sky } } }, system: (system: { readonly run: (dt: number) => void }) => { systems.push(system); } } as unknown as ShardContext;
  void CLIENT_FEATURES['look.painterly'].install(ctx, row as never, undefined as never);
  expect(systems).toHaveLength(1);
  for (const system of systems) system.run(1 / 30);
  return snapshot();
}

/** A product with an empty shard and this look style and plan. */
function product(lighting: Lighting | undefined): Parameters<typeof admitClientPlan>[1] {
  const shardfile = emptyShardfile({ slug: 'orchard', name: 'Orchard', author: 'Test', revision: 1, seed: 1 });
  const look = lighting === undefined ? shardfile.look : { ...shardfile.look, style: { lighting } as LookStyle };
  return createShardFolder({ slug: 'orchard', revision: 1, shardfile: { ...shardfile, look }, sections: new Map(), files: new Map(),
    read: () => Promise.reject(new Error('no file read')) });
}
const painterlyRows = (features: readonly { readonly kind: string }[]): readonly ClientFeatureRow[] =>
  features.filter(row => row.kind === 'look.painterly') as readonly ClientFeatureRow[];

/** The pinned painterly plans, each with the style the format's repair writes and the plan with the row taken out. */
function switched(): readonly { readonly slug: string; readonly row: ClientFeatureRow; readonly lighting: Lighting; readonly bare: readonly unknown[] }[] {
  const pins = (read('test/pins/shardfiles.json') as { shards: readonly PinRow[] }).shards;
  const step = FORMAT_MIGRATIONS.find(row => row.id === 'ha7-look-style');
  if (step === undefined) throw new Error('the pinned format has no ha7-look-style step');
  return pins.flatMap(pin => {
    const folder = builtFolder(pin.slug), file = join(folder, 'sections/client/plan.json');
    if (!existsSync(file)) return [];
    const plan = parseClientPlan(read(file));
    const row = painterlyRows(plan.features)[0];
    if (row === undefined) return [];
    const sections = new Map<string, unknown>([['client/plan', structuredClone(read(file))], ['look/look', read(join(folder, 'sections/look/look.json'))]]);
    const shard = { index: read(join(folder, 'shard.json')) as Record<string, unknown>, sections, mounts: new Map<string, unknown>() };
    if (step.repairs?.(shard) !== true) throw new Error(`${pin.slug}: ha7-look-style repairs nothing`);
    step.apply(shard);
    const lighting = (sections.get('look/look') as { look: { style?: LookStyle } }).look.style?.lighting;
    if (lighting === undefined) throw new Error(`${pin.slug}: the repair wrote no lighting`);
    return [{ slug: pin.slug, row, lighting, bare: plan.features.filter(feature => feature.kind !== 'look.painterly') }];
  });
}

test('a painterly plan with no page row installs the light the row did from the style preset (HA7)', () => {
  const looks = switched(), start = snapshot();
  expect(looks.length, 'pins with a look.painterly row').toBeGreaterThan(0);
  for (const { slug, row, lighting } of looks) {
    expect(lighting, slug).toMatchObject({ preset: 'painterly' });
    const admitted = painterlyRows(admitClientPlan({ version: 1, features: [] }, product(lighting)).features);
    expect(admitted, `${slug}: the style installs one painterly feature`).toHaveLength(1);
    const style = admitted[0];
    if (style === undefined) throw new Error('unreachable');
    expect(drawn(style, start), slug).toEqual(drawn(row, start));
  }
  restore(start);
});

test('the page row still wins, and no style or another preset installs no painterly light (HA7)', () => {
  const row = { kind: 'look.painterly', shadeTint: [0.1, 0.2, 0.3], rimColor: [1, 1, 1], wind: { x: 1, z: 0, strength: 1 } } as const;
  const both = painterlyRows(admitClientPlan({ version: 1, features: [row] }, product({ preset: 'painterly', params: { shade: [0, 0, 0] } })).features);
  expect(both).toEqual([row]);
  expect(painterlyRows(admitClientPlan({ version: 1, features: [] }, product(undefined)).features)).toEqual([]);
  expect(painterlyRows(admitClientPlan({ version: 1, features: [] }, product({ preset: 'toon' })).features)).toEqual([]);
  expect(() => admitClientPlan({ version: 1, features: [] }, product({ preset: 'painterly', params: { warm: 0.4 } })))
    .toThrow(/painterly preset param warm/u);
});
