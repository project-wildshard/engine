// HOST-AUDIT HA20 (E step): Nalati ported onto `actors/senses` plays as its `player/stealth` host did. The same pinned
// product is opened twice: as shipped (the old host: grass meter, crouch law, Hidden state, the bow's x2 from Hidden),
// and with an `actors/senses` section derived from its `player/stealth` rows plus a baked `look.fields` grass field
// (the grass the old host read, sampled onto cells). With senses declared the old host installs nothing, and the senses
// host carries it: crouched where the grass reaches the old Hidden cover is a `field` cover, and the x2 is `ambush`.
// The same player, on the same ticks, in the same grass, is hidden in both, and a shot from hiding deals the same damage.
// oxlint-disable-next-line import/no-nodejs-modules -- A world runs the shipped product bytes and physics module.
import { readFileSync } from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- The baked field's file is addressed by its hash.
import { createHash } from 'node:crypto';
import * as v from 'valibot';
import { expect, test } from 'vitest';
import { StealthRowsSchema } from '@wildshard/format/stealth';
import type { WorldField } from '@wildshard/format/lookStyle';
import type { AnimalSim } from '../src/shared/engine/entities/AnimalSim';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { leadPlayer } from '../src/shared/engine/sim/leadPlayer';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { nativeStealthOf } from '../src/server/game/stealth/nativeStealth';
import { hostWorldSenses } from '../src/server/game/shardfile/worldSenses';
import { bindCreatureSenses } from '../src/server/game/shardfile/creatureSenses';
import { nativeGroupCollection } from '../src/server/game/shardfile/groupRuntime';
import { installedKeys } from '../src/server/game/shardfile/installedSides';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import type { HeadlessCommand } from '../src/shared/host/tickProtocol';
import { builtFolder } from '../src/test/game/builtFolder';

const SLUG = 'nalati-grasslands', GROUPS = 'nalati.groups';
// The long grass the native stealth proofs walk into (test/net-sneak-shot.test.ts), and the field baked around it.
const GRASS = { x: 34, z: 198 }, RANGE = 3, FIELD = { min: [14, 186] as [number, number], max: [74, 222] as [number, number], cell: 0.125 };
// Grass heights become shares of this many metres (a field channel is 0 to 1).
const TALLEST = 2;
const rapier = await loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm')));

interface Port { readonly section: unknown; readonly field: WorldField; readonly bytes: Uint8Array }
async function open(port?: Port): Promise<NativeHeadlessResident> {
  const directory = builtFolder(SLUG), loaded = await loadHeadlessFolder(directory), descriptor = outputDescriptor(loaded.shardfile);
  if (descriptor === undefined) throw new Error('Missing output');
  const assets = new Map<string, Uint8Array>(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  let product: ShardFolder = loaded;
  if (port !== undefined) {
    // the ported shard: its sections (the server's reader and the product's) hold `actors/senses`, its look the field
    (descriptor.sections as Map<string, unknown>).set('actors/senses', port.section);
    loaded.shardfile.look.fields = [port.field];
    if (port.field.file === undefined) throw new Error('A baked field names its file');
    assets.set(port.field.file, port.bytes);
    // a plain copy, as the encounter intake copies a product (its own keys only)
    product = { ...loaded, has: name => name === 'actors/senses' || loaded.has(name),
      section: ((name: string): unknown => name === 'actors/senses' ? port.section : loaded.section(name as never)) as ShardFolder['section'] };
  }
  return createNativeHeadlessResident({ product, shard: product.shardfile, assets, rapier }, undefined, { room: true });
}

/** The old host's grass, sampled onto a baked f32 field (format world-field-bytes layout). */
function bake(live: NativeHeadlessResident): { field: WorldField; bytes: Uint8Array } {
  const grass = nativeGroupCollection(live.host, GROUPS).environment;
  if (grass === undefined) throw new Error('The shipped shard has no grass');
  const width = Math.ceil((FIELD.max[0] - FIELD.min[0]) / FIELD.cell), depth = Math.ceil((FIELD.max[1] - FIELD.min[1]) / FIELD.cell);
  const cells = new Float32Array(width * depth);
  for (let j = 0; j < depth; j++) for (let i = 0; i < width; i++)
    cells[j * width + i] = grass.grassStandingAt(FIELD.min[0] + (i + 0.5) * FIELD.cell, FIELD.min[1] + (j + 0.5) * FIELD.cell) / TALLEST;
  expect(cells.reduce((a, b) => Math.max(a, b), 0), 'every height fits the share').toBeLessThanOrEqual(1);
  const bytes = new Uint8Array(cells.buffer), file = createHash('sha256').update(bytes).digest('hex');
  return { bytes, field: { id: 'grass', channels: 1, cell: FIELD.cell, min: FIELD.min, max: FIELD.max, rest: [0], source: 'bake', file, encoding: 'f32' } };
}

/** `actors/senses` from the shipped `player/stealth` rows: Hidden is crouched in grass whose crouched cover reaches
 *  `hiddenCover`, so cover = (grass - floor) / (low - floor) >= hiddenCover, which is grass >= floor + hiddenCover x
 *  (low - floor). Hidden is unseen at any range (notice 0); the sneak multiplier is the ambush. */
function sensesOf(stealth: unknown): unknown {
  const rows = v.parse(StealthRowsSchema, stealth), tuning = (name: string): number => v.parse(v.number(), rows.tuning[name]);
  const floor = tuning('floor'), min = (floor + tuning('hiddenCover') * (tuning('low') - floor)) / TALLEST;
  return { version: 1, cover: [{ id: 'tall-grass', kind: 'field', tags: [], notice: 0, crouch: true, still: false, except: ['sprinting'],
    worldField: { id: 'grass', channel: 0, min } }], ambush: { damage: rows.sneak.multiplier, crit: 0 } };
}

const command = (fields: { crouch?: boolean; draw?: boolean; pitch?: number }): HeadlessCommand => ({ kind: 'player', moveX: 0, moveZ: 0, yaw: 0, commandVersion: 1,
  pitch: fields.pitch ?? 0, steer: { keyX: 0, keyY: 0, stickX: 0, stickY: 0 }, ...(fields.crouch === true ? { crouch: true } : {}), ...(fields.draw === true ? { heavy: {} } : {}) });

/** A walk through the grass, crouched, then upright, then crouched again: each tick's pose and crouch. */
function walk(): { x: number; z: number; crouch: boolean }[] {
  const out: { x: number; z: number; crouch: boolean }[] = [];
  const leg = (from: { x: number; z: number }, to: { x: number; z: number }, ticks: number, crouch: boolean): void => {
    for (let t = 0; t < ticks; t++) out.push({ x: from.x + (to.x - from.x) * t / ticks, z: from.z + (to.z - from.z) * t / ticks, crouch });
  };
  leg({ x: 60, z: 205 }, { x: 45, z: 205 }, 600, true);
  leg({ x: 45, z: 205 }, GRASS, 600, true);
  leg(GRASS, GRASS, 120, false);
  leg(GRASS, GRASS, 120, true);
  leg(GRASS, { x: 20, z: 190 }, 600, true);
  return out;
}

/** Each tick of the walk: whether the host has the player hidden. */
function hiddenTicks(live: NativeHeadlessResident, hidden: () => boolean): boolean[] {
  const { host } = live, lead = leadPlayer(host), out: boolean[] = [];
  for (const pose of walk()) {
    lead.resetPose({ x: pose.x, y: host.groundHeightAt(pose.x, pose.z) + 0.05, z: pose.z }, 0);
    live.step([command({ crouch: pose.crouch })]);
    out.push(hidden());
  }
  return out;
}
/** The ticks a series turns on or off. */
const turns = (series: readonly boolean[]): number[] => series.flatMap((on, tick) => on !== (series[tick - 1] ?? false) ? [tick] : []);

/** A standing shot, then one from hiding, at the lone leopard 3 m ahead (net-sneak-shot.test.ts's line). */
function shots(live: NativeHeadlessResident, senses: boolean): number[] {
  const { host } = live, lead = leadPlayer(host), arrows: number[] = [];
  host.events.on('damage.dealt', ({ req }) => { if (req.source === lead.health && req.sourceTags.includes('dmg.ranged')) arrows.push(req.amount); }, host.scope);
  let target: AnimalSim | undefined, eyes: ReturnType<typeof bindCreatureSenses> | undefined;
  const prey = (): AnimalSim => {
    if (target?.alive === true) return target;
    target = [...host.entities.values()].find(actor => actor.alive && actor.kind === 'leopard');
    if (target === undefined) throw new Error('No prey to shoot');
    // A camp body's brain asks its species senses each tick; the shipped leopard is a population body, so the proof asks
    // for it, with a species row that sees a player within 20 m.
    if (senses) eyes = bindCreatureSenses(host, target, { notice: 20 });
    return target;
  };
  const hold = (): void => {
    lead.resetPose({ x: GRASS.x, y: host.groundHeightAt(GRASS.x, GRASS.z) + 0.05, z: GRASS.z }, 0);
    prey().place(GRASS.x, GRASS.z - RANGE, 0);
    eyes?.notices(lead);
  };
  const pitch = (): number => { const body = prey().position; return Math.atan2(body.y + 0.9 - (lead.position.y + 1.68), RANGE); };
  const tick = (fields: { crouch?: boolean; draw?: boolean }): void => { hold(); live.step([command({ ...fields, pitch: pitch() })]); };
  const shoot = (crouch: boolean): number => {
    const before = arrows.length;
    for (let t = 0; t < 70; t++) tick({ crouch, draw: true });
    for (let t = 0; t < 30 && arrows.length === before; t++) tick({ crouch });
    expect(arrows.length, 'the arrow struck the prey').toBe(before + 1);
    return arrows[before] ?? 0;
  };
  for (let t = 0; t < 60; t++) live.step([]);
  const plain = shoot(false);
  for (let t = 0; t < 240; t++) tick({ crouch: true });
  return [plain, shoot(true)];
}

test('HA20: Nalati on actors/senses hides on the same ticks and its hidden shot deals the same damage', { timeout: 300_000 }, async () => {
  const old = await open();
  let port: Port;
  const oldHidden: boolean[] = [];
  let oldShots: number[];
  try {
    const { field, bytes } = bake(old);
    port = { field, bytes, section: sensesOf((await loadHeadlessFolder(builtFolder(SLUG))).section('player/stealth')) };
    const seat = nativeStealthOf(old.host)?.of(leadPlayer(old.host));
    if (seat === undefined) throw new Error('The shipped room has its old stealth host');
    oldHidden.push(...hiddenTicks(old, () => seat.state() === 'hidden'));
  } finally { old.dispose(); }
  const oldShot = await open();
  try { oldShots = shots(oldShot, false); } finally { oldShot.dispose(); }

  const ported = await open(port);
  let newHidden: boolean[];
  try {
    expect(nativeStealthOf(ported.host), 'the old host installs nothing once the senses are declared').toBeUndefined();
    expect(installedKeys(ported.host).has('stealth'), 'the senses carry the stealth entry\'s server half').toBe(true);
    const senses = hostWorldSenses(ported.host), lead = leadPlayer(ported.host);
    if (senses === undefined) throw new Error('The ported room has no senses');
    newHidden = hiddenTicks(ported, () => senses.cover(lead) !== undefined);
  } finally { ported.dispose(); }
  const newShot = await open(port);
  let newShots: number[];
  try { newShots = shots(newShot, true); } finally { newShot.dispose(); }

  const was = turns(oldHidden), now = turns(newHidden);
  console.info(JSON.stringify({ story: 'senses-stealth-parity', old: was, senses: now, oldShots, newShots }));
  expect(now.length, 'as many hidden spans').toBe(was.length);
  expect(was.length).toBeGreaterThanOrEqual(4);
  // the old host decides at 10 Hz over a crouch its walk rules also read at 10 Hz: it follows within two decisions
  for (const [index, tick] of now.entries()) {
    const lag = (was[index] ?? Infinity) - tick;
    expect(lag, `turn ${String(index)} at tick ${String(tick)}`).toBeGreaterThanOrEqual(0);
    expect(lag).toBeLessThanOrEqual(12);
  }
  expect(newShots, 'the standing shot and the shot from hiding deal what they dealt').toEqual(oldShots);
  expect((newShots[1] ?? 0) / (newShots[0] ?? 1)).toBeGreaterThan(1.5);
});

test('HA20: a cover row\'s `except: striking` fires for the native held blade: hidden crouched, seen mid-swing, hidden after', { timeout: 300_000 }, async () => {
  const old = await open();
  let port: Port;
  try {
    const { field, bytes } = bake(old);
    const section = sensesOf((await loadHeadlessFolder(builtFolder(SLUG))).section('player/stealth')) as { cover: { except: string[] }[] };
    for (const row of section.cover) row.except = ['sprinting', 'striking'];
    port = { field, bytes, section };
  } finally { old.dispose(); }
  const live = await open(port);
  try {
    const { host } = live, lead = leadPlayer(host), senses = hostWorldSenses(host);
    if (senses === undefined) throw new Error('The ported room has no senses');
    const at = (): void => { lead.resetPose({ x: GRASS.x, y: host.groundHeightAt(GRASS.x, GRASS.z) + 0.05, z: GRASS.z }, 0); };
    at(); live.step([{ kind: 'script', actorId: 'nalati.weapon.swap', value: 1 }, command({ crouch: true })]);
    const hidden: boolean[] = [], swinging: boolean[] = [];
    for (let t = 0; t < 180; t++) {
      at(); live.step([{ ...command({ crouch: true }), ...t === 60 ? { swing: true } : {} }]);
      hidden.push(senses.cover(lead) !== undefined); swinging.push(lead.swing.t !== null);
    }
    expect(hidden.slice(0, 60).every(Boolean), 'hidden crouched in the grass before the swing').toBe(true);
    const first = swinging.indexOf(true), last = swinging.lastIndexOf(true);
    expect(first, 'the blade swings').toBeGreaterThanOrEqual(60);
    expect(hidden.slice(first, last + 1).some(Boolean), 'never hidden mid-swing').toBe(false);
    expect(hidden.slice(last + 2).every(Boolean), 'hidden again once the swing ends').toBe(true);
  } finally { live.dispose(); }
});
