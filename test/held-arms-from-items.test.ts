// HOST-AUDIT HA14 (G7): the held arms from `combat/items` `arms` and the rows' `held` documents, in place of the one-zone
// `held/slots.json`. The pinned arsenal (a blade with its passes, a bow, a polearm and a firearm) is rewritten as arms over
// item rows whose held documents carry the same bytes under `items/held/<class>/`; the world that reads the arms runs tick
// for tick with the one that reads the file, keys its save on the same slot ids, and restores the file world's save.
// oxlint-disable-next-line import/no-nodejs-modules -- The native proof reads the shipped product bytes and physics module.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseHeldSlots, type HeldSlotsRows } from '@wildshard/format/heldArms';
import type { ItemArms } from '@wildshard/format/itemArms';
import { armsSlots, readHeldSlots, type ArmsItems } from '../src/shared/game/shardfile/armsSlots';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { serializeSimSnapshot, snapshotSimHost, snapshotSimHostBytes } from '../src/shared/engine/sim/snapshot';
import type { HeadlessCommand } from '../src/shared/host/tickProtocol';
import { canonicalSimDigest } from '../src/test/engine/simState';
import { leadPlayer } from '../src/shared/engine/sim/leadPlayer';
import { NearColliders } from '../src/shared/engine/physics/nearColliders';
import { builtFolder } from '../src/test/game/builtFolder';

const SLOTS_FILE = 'held/slots.json';

/** The held document a slot's file moves to: `items/held/<class>/<name>`. */
const heldPath = (kind: string, file: string): string => `items/held/${kind === 'tool' ? 'grapple' : kind}/${file.split('/').at(-1) ?? file}`;
const slotFile = (row: HeldSlotsRows['slots'][number]): string =>
  row.kind === 'blade' ? (row.source.kind === 'passes' ? row.source.file : '') : row.kind === 'tool' ? row.source : row.file;

/** The slots document rewritten as arms, the held document each item row names, and where each moved from. */
function asArms(slots: HeldSlotsRows): { arms: ItemArms; held: Map<string, string>; moved: Map<string, string> } {
  const held = new Map<string, string>(), moved = new Map<string, string>();
  for (const row of slots.slots) { const to = heldPath(row.kind, slotFile(row)); held.set(row.item, to); moved.set(to, slotFile(row)); }
  const { equipment, selection } = slots;
  const arms: ItemArms = { id: slots.id, slots: slots.slots.map(row => ({ id: row.id, item: row.item })), registration: [...slots.registration],
    bindAt: slots.bindAt, pause: slots.pause, primary: equipment.primary, extras: [...equipment.extras],
    ...(equipment.rifle === undefined ? {} : { rifle: equipment.rifle }), ...(equipment.secondary === undefined ? {} : { secondary: equipment.secondary }),
    ...(equipment.order === undefined ? {} : { order: [...equipment.order] }), unlock: [...selection.unlock],
    ...(selection.initial === undefined ? {} : { initial: selection.initial }), mount: [...slots.mount], refills: [...slots.refills],
    upgrades: slots.upgrades as ItemArms['upgrades'] };
  return { arms, held, moved };
}

/** `product` on arms: the items section declares them, each slot's row names its held document, and the slots file is gone. */
function onArms(product: ShardFolder, slots: HeldSlotsRows): ShardFolder {
  const { arms, held, moved } = asArms(slots), shard = product.shardfile;
  const rows = shard.items.rows.map(row => held.has(row.id) ? { ...row, held: held.get(row.id) } : row);
  const from = (name: string): string => moved.get(name) ?? name;
  return { ...product, shardfile: { ...shard, items: { ...shard.items, arms, rows } } as typeof shard,
    hasFile: (name: string): boolean => name !== SLOTS_FILE && product.hasFile(from(name)),
    file: (name: string) => name === SLOTS_FILE ? Promise.reject(new Error('no slots file')) : product.file(from(name)),
    json: (<T>(name: string): Promise<T> => name === SLOTS_FILE ? Promise.reject(new Error('no slots file')) : product.json<T>(from(name))) as ShardFolder['json'],
    url: (name: string): string => product.url(from(name)) };
}

test('arms project onto the slot grammar the file wrote, with each row’s held document in the slot’s place', () => {
  const file = parseHeldSlots({ version: 1, id: 'kit.arsenal', bindAt: 'equipment', pause: true,
    slots: [{ id: 'blade', kind: 'blade', item: 'weapon.sword', source: { kind: 'passes', file: 'weapons/sword.json' } },
      { id: 'spear', kind: 'polearm', item: 'weapon.spear', file: 'weapons/spear.json' },
      { id: 'bow', kind: 'bow', item: 'weapon.bow', file: 'weapons/bow.json' },
      { id: 'gun', kind: 'firearm', item: 'weapon.gun', file: 'weapons/gun.json', muzzleLight: true }],
    registration: ['bow', 'blade', 'spear', 'gun'], equipment: { primary: 'blade', rifle: 'gun', extras: ['bow', 'spear'], order: ['bow', 'blade', 'spear'] },
    selection: { unlock: ['bow'], initial: 'bow' }, mount: ['bow'], refills: [{ slot: 'bow', kind: 'add-magazine' }], upgrades: [] });
  const { arms, held } = asArms(file);
  const items: ArmsItems = { arms, rows: [...held].map(([id, path]) => ({ id, kind: 'weapon', held: path })) };
  const projected = armsSlots(items);
  expect(projected?.slots.map(slotFile)).toEqual(['items/held/blade/sword.json', 'items/held/polearm/spear.json', 'items/held/bow/bow.json', 'items/held/firearm/gun.json']);
  const rename = (rows: HeldSlotsRows): unknown => ({ ...rows, slots: rows.slots.map(row => ({ ...row, file: undefined, source: undefined })) });
  expect(rename(projected as HeldSlotsRows)).toEqual(rename(file));
  // registration and the defaults fill in as the file's parser does
  const bare = armsSlots({ ...items, arms: { ...arms, registration: undefined, bindAt: undefined, pause: undefined } as unknown as ItemArms });
  expect(bare?.registration).toEqual(['blade', 'spear', 'bow', 'gun']);
  expect([bare?.bindAt, bare?.pause]).toEqual(['equipment', false]);
  expect(armsSlots({ rows: items.rows })).toBeUndefined();
  // a tool slot stands as a grapple on its one held document (lane ha14-3: Nine's fei zhua), both its rows and its view
  const hook = 'items/held/grapple/hook.json';
  const tooled = armsSlots({ arms: { ...arms, slots: [...arms.slots, { id: 'hook', item: 'tool.hook' }], registration: [...arms.registration ?? [], 'hook'] },
    rows: [...items.rows, { id: 'tool.hook', kind: 'tool', held: hook }] });
  expect(tooled?.slots.at(-1)).toEqual({ id: 'hook', kind: 'tool', item: 'tool.hook', tool: 'grapple', source: hook, presentation: hook });
  // a slot whose row has no held document is refused by name
  expect(() => armsSlots({ arms, rows: items.rows.slice(1) })).toThrow(/weapon.sword/);
});

test('a product with arms reads them before any slots file; one without reads the file', async () => {
  const file = { version: 1, id: 'old.arsenal' }, read: string[] = [];
  const product = (items: ArmsItems) => ({ shardfile: { items }, json: <T>(name: string): Promise<T> => { read.push(name); return Promise.resolve(file as T); } });
  await expect(readHeldSlots(product({ rows: [] }), SLOTS_FILE)).rejects.toThrow();
  expect(read).toEqual([SLOTS_FILE]);
  const arms = { id: 'new.arsenal', slots: [{ id: 'bow', item: 'weapon.bow' }], primary: 'bow', extras: [], unlock: [], mount: [], refills: [], upgrades: [] };
  const rows = await readHeldSlots(product({ arms, rows: [{ id: 'weapon.bow', kind: 'weapon', held: 'items/held/bow/bow.json' }] }), SLOTS_FILE);
  expect([rows.id, read.length]).toEqual(['new.arsenal', 1]);
});

async function shipped() {
  const directory = builtFolder('nalati-grasslands'), product = await loadHeadlessFolder(directory), shard = product.shardfile;
  const descriptor = outputDescriptor(shard);
  if (descriptor === undefined) throw new Error('Missing admitted output');
  const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  const rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm'));
  return { product, assets, rapier };
}

/** HOST-AUDIT HA14 (lane f114-pins2): the way back, for a pin that ships its arms (Nalati r30, `arms` on): its arms as the
 *  slots file they project to (`armsSlots`), and its items declaring none, so the world reads the file. */
function offArms(product: ShardFolder): ShardFolder {
  const shard = product.shardfile, slots = armsSlots(shard.items);
  if (slots === undefined) throw new Error('The product declares no arms');
  const text = JSON.stringify(slots), { arms: _arms, ...items } = shard.items;
  return { ...product, shardfile: { ...shard, items } as typeof shard,
    hasFile: (name: string): boolean => name === SLOTS_FILE || product.hasFile(name),
    file: (name: string) => name === SLOTS_FILE ? Promise.resolve(new TextEncoder().encode(text)) : product.file(name),
    json: (<T>(name: string): Promise<T> => name === SLOTS_FILE ? Promise.resolve(JSON.parse(text) as T) : product.json<T>(name)) as ShardFolder['json'] };
}

test('a world on items.arms plays tick for tick as the slots file’s, and each restores the other’s save', async () => {
  const fixture = await shipped(), onFile = fixture.product.hasFile(SLOTS_FILE);
  const slots = onFile ? parseHeldSlots(await fixture.product.json(SLOTS_FILE)) : await readHeldSlots(fixture.product, SLOTS_FILE);
  // before Nalati r30 the pin reads its slots file and the arms are written from it; from r30 the pin is on arms
  const filed = onFile ? fixture.product : offArms(fixture.product), armed = onFile ? onArms(fixture.product, slots) : fixture.product;
  const ns = slots.id.split('.')[0] ?? slots.id, id = `${ns}.weapons`;
  const open = (product: ShardFolder, snapshot?: string): Promise<NativeHeadlessResident> =>
    createNativeHeadlessResident({ shard: product.shardfile, assets: fixture.assets, rapier: fixture.rapier, product }, snapshot, { room: true, near: new NearColliders() });
  const before = await open(filed), after = await open(armed);
  let restored: NativeHeadlessResident | undefined;
  try {
    expect(after.host.adapters.get(id), 'the arms stand their step under the arms id').toBeDefined();
    expect(canonicalSimDigest(snapshotSimHost(after.host)), 'boot').toBe(canonicalSimDigest(snapshotSimHost(before.host)));
    const swap = (index: number): HeadlessCommand => ({ kind: 'script', actorId: `${ns}.weapon.swap`, value: index });
    const stand = (live: NativeHeadlessResident, extra: Partial<Extract<HeadlessCommand, { kind: 'player' }>> = {}): HeadlessCommand =>
      ({ kind: 'player', moveX: 0, moveZ: 0, yaw: leadPlayer(live.host).yaw, ...extra });
    const play = (live: NativeHeadlessResident): string[] => {
      const digests: string[] = [], run = (ticks: number, commands: (l: NativeHeadlessResident) => readonly HeadlessCommand[]): void => {
        for (let tick = 0; tick < ticks; tick++) live.step(commands(live));
        digests.push(canonicalSimDigest(snapshotSimHost(live.host)));
      };
      run(60, l => [stand(l)]); run(70, l => [stand(l, { heavy: {} })]); run(1, l => [stand(l)]); run(30, l => [stand(l)]);
      run(1, l => [stand(l), swap(1)]); run(3, l => [stand(l, { swing: true })]); run(30, l => [stand(l)]);
      run(1, l => [stand(l), swap(2)]); run(1, l => [stand(l, { swing: true })]); run(30, l => [stand(l)]);
      return digests;
    };
    expect(play(after)).toEqual(play(before));
    const saved = after.host.adapters.get(id)?.snapshot();
    expect(typeof saved === 'string' && (JSON.parse(saved) as { slot: string }).slot, 'the save keys on the slot id').toBe('polearm');
    // the file world's save restores on arms, and the arms world's on the file
    restored = await open(armed, serializeSimSnapshot(snapshotSimHostBytes(before.host)));
    expect(canonicalSimDigest(snapshotSimHost(restored.host))).toBe(canonicalSimDigest(snapshotSimHost(before.host)));
    restored.dispose();
    restored = await open(filed, serializeSimSnapshot(snapshotSimHostBytes(after.host)));
    expect(canonicalSimDigest(snapshotSimHost(restored.host))).toBe(canonicalSimDigest(snapshotSimHost(after.host)));
  } finally { restored?.dispose(); after.dispose(); before.dispose(); }
}, 600_000);
