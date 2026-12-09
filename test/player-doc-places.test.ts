// oxlint-disable-next-line import/no-nodejs-modules -- Rapier is shipped bytes.
import { readFileSync } from 'node:fs';
import { beforeAll, expect, test } from 'vitest';
import { loadRapier, type Rapier } from '../src/shared/engine/physics/rapier';
import { createSimHost } from '../src/server/engine/sim';
import { installRoomRespawn } from '../src/server/game/roomRespawn';
import { PlayerPlaces } from '../src/server/game/playerPlaces';
import { WaypointPlaces } from '../src/shared/game/shardfile/waypoints';
import { exportPlayer, importPlayer, parseDoc, PLAYER_DOC_VERSION } from '../src/server/host/dedicated/playerDoc';
import { SIM_LEVEL } from './fixtures/sim-level/level';

// HOST-AUDIT HA29 (G26 with G21): a player's place is saved by post id, with the position under a world stamp, and a v1
// doc (no place) still loads where it stood.

let rapier: Rapier;
beforeAll(async () => { rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm')); });

const SECTION = { posts: [
  { id: 'start', kind: 'respawn', at: [0, 1, -9], start: true },
  { id: 'ridge', kind: 'checkpoint', at: [12, 1, 12], radius: 4 },
] };
const STEPS = [{ from: 1, to: 2, places: [{ from: 'hill', to: 'ridge' }] }];

function room(stamp: string): { host: ReturnType<typeof createSimHost>; places: PlayerPlaces } {
  const host = createSimHost(SIM_LEVEL, { rapier });
  const places = new PlayerPlaces(new WaypointPlaces(SECTION, { x: 0, y: 1, z: -9, yaw: 0 }), { version: 2, steps: STEPS, stamp });
  installRoomRespawn(host, places.posts.checkpoints(), { places });
  host.respawn.served = true;
  host.step();
  return { host, places };
}
const leadOf = (host: ReturnType<typeof createSimHost>): NonNullable<ReturnType<ReturnType<typeof createSimHost>['players']['get']>> => {
  const lead = [...host.players.values()][0];
  if (lead === undefined) throw new Error('No lead');
  return lead;
};
const store = { store: {}, ledger: { serial: 0, rows: [] } };

test('a doc keeps the posts reached and the position under the world stamp', () => {
  const { host, places } = room('wone'), lead = leadOf(host);
  places.observe(lead.id, 12, 12);
  lead.resetPose({ x: 5, y: lead.position.y, z: 5 }, 0.5);
  const doc = exportPlayer(host, lead, store);
  expect(doc.place).toMatchObject({ version: 2, reached: ['ridge'], at: [5, lead.position.y, 5], yaw: 0.5, stamp: 'wone' });
  expect(parseDoc(JSON.parse(JSON.stringify(doc)), PLAYER_DOC_VERSION)?.place?.reached).toEqual(['ridge']);
  host.dispose();
  // The same world: the player stands where they were, settled
  const same = room('wone'), back = leadOf(same.host);
  importPlayer(same.host, back, doc);
  expect(Math.hypot(back.position.x - 5, back.position.z - 5)).toBeLessThan(1e-6);
  expect(same.places.reached(back.id)).toEqual(['ridge']);
  same.host.dispose();
  // The world moved: the position drops and the player stands at the last checkpoint they reached
  const moved = room('wtwo'), there = leadOf(moved.host);
  importPlayer(moved.host, there, doc);
  expect(Math.hypot(there.position.x - 12, there.position.z - 12)).toBeLessThan(1e-6);
  moved.host.dispose();
});

test('a v1 doc (no place) reads as v2 and stands at its own spot; a renamed post follows its step', () => {
  const { host, places } = room('wone'), lead = leadOf(host);
  lead.resetPose({ x: 6, y: lead.position.y, z: 6 }, 0);
  const { place: _none, ...v1 } = exportPlayer(host, lead, store);
  const read = parseDoc(JSON.parse(JSON.stringify(v1)), 1);
  expect(read).not.toBeNull();
  expect(parseDoc(v1, PLAYER_DOC_VERSION + 1)).toBeNull();
  if (read === null) throw new Error('No doc');
  lead.resetPose({ x: 0, y: lead.position.y, z: 0 }, 0);
  importPlayer(host, lead, read);
  expect(Math.hypot(lead.position.x - 6, lead.position.z - 6)).toBeLessThan(1e-6);
  expect(places.restore(lead.id, { version: 1, post: 'hill', reached: ['hill', 'gone'] })).toEqual({ version: 2, post: 'ridge', reached: ['ridge'] });
  host.dispose();
});
