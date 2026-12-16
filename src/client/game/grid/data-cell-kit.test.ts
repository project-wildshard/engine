// @vitest-environment node
// TEMPLATE-E2E TC-E1b: a grid data cell's declared items are in hand while the feet stand in it. Brasscap's lever held bare hands
// on the grid (G68), since a data cell had no client to build its items; leaving the cell gives the road's bare hands back.
// oxlint-disable-next-line import/no-nodejs-modules -- The fixture is the author's rows on disk.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parse } from 'valibot';
import { Group, PerspectiveCamera, Vector3 } from 'three';
import { Scope } from '@wildshard/engine/app/scope';
import { EquipmentService } from '@wildshard/engine/combat/EquipmentService';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { ModesSchema } from '@wildshard/format/modes';
import { EmptyEquipment } from '../shardfile/emptyEquipment';
import { copyPrompts } from './copyPrompts';
import { EnteredEquipment } from './enteredEquipment';
import { enterDataCellKit, holdsItems } from './dataCellKit';
import type { RegionalRuntimePage } from './regionalRuntime';

interface LeverFixture {
  readonly context: Shardfile['items']['contexts'][number]; readonly row: Shardfile['items']['rows'][number];
  readonly interaction: Shardfile['targets']['interactions'][number]; readonly itemActions: NonNullable<Shardfile['targets']['itemActions']>;
}
const fixture = JSON.parse(readFileSync('test/fixtures/declared-lever/rows.json', 'utf8')) as LeverFixture;
const source = { identity: { slug: 'blender-template', seed: 1 }, runtime: null,
  items: { version: 1, contexts: [fixture.context], rows: [fixture.row], loadout: { primary: fixture.row.id, secondary: null, tools: [] } },
  targets: { interactions: [fixture.interaction], itemActions: fixture.itemActions } } as unknown as Shardfile;

function page(scope: Scope): { page: RegionalRuntimePage; controls: EnteredEquipment; viewmodel: Group; equips: string[]; systems: { id: string; run: (dt: number, t: number) => void }[]; binds: Map<string, number>; registered: string[] } {
  const binds = new Map<string, number>(), registered: string[] = [], systems: { id: string; run: (dt: number, t: number) => void }[] = [];
  const input = { bind: (action: string) => { binds.set(action, (binds.get(action) ?? 0) + 1); }, held: () => false, register: (context: { id: string }) => { registered.push(context.id); }, has: () => true, bindings: { describe: () => undefined } };
  const road = new EquipmentService(new EmptyEquipment(), { scope }), equips: string[] = [];
  // the server's wire, as the worker client binds it on the page's controls
  road.bindWire({ equip: (row: string) => { equips.push(row); } } as unknown as Parameters<EquipmentService['bindWire']>[0]);
  const controls = new EnteredEquipment(road);
  const viewmodel = new Group();
  const app = { input, events: undefined, equipmentHost: { viewmodel }, combat: { targets: () => [] }, effects: null, player: null, state: 'play', get equipment() { return controls.service; },
    addContentSystem: (spec: { id: string; run: (dt: number, t: number) => void }, owner: Scope) => { systems.push(spec); owner.onDispose(() => { systems.splice(systems.indexOf(spec), 1); }); } };
  const camera = new PerspectiveCamera();
  return { controls, systems, viewmodel, equips, binds, registered, page: { equipment: controls, world: { game: { camera }, player: { position: new Vector3() } }, play: {}, context: { app } } as unknown as RegionalRuntimePage };
}

test('a data copy with declared items holds them while entered, and the road\'s bare hands come back on leaving', async () => {
  expect(holdsItems(source)).toBe(true);
  const scope = new Scope('data-cell-kit'), { page: lent, controls, systems, viewmodel, equips } = page(scope), entry = scope.child('entry');
  const kit = await enterDataCellKit(source, new Map(), lent, entry);
  expect(kit).not.toBeNull();
  // the page's controls now read the copy's kit: its declared lever, its one weapon
  expect(controls.service.current.row.id).toBe(fixture.row.id);
  expect(controls.service.available.map((weapon) => weapon.row.id)).toEqual([fixture.row.id]);
  expect(systems.map((system) => system.id)).toEqual(['grid.data-cell-kit']);
  expect(viewmodel.children).toHaveLength(1); // the lever's model, in hand
  expect(equips.at(-1)).toBe(fixture.row.id); // the server hears the lever is held
  entry.dispose();
  expect(viewmodel.children).toHaveLength(0);
  expect(equips.at(-1)).toBe('weapon.empty'); // and bare hands again on leaving
  expect(controls.service.current.row.id).toBe('weapon.empty');
  expect(systems).toHaveLength(0);
  scope.dispose();
});

test('a copy with no declared items keeps bare hands, and its rack prompt is offered', async () => {
  const bare = { ...source, items: { ...source.items, rows: [], loadout: { primary: null, secondary: null, tools: [] } } } as unknown as Shardfile;
  expect(holdsItems(bare)).toBe(false);
  const scope = new Scope('data-cell-bare'), { page: lent, controls } = page(scope);
  expect(await enterDataCellKit(bare, new Map(), lent, scope.child('entry'))).toBeNull();
  expect(controls.service.current.row.id).toBe('weapon.empty');
  // the rack's prompt names an item scene: the server runs it on the held lever, so the copy offers it
  expect(copyPrompts(source).map((prompt) => prompt.wireId)).toEqual([fixture.interaction.id]);
  scope.dispose();
});

// A native tool (`action: null`, a shard family) is a runtime's family and controller. A data cell has no runtime, so its kit
// refused one outright: a staging grid look at a shard whose items carry its grapple's tool row logged `declared kit refused`
// and held nothing. The cell's declared grapple claw is that tool; the kit leaves the row to it and holds the rest.
const grappleLooks = (JSON.parse(readFileSync('test/fixtures/engine-lift/grapple.json', 'utf8')) as { cues: unknown; looks: unknown });
const CLAW = 'tool.quarry.claw';
const clawRow = { id: CLAW, kind: 'tool', family: 'blender-template.claw', hook: null, action: null, fuelSeconds: 1, intensity: 0,
  ui: { name: 'Claw', icon: 'grapple', swapIcon: '<path d="M4 20 20 4"/>', blurb: 'Lock a hook, then jump' }, view: { recipe: 'blender-template.claw', colour: '#ffffff', position: [0, 0, 0], rotation: [0, 0, 0] } };
const grappleMode = { id: 'quarry.claw', minRange: 2.5, maxRange: 38, zipSpeed: 14, fireTime: 0.27, biteTime: 0.1, reelTime: 0.48, windowX: 0.52, windowY: 0.68,
  hooks: [{ x: -4, y: 2, z: 0 }, { x: 6, y: 3, z: -2 }],
  profile: { course: { name: 'Quarry', clearance: { axis: 'x', plane: 0, min: -4, max: 4, base: 0, top: 2, ceiling: 8, owners: ['quarry.rail'] } },
    cues: grappleLooks.cues, looks: grappleLooks.looks, fact: { name: 'quarry.crossed', entity: 'quarry.pit', source: 'quarry.crossing' },
    headless: { step: 'quarry.claw', lock: 'quarry.lock', aim: 'quarry.pitch', eye: 1.68, aspect: 1, portraitFov: 70 } } };
const nativeItems = { ...source.items, rows: [fixture.row, clawRow], loadout: { ...source.items.loadout, tools: [CLAW] } };
const clawed = { ...source, items: nativeItems, modes: parse(ModesSchema, { grapple: [grappleMode] }) } as unknown as Shardfile;

// The claw itself (`installDataCellGrapple`, given the cell's product) is declared-grapple-page.test.ts's: it adds the tool once.
test('a data cell whose items hold its grapple\'s native tool holds its kit, and leaves the tool to the claw', async () => {
  // two cells, each its own page: neither registers or binds anything for the claw's row, so no context collides
  for (const cell of ['cell.a', 'cell.b']) {
    const scope = new Scope(cell), { page: lent, controls, binds, registered } = page(scope), entry = scope.child('entry');
    const held: string[][] = [];
    const kit = await enterDataCellKit(clawed, new Map(), lent, entry, () => true, runtimes => { held.push([...runtimes.keys()]); });
    expect(kit).not.toBeNull();
    expect(controls.service.current.row.id).toBe(fixture.row.id);
    expect(kit?.has(CLAW)).toBe(false); // the items built no tool for the row: the claw adds it
    expect(held).toEqual([[fixture.row.id]]); // and no item runtime steps for it
    expect(registered).toEqual([fixture.context.id]);
    expect([...binds.keys()].filter(action => action.includes('claw'))).toEqual([]);
    entry.dispose(); scope.dispose();
  }
});

test('a data cell still refuses a native tool no declared grapple claims', async () => {
  const bare = { ...source, items: nativeItems } as unknown as Shardfile;
  const scope = new Scope('data-cell-native'), { page: lent, controls } = page(scope);
  await expect(enterDataCellKit(bare, new Map(), lent, scope.child('entry'))).rejects.toThrow('Native tools require runtime-owned items');
  expect(controls.service.current.row.id).toBe('weapon.empty');
  scope.dispose();
});
