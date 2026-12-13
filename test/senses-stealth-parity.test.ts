// HOST-AUDIT HA20 (E step): Nalati ported onto `actors/senses` plays as its `player/stealth` host did. From Nalati r19
// the pinned product ships the port itself: an `actors/senses` tall-grass cover over a baked `look.fields` grass field,
// beside the `player/stealth` rows. So the same product is opened twice: with its `actors/senses` taken out (the old
// host: grass meter, crouch law, Hidden state, the bow's x2 from Hidden), and as shipped. With senses declared the old
// host installs nothing, and the senses host carries it: crouched where the grass reaches the old Hidden cover is a
// `field` cover, and the x2 is `ambush`. The same player, on the same ticks, in the same grass, is hidden in both, and
// a shot from hiding deals the same damage.
// oxlint-disable-next-line import/no-nodejs-modules -- A world runs the shipped product bytes and physics module.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { AnimalSim } from '../src/shared/engine/entities/AnimalSim';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { leadPlayer } from '../src/shared/engine/sim/leadPlayer';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { nativeStealthOf } from '../src/server/game/stealth/nativeStealth';
import { hostWorldSenses } from '../src/server/game/shardfile/worldSenses';
import { installedKeys } from '../src/server/game/shardfile/installedSides';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import type { HeadlessCommand } from '../src/shared/host/tickProtocol';
import { builtFolder } from '../src/test/game/builtFolder';

const SLUG = 'nalati-grasslands', SENSES = 'actors/senses';
// The long grass the native stealth proofs walk into (test/net-sneak-shot.test.ts).
const GRASS = { x: 34, z: 198 }, RANGE = 3;
const rapier = await loadRapier(Uint8Array.from(readFileSync('public/assets/physics/rapier.wasm')));

/** The pinned room: as shipped (`senses` undefined), with its `actors/senses` taken out (null, the old host), or with
 *  another `actors/senses` section in its place. */
async function open(senses?: unknown): Promise<NativeHeadlessResident> {
  const directory = builtFolder(SLUG), loaded = await loadHeadlessFolder(directory), descriptor = outputDescriptor(loaded.shardfile);
  if (descriptor === undefined) throw new Error('Missing output');
  const assets = new Map<string, Uint8Array>(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
  let product: ShardFolder = loaded;
  if (senses !== undefined) {
    if (!loaded.has(SENSES)) throw new Error('The pinned product ships no actors/senses');
    // the server's reader and the product's both hold (or lose) `actors/senses`; a plain copy, as the encounter intake
    // copies a product (its own keys only)
    const sections = descriptor.sections as Map<string, unknown>;
    if (senses === null) sections.delete(SENSES); else sections.set(SENSES, senses);
    product = { ...loaded, has: name => name === SENSES ? senses !== null : loaded.has(name),
      section: ((name: string): unknown => name === SENSES && senses !== null ? senses : loaded.section(name as never)) as ShardFolder['section'] };
  }
  return createNativeHeadlessResident({ product, shard: product.shardfile, assets, rapier }, undefined, { room: true });
}
/** The shipped `actors/senses` section. */
async function shippedSenses(): Promise<{ cover: { except: string[] }[] }> {
  return structuredClone((await loadHeadlessFolder(builtFolder(SLUG))).section(SENSES as never)) as { cover: { except: string[] }[] };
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
function shots(live: NativeHeadlessResident): number[] {
  const { host } = live, lead = leadPlayer(host), arrows: number[] = [];
  host.events.on('damage.dealt', ({ req }) => { if (req.source === lead.health && req.sourceTags.includes('dmg.ranged')) arrows.push(req.amount); }, host.scope);
  let target: AnimalSim | undefined;
  const prey = (): AnimalSim => {
    if (target?.alive === true) return target;
    target = [...host.entities.values()].find(actor => actor.alive && actor.kind === 'leopard');
    if (target === undefined) throw new Error('No prey to shoot');
    // the shipped leopard is a population body with no senses of its own: it never notices, so from hiding it is ambushed
    return target;
  };
  const hold = (): void => {
    lead.resetPose({ x: GRASS.x, y: host.groundHeightAt(GRASS.x, GRASS.z) + 0.05, z: GRASS.z }, 0);
    prey().place(GRASS.x, GRASS.z - RANGE, 0);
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
  const old = await open(null);
  const oldHidden: boolean[] = [];
  let oldShots: number[];
  try {
    const seat = nativeStealthOf(old.host)?.of(leadPlayer(old.host));
    if (seat === undefined) throw new Error('Without its senses the room has its old stealth host');
    oldHidden.push(...hiddenTicks(old, () => seat.state() === 'hidden'));
  } finally { old.dispose(); }
  const oldShot = await open(null);
  try { oldShots = shots(oldShot); } finally { oldShot.dispose(); }

  const ported = await open();
  let newHidden: boolean[];
  try {
    expect(nativeStealthOf(ported.host), 'the old host installs nothing once the senses are declared').toBeUndefined();
    expect(installedKeys(ported.host).has('stealth'), 'the senses carry the stealth entry\'s server half').toBe(true);
    const senses = hostWorldSenses(ported.host), lead = leadPlayer(ported.host);
    if (senses === undefined) throw new Error('The ported room has no senses');
    newHidden = hiddenTicks(ported, () => senses.cover(lead) !== undefined);
  } finally { ported.dispose(); }
  const newShot = await open();
  let newShots: number[];
  try { newShots = shots(newShot); } finally { newShot.dispose(); }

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
  const section = await shippedSenses();
  for (const row of section.cover) row.except = ['sprinting', 'striking'];
  const live = await open(section);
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
