import type { NetClient } from '@wildshard/engine/net/client';
import { ANIMAL_CLASS, PLAYER_CLASS } from '@wildshard/engine/net/netSchemas';

/** Fill the projection's requested kinds in one pass over the rows near the player. */
export function countNetCreatures(client: NetClient | null, counts: Map<string, number>): void {
  if (counts.size === 0) return;
  for (const kind of counts.keys()) counts.set(kind, 0);
  if (client === null || client.latest === null) return;
  const frame = client.latest;
  for (const info of client.entities.values()) {
    if (info.cls.cls !== ANIMAL_CLASS.cls) continue;
    const kind = info.initial['kind'];
    if (typeof kind !== 'string') continue;
    const count = counts.get(kind);
    if (count !== undefined && client.field(frame, info.handle, 'alive') === true) counts.set(kind, count + 1);
  }
}

/** HA7: each living creature and player row near this player, by its ground x, z (a body-stamped world field). */
export function eachNetBody(client: NetClient | null, each: (x: number, z: number) => void): void {
  if (client === null || client.latest === null) return;
  const frame = client.latest;
  for (const info of client.entities.values()) {
    const animal = info.cls.cls === ANIMAL_CLASS.cls;
    if (!animal && info.cls.cls !== PLAYER_CLASS.cls) continue;
    if (animal && client.field(frame, info.handle, 'alive') !== true) continue;
    const x = client.field(frame, info.handle, 'x'), z = client.field(frame, info.handle, 'z');
    if (typeof x === 'number' && typeof z === 'number') each(x, z);
  }
}
