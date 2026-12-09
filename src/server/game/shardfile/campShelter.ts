// HOST-AUDIT HA15 (G8): a camp's shelter. While its weather bands hold (the published sky's channels, as a spawn's `when`
// reads them), each of the camp's standing bodies walks to the nearest `world/tags` point carrying one of its tags within
// `reach` of it, and waits there. Once the weather has stayed clear for `back` seconds (at once by default) the bodies are
// let go, and their brains and leashes take them home. A body with no tagged place in reach stays with its brain.
//
// It runs after the brains, so it steers over them, as the leash does. The camp's state is not saved: a restored room
// reads the weather again on its first step, and a held body walks back to its place.
import type { Shardfile } from '@wildshard/format/shardSchema';
import type { SimHost } from '@wildshard/engine/sim';
import { campOf } from '../../../shared/game/shardfile/creatureCamps';
import { PlaceTagIndex, type PlacePose } from '../../../shared/game/shardfile/placeTags';
import { spawnAbsent } from './declaredSpawnWhen';

/** The step that walks sheltering bodies. */
export const SHELTER_STEP = 'data.camp.shelter';
/** How close to its place a body stops (metres). */
const AT_PLACE = 1.5;

interface Band { readonly channel: string; readonly min?: number; readonly max?: number }
const inBand = (value: number, band: Band): boolean => value >= (band.min ?? -Infinity) && value <= (band.max ?? Infinity);

/** Install the shelters of the camps that declare one; null when none does. `channel` reads a weather channel's value. */
export function installCampShelter(host: SimHost, shard: Pick<Shardfile, 'creatures'>, spawns: readonly { readonly id: string }[], channel: (id: string) => number, tagsSection: unknown): { readonly sheltering: () => ReadonlySet<string> } | null {
  const camps = (shard.creatures.camps ?? []).filter(row => row.shelter !== undefined);
  if (camps.length === 0) return null;
  const tags = new PlaceTagIndex(tagsSection);
  const plans = camps.map(camp => {
    const shelter = camp.shelter; if (shelter === undefined) throw new Error('Missing camp shelter');
    const places: PlacePose[] = shelter.tags.flatMap(tag => tags.pointsTagged(tag).map(point => point.pose));
    const bodies = spawns.flatMap(row => campOf(shard, row.id)?.camp.id === camp.id ? [row.id] : []);
    return { shelter, places, bodies, on: false, clearSince: Number.NaN };
  });
  const sheltering = new Set<string>();
  host.onStep(SHELTER_STEP, () => {
    const now = host.clock.now;
    sheltering.clear();
    for (const plan of plans) {
      if (plan.shelter.weather.every(band => inBand(channel(band.channel), band))) { plan.on = true; plan.clearSince = Number.NaN; }
      else if (plan.on) {
        if (Number.isNaN(plan.clearSince)) plan.clearSince = now;
        if (now - plan.clearSince >= (plan.shelter.back ?? 0)) plan.on = false;
      }
      if (!plan.on || plan.places.length === 0) continue;
      for (const id of plan.bodies) {
        const body = host.entities.get(id); if (body === undefined || !body.alive || spawnAbsent(body)) continue;
        let best: PlacePose | undefined, far = plan.shelter.reach;
        for (const place of plan.places) {
          const d = Math.hypot(place.x - body.position.x, place.z - body.position.z);
          if (d <= far) { far = d; best = place; }
        }
        if (best === undefined) continue;
        sheltering.add(id);
        body.cancelAttack();
        if (far > AT_PLACE) body.setMotion(Math.atan2(best.x - body.position.x, best.z - body.position.z), Math.max(1, body.speed), 4);
        else body.setMotion(body.yaw, 0, 2);
      }
    }
  });
  return { sheltering: () => sheltering };
}
