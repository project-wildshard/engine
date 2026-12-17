// oxlint-disable-next-line import/no-nodejs-modules -- The product and Rapier are shipped bytes.
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import * as v from 'valibot';
import { beforeAll, expect, test } from 'vitest';
import type { SimHost } from '@wildshard/engine/sim';
import { loadRapier, type Rapier } from '../src/shared/engine/physics/rapier';
import { installPortableMath } from '../src/shared/engine/core/portableMath';
import { serializeSimSnapshot, snapshotSimHostBytes } from '../src/shared/engine/sim/snapshot';
import { shardRows } from '../src/shared/engine/sim/shardRows';
import { arenaEntryBrain, arenaEntryOf, type ArenaEntryFight, type ArenaEntryRow } from '../src/server/game/boss/arenaRoomEntry';
import { outputDescriptor } from '../src/shared/game/shardfile/outputDescriptor';
import { loadHeadlessFolder } from '../src/server/host/headlessFolder';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../src/server/host/headlessRuntime';
import { builtFolder } from '../src/test/game/builtFolder';
import { fightHostRows } from './fixtures/fightRows';

// HOST-AUDIT HA18 (ship-146): the King's room on Nalati's pinned product, a room's world as a server stands it. Nalati
// builds with `king` on, so the room entry finds the `golden-king` encounter row's brain, floor and driven hazards and
// the brain encounter runs the room: the room's own fight is gone. Two players and their blows take the King through
// every phase to the win, and a world saved mid-fight and restored into a fresh one stands and steps on exactly as the
// world that never stopped: the boss, the King and his adds, every player, the `ai` stream and the room's wire.
// Servers step on portable Math, as the module does. (Its tick-for-tick proof against the old fight was lanes
// king-full-6/7 and ship-146, on Nalati builds with `king` off and on.)
installPortableMath();
const KING_ORIGIN = { x: -40, y: 140, z: -95 };
let rapier: Rapier;
beforeAll(async () => { rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm')); });

const directory = builtFolder('nalati-grasslands'), product = await loadHeadlessFolder(directory), descriptor = outputDescriptor(product.shardfile);
if (descriptor === undefined) throw new Error('Missing output');
const assets = new Map(descriptor.index.files.map(file => [file.commons === true ? `commons:${file.hash}` : file.hash, Uint8Array.from(readFileSync(`${directory}/${file.path}`))]));
// HOST-AUDIT HA18 (lane f114-pins2): the fight rows as the product stands them (`server/boss`, or its encounters' stands)
const hosts = v.parse(v.array(v.looseObject({ host: v.string() })), fightHostRows(product));
const row = hosts.find(entry => entry.host === 'boss.arena') as unknown as ArenaEntryRow & { readonly file: string };
const input = await product.json(row.file);

interface World { readonly live: NativeHeadlessResident; readonly fight: ArenaEntryFight }
async function world(saved?: SimHost): Promise<World> {
  const live = await createNativeHeadlessResident({ shard: product.shardfile, assets, rapier, product }, saved === undefined ? undefined : serializeSimSnapshot(snapshotSimHostBytes(saved)), { room: true });
  const fight = arenaEntryOf(live.host); if (fight === undefined) throw new Error('No room fight');
  return { live, fight };
}
/** The state a step leaves, the same words in any world that stands the same. */
function read({ live: { host }, fight }: World): string {
  const bodies = [fight.fight.body(), ...fight.fight.adds()].flatMap(a => a === null ? [] : [
    `${a.entityId} ${a.position.toArray().join(',')} y${String(a.yaw)} hp${String(a.hp)} h${String(a.hidden)} ${Object.keys(a.mem).sort().map(key => `${key}=${String(a.mem[key])}`).join(',')}`]).join(' | ');
  const players = [...host.players.values()].map(p => `${p.id} ${p.position.toArray().join(',')} hp${String(p.health.attributes.health)}`).join(' | ');
  const book = shardRows(host), views = book.calls.splice(0).map(call => `${call.name}(${call.args.join(',')})`).join(' ');
  const wire = JSON.stringify([...book.world].filter(([name]) => name.startsWith(row.id)).map(([, rows]) => rows()));
  const { boss } = fight;
  return `${boss.state} p${String(boss.phase)} a${String(boss.attempts)} c${String(boss.checkpoint)} rng${JSON.stringify(host.rng.stream('ai').snapshot())} || ${players} || ${bodies} views ${views} wire ${wire}`;
}
/** The lead and a second player, walked into the chamber. */
function enter({ live: { host } }: World): void {
  const lead = [...host.players.values()][0]; if (lead === undefined) throw new Error('No lead');
  const bot = host.addPlayer('bot:1', { x: lead.position.x + 2, y: lead.position.y, z: lead.position.z }), { x, y, z } = KING_ORIGIN;
  for (const [i, player] of [lead, bot].entries()) player.resetPose({ x: x + i, y: y + 0.2, z: z + 2 }, 0);
}
/** One step's blows, by the tick: the adds go down, the King takes a cut when his shield is down. */
function blows({ live: { host }, fight }: World, tick: number): void {
  if (tick % 15 !== 0 || fight.boss.state !== 'fight') return;
  const lead = [...host.players.values()][0]; if (lead === undefined) return;
  const down = new Vector3(0, 0, -1);
  for (const add of fight.fight.adds().filter(actor => actor.alive)) host.combat.hit({ source: lead.health, sourceTags: ['actor.player'], target: add.combatActor(), amount: 1000, point: add.position.clone(), dir: down });
  const body = fight.fight.body();
  if (body !== null && body.alive && !fight.fight.script.shielded) host.combat.hit({ source: lead.health, sourceTags: ['actor.player'], target: body.combatActor(), amount: 90, point: body.position.clone(), dir: down });
}
/** Step the worlds from `from` to `to`, the same blows in each; the first step they stand apart at. */
function play(worlds: readonly World[], from: number, to: number): string[] {
  for (let tick = from; tick < to; tick++) {
    for (const side of worlds) { blows(side, tick); side.live.step([]); }
    const [a = '', ...rest] = worlds.map(read), b = rest.find(other => other !== a);
    if (b !== undefined) {
      const at = [...a].findIndex((char, i) => char !== b[i]);
      return [`tick ${String(tick)} at ${String(at)}`, a.slice(Math.max(0, at - 300), at + 300), b.slice(Math.max(0, at - 300), at + 300)];
    }
  }
  return [];
}

test('HA18: Nalati\'s room entry runs the King as his brain encounter', async () => {
  const found = arenaEntryBrain(product, input);
  expect(found.brain.program, 'his law folded into Nalati\'s admission module').not.toBe('');
  expect(found.hazards.filter(hazard => hazard.drive === 'brain').length, 'his rings, pour and sweep').toBeGreaterThan(0);
  expect(found.floor.at).toEqual([KING_ORIGIN.x, KING_ORIGIN.y, KING_ORIGIN.z]);
  const side = await world();
  try { expect('lane' in side.fight.fight, 'the brain runs the room').toBe(true); } finally { side.live.dispose(); }
}, 600_000);

test('HA18: two players take the King through every phase to the win', async () => {
  const side = await world();
  try {
    enter(side);
    let tick = 0;
    for (; tick < 9000 && side.fight.boss.state !== 'victory'; tick++) { blows(side, tick); side.live.step([]); }
    expect(side.fight.boss.state, 'through every phase to the win').toBe('victory');
    expect(side.fight.boss.phase, 'his last phase').toBe(2);
  } finally { side.live.dispose(); }
}, 600_000);

test('HA18: a room saved mid-fight and restored into a fresh world plays on the same', async () => {
  const first = await world(), opened: World[] = [first];
  try {
    enter(first);
    // saved in the second phase's fight, with the floor piled and the adds up
    let at = 0;
    while (at < 6000 && !(first.fight.boss.state === 'fight' && first.fight.boss.phase === 1)) { expect(play([first], at, at + 30)).toEqual([]); at += 30; }
    expect(play([first], at, at + 120)).toEqual([]); at += 120;
    expect([first.fight.boss.state, first.fight.boss.phase]).toEqual(['fight', 1]);
    const resumed = await world(first.live.host); opened.push(resumed);
    // what the worlds hold, without what they said: a fresh world's views are its own boot's, and its floor's wire is the
    // floor as it stands, where the world that never stopped still shows its last publication until the next one is due
    const held = (side: World): string => read(side).split(' views ', 1)[0] ?? '';
    expect(held(resumed), 'a restored room stands as it was saved').toBe(held(first));
    for (const end = at + 15; at < end; at++) {
      for (const side of [first, resumed]) { blows(side, at); side.live.step([]); }
      expect(held(resumed), `and steps as it would have, tick ${String(at)}`).toBe(held(first));
    }
    expect(play([first, resumed], at, at + 3000), 'on, word for word with the world that never stopped').toEqual([]);
    expect(resumed.fight.boss.state, 'on to the win').toBe('victory');
  } finally { for (const side of opened) side.live.dispose(); }
}, 600_000);
