import type { QuestWorld } from '@wildshard/format/questTable';
import type { SimHost } from '@wildshard/engine/sim';
import { floorBelow } from '@wildshard/engine/physics/query';
import { hostDay } from '../shardfile/declaredClimate';
import { worldNight } from '../../../shared/game/looks/worldDay';
import { scenePages } from '../../../shared/game/shardfile/scenePages';
import { hostWeatherChannel } from '../weather/wire';
import { hostPlayerXp } from '../shardfile/playerXp';
import type { QuestWorldPort } from '../../../shared/game/quest/questTable';

/** What a quest's world reads that another owner knows: whether a player rides, and whether a fight is on them. */
export interface QuestWorldOwners {
  readonly mounted?: (player: string) => boolean;
  readonly fighting?: (player: string) => boolean;
}

const inBand = (value: number, band: { readonly min?: number; readonly max?: number }): boolean => value >= (band.min ?? -Infinity) && value <= (band.max ?? Infinity);

/**
 * HOST-AUDIT HA19 (G11): a quest condition's `world` part on the server, read as a spawn's `when` reads it (HA15): the day's
 * one world-phase read, the sky's channels, water depth at the player, roof cover and the layer from `world/pages`, the
 * player's height, plus the water's level (`tide`), riding, the XP owner's level and a fight on the player. With no player
 * (a happening's own conditions) a player's parts hold.
 */
export function hostQuestWorld(host: SimHost, pagesSection: unknown, owners: QuestWorldOwners = {}): QuestWorldPort {
  const pages = scenePages(pagesSection);
  return {
    holds: (world: QuestWorld, id: string | undefined): boolean => {
      if (world.night !== undefined && world.night !== worldNight(hostDay(host), ['dusk', 'night'])) return false;
      if (world.phase !== undefined && !world.phase.includes(hostDay(host)?.dayPhase ?? 'day')) return false;
      if (world.weather !== undefined && !world.weather.every(band => inBand(hostWeatherChannel(host, band.channel), band))) return false;
      const player = id === undefined ? undefined : host.players.get(id);
      if (player === undefined) return true;
      const { x, y, z } = player.position, surface = host.water?.surfaceAt(x, z) ?? null;
      if (world.tide !== undefined && !inBand(surface ?? 0, world.tide)) return false;
      if (world.water !== undefined) {
        const floor = surface === null ? null : floorBelow(host.physics, x, z, Math.max(y, surface) + 1, 500) ?? y;
        if (!inBand(surface === null || floor === null ? 0 : Math.max(0, surface - floor), world.water)) return false;
      }
      if (world.height !== undefined && !inBand(y, world.height)) return false;
      if (world.indoor !== undefined && world.indoor !== pages.covered(x, y, z)) return false;
      if (world.layers !== undefined) { const layer = pages.layerAt(y)?.id; if (layer === undefined || !world.layers.includes(layer)) return false; }
      if (world.mounted !== undefined && world.mounted !== (owners.mounted?.(player.id) ?? false)) return false;
      if (world.level !== undefined && !inBand(hostPlayerXp(host)?.level(player.id) ?? 1, world.level)) return false;
      if (world.fighting !== undefined && world.fighting !== (owners.fighting?.(player.id) ?? false)) return false;
      return true;
    },
  };
}
