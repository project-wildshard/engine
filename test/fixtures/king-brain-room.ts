import { ArenaKingRowsSchema } from '@wildshard/format/arenaRoomDocument';
import type { Floor } from '@wildshard/format/encounterBrain';
import * as v from 'valibot';
import { fightFile } from './fightRows';
import type { SimHost } from '../../src/server/engine/sim';
import type { PlayerSim } from '../../src/server/engine/sim/playerSim';
import { arenaEntryBrain, installArenaBrain, type ArenaEntryBody } from '../../src/server/game/boss/arenaRoomEntry';
import type { ArenaRoomDoorRows } from '../../src/server/game/boss/arenaRoomDoors';
import { installPortableMath } from '../../src/shared/engine/core/portableMath';
import { ArenaRoomGround } from '../../src/shared/game/boss/arenaGround';
import { ArenaFightPageSchema, ArenaRoomSchema } from '../../src/shared/game/boss/arenaRoomRows';
import { ReturnProgram } from '../../src/shared/game/population/returnProgram';
import { SIM_CREATURE_RECIPE } from '../../src/test/game/creatureRecipe';
import { goldenKingModule } from '../helpers/goldenKingModule';
import room from './engine-lift/boss-room.json' with { type: 'json' };
import view from './engine-lift/kurgan-view.json' with { type: 'json' };
import { nalatiPin, titanPrograms } from './engine-lift/pins';
import { SIM_LEVEL } from './sim-level/level';

/**
 * HOST-AUDIT HA18 (ship-146): the Golden King's room on its brain encounter, for bots on the flat sim level. The rows
 * are the pinned Nalati product's (the King's page and portal, and the `golden-king` encounter row's brain, hazards and
 * floor, found as the room entry finds them); the sim level is flat at y = 0 and small, so the room comes down to it,
 * and the brain's program is the King's module (Nalati's `behaviour/goldenKing.as`) built for that origin. The room
 * runs `installArenaBrain`, the room entry's own path. Servers step on portable Math, as the module does.
 *
 *   const fight = kingRoom(host);   until(host, () => fight.boss.state === 'fight');   fight.fight.body();
 */
installPortableMath();
const king = v.parse(ArenaKingRowsSchema, (await nalatiPin.product.json<{ king: unknown }>(fightFile(nalatiPin.product, 'nalati.titan', 'fight'))).king);
const DX = 40, DY = -140, DZ = 95;
export const ORIGIN = { x: 0, y: 0, z: 0 }, CENTRE = { x: 0, y: 0, z: -3 };
const page = v.parse(ArenaFightPageSchema, king.page), admitted = v.parse(ArenaRoomSchema, { ...room, view });
export const fightRows = { ...page,
  profile: { ...king.profile, fight: { ...king.profile.fight, origin: ORIGIN } },
  maxZ: page.maxZ + DZ, respawn: [page.respawn[0] + DX, page.respawn[1] + DY, page.respawn[2] + DZ] satisfies [number, number, number],
  reward: [page.reward[0] + DX, page.reward[1] + DY, page.reward[2] + DZ] satisfies [number, number, number] };
export const roomRows = { ...admitted, origin: ORIGIN };
export const definition = { ...king.encounter, intro: 0.2, introShort: 0.1, reward: {} };
export const portalRows: ArenaRoomDoorRows['rows'] = king.portal;
export const ADDS = 8, KING = 'king';
export const LEVEL = { ...SIM_LEVEL, entities: [KING, ...Array.from({ length: ADDS }, (_, i) => `add.${String(i)}`)].map((id, i) => Object.assign(structuredClone(SIM_CREATURE_RECIPE), { id, at: { x: 30 + i, y: 0, z: 30 } })) };

// the encounter row the product's room entry names, as `arenaEntryBrain` reads it
// HOST-AUDIT HA18 (lane f114-pins2): the room row as the product stands it (its `server/boss` row, or its encounter's stand)
const file = fightFile(nalatiPin.product, 'nalati.king', 'file');
export const pinned = arenaEntryBrain(nalatiPin.product, await nalatiPin.product.json(file));
export const kingModule = await goldenKingModule(pinned.brain, ORIGIN);
const floor: Floor = { ...pinned.floor, at: [ORIGIN.x, ORIGIN.y, ORIGIN.z] };

/** The way in from the surface at `entrance`, each player's own, by the King's row and its program. */
export const portalOf = (host: SimHost, entrance: ArenaRoomDoorRows['entrance']): ArenaRoomDoorRows => ({ rows: portalRows, program: ReturnProgram.native(host, titanPrograms.rules), entrance });
const UNPAID = { defeated: false, rewardTaken: false, kills: 0 };

/** The King's room on `host`: the fight, the room's ground, and what the room was told (the door, who came back, the orb laid out). */
export function kingRoom(host: SimHost, { portal, record = UNPAID }: { readonly portal?: ArenaRoomDoorRows; readonly record?: Readonly<typeof UNPAID> } = {}) {
  let adds = 0, rewards = 0; const seal: boolean[] = [], returned: string[] = [];
  const body = (id: string): ArenaEntryBody => {
    const actor = host.entities.get(id); if (actor === undefined) throw new Error('No body');
    return Object.assign(actor, { hidden: false }) as ArenaEntryBody;
  };
  const fight = installArenaBrain(host, { step: 'room.king', room: roomRows, definition, page: fightRows, ...(portal === undefined ? {} : { portal }),
    brain: { ...pinned, floor, program: target => kingModule.program(target) } }, {
    spawnBody: () => { const actor = body(KING); actor.place(0, -5, 0); return actor; },
    spawnAdd: (_i, x, z, yaw) => { const actor = body(`add.${String(adds++ % ADDS)}`); actor.place(x, z, yaw); return actor; },
    retire: actor => { actor.hidden = true; }, find: id => host.entities.get(id) === undefined ? null : body(id),
    seal: on => { seal.push(on); }, saved: { ...record }, persist: () => undefined, spawnReward: () => { rewards++; }, returned: (player: PlayerSim) => { returned.push(player.id); } });
  return { ...fight, ground: new ArenaRoomGround(roomRows), seal, returned, rewards: () => rewards };
}
