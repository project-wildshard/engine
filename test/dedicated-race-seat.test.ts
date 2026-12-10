// meta QA 12-01 row 13 (found by lane opus-pine-race2 reading Pine Hollow's night script): the miller's race never started for
// a second player in a room. The script spawns it only when `errand:asked` is up, and it read that flag in the host's book,
// which holds only the lead seat's flags; a second seat's `errand:asked` is its own (a talk's flag), so its race never stood
// and its `errand:done` could never rise. A spawn script now reads, and writes, the seat it deals with.
import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import { NetClient } from '../src/client/engine/net/client';
import { directLoopback } from '../src/test/engine/netLoopback';
import { DedicatedRoom } from '../src/server/host/dedicated/dedicatedRoom';
import { STORY_ACT, TALKED_ACT } from '../src/shared/engine/net/acts';
import { questBooks } from '../src/shared/engine/quest/players';
import { shardRows } from '../src/shared/engine/sim/shardRows';
import { QUEST_OWNED } from '../src/server/game/quest/nativeComposition';
import { OWNED_ROW } from '../src/shared/game/loot/ownedRows';
import { builtFolder } from '../src/test/game/builtFolder';
import { serverInput } from './fixtures/dedicated/roomBench';
// oxlint-disable-next-line import/no-nodejs-modules -- the pin's own rows, read by slug.
import { readFileSync } from 'node:fs';

/** Where the pin stands a speaker and its race: read from its rows by slug, never a snapshot (J507). */
function pine(): { readonly miller: { x: number; z: number }; readonly race: readonly { x: number; z: number }[] } {
  const directory = builtFolder('pine-hollow');
  const npcs = JSON.parse(readFileSync(`${directory}/sections/actors/npcs.json`, 'utf8')) as { questNpcs: { at: { x: number; z: number }; install?: { id?: string } }[] };
  const scripts = JSON.parse(readFileSync(`${directory}/sections/actors/spawn-scripts.json`, 'utf8')) as { step: string; flags: string[]; sites: { id: string; point?: [number, number] }[] }[];
  const night = scripts.find(row => row.flags.includes('errand:asked'));
  const miller = npcs.questNpcs.find(row => row.install?.id === 'npc-miller')?.at;
  if (night === undefined || miller === undefined) throw new Error('Pine pin has no miller or race');
  return { miller, race: night.sites.flatMap(site => site.point === undefined ? [] : [{ x: site.point[0], z: site.point[1] }]) };
}

test('a second seat asks the miller, its own race stands, and clearing it pays that seat', { timeout: 120_000 }, async () => {
  const input = await serverInput('pine-hollow'), places = pine();
  const room = await DedicatedRoom.boot({ slug: 'pine-hollow', build: '', bootId: 'pine-race-seat', input, now: () => 0, post: row => { if (row.kind === 'refused') throw new Error(row.reason); } });
  const seat = (device: string): { client: NetClient; pump: () => void } => {
    const link = directLoopback(), client = new NetClient(link.client);
    room.seat({ device, name: device, body: `p.${device}`, seq: 0, doc: null }, link.server, () => { client.hello('', { player: device, name: device }); link.pump(); });
    link.pump(); return { client, pump: () => { link.pump(); } };
  };
  const a = seat('a'), b = seat('b');
  const tick = (n: number): void => { for (let i = 0; i < n; i++) { room.tick(); a.pump(); b.pump(); } };
  tick(1);
  const lead = room.bodyOf('a'), second = room.bodyOf('b'), host = room.host;
  if (lead === undefined || second === undefined) throw new Error('No bodies');
  const books = questBooks(host);
  expect(books.lead.player, 'the first joiner holds the lead seat').toBe(lead.id);
  const stand = (body: typeof lead, x: number, z: number): void => { body.resetPose({ x, y: host.groundHeightAt(x, z) + 0.1, z }, 0); };
  const say = (...ids: string[]): void => { for (const id of ids) b.client.act({ kind: 'interact', seq: 0, id }); b.pump(); tick(3); };
  // the lead keeps to the hamlet's far side; the second joiner walks to the miller and asks
  const far = { x: places.miller.x + 220, z: places.miller.z + 120 };
  stand(lead, far.x, far.z); stand(second, places.miller.x, places.miller.z); tick(2);
  say(`${STORY_ACT}errand:asked`, `miller${TALKED_ACT}`);
  const mine = books.of(second.id).flags;
  expect(mine.has('errand:asked'), 'the second seat asked the miller').toBe(true);
  expect(books.lead.flags.has('errand:asked'), 'its errand is its own, not the lead\'s').toBe(false);
  // night, and the second seat stands at the mill race
  const clock = host.dayClock;
  if (clock === undefined) throw new Error('Pine has no day clock');
  clock.setTime('night'); // the pin's own night, held
  expect(clock.night).toBeGreaterThan(0.5);
  const race = places.race, middle = { x: race.reduce((sum, at) => sum + at.x, 0) / race.length, z: race.reduce((sum, at) => sum + at.z, 0) / race.length };
  for (let i = 0; i < 4; i++) { stand(lead, far.x, far.z); stand(second, middle.x + 12, middle.z); tick(60); }
  const thralls = (): typeof host.entities extends ReadonlyMap<string, infer Body> ? Body[] : never => [...host.entities.values()]
    .filter(body => body.alive && body.variant === 'thrall' && race.some(at => Math.hypot(body.position.x - at.x, body.position.z - at.z) < 25));
  expect(thralls().length, 'the second seat\'s race stands at the mill').toBe(race.length);
  // the second seat clears the race: its errand is done, and the lead's is not
  for (const body of thralls()) body.applyDamage(body.hp + 1000, new Vector3().copy(body.position), new Vector3(0, 0, 1));
  for (let i = 0; i < 3; i++) { stand(lead, far.x, far.z); stand(second, middle.x + 12, middle.z); tick(60); }
  expect(mine.has('errand:done'), 'the race cleared is the second seat\'s errand done').toBe(true);
  expect(books.lead.flags.has('errand:done'), 'the lead never asked, so its errand is not done').toBe(false);
  // the second seat's thank-you talk pays that seat, and its client is told what it holds
  stand(second, places.miller.x, places.miller.z); tick(2);
  say(`${STORY_ACT}errand:thanked`, `miller${TALKED_ACT}`);
  expect(mine.has('errand:paid'), 'the miller pays the second seat').toBe(true);
  const told = new Map<string, number>();
  shardRows(host).owned.get(QUEST_OWNED)?.(second.id, told);
  expect([told.get(`${OWNED_ROW.item}lodge-ribbon`), told.get(`${OWNED_ROW.item}amber-resin`)], 'three ribbons and four resin on the second seat\'s rows').toEqual([3, 4]);
  expect(books.lead.flags.has('errand:paid')).toBe(false);
});
