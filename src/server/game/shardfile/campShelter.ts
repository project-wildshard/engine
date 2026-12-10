// HOST-AUDIT HA15 (G8): a camp's shelter. While its weather bands hold (the published sky's channels, as a spawn's `when`
// reads them), each of the camp's standing bodies walks to the nearest shelter within `reach` of it, and waits there: a
// `world/tags` point carrying one of its tags, or with `models` a placement of a `models/library` row whose shelter is one
// of those kinds (a roof, a tree's crown) at least `share`. Bodies sharing one place stand `spread` metres from it round a ring, never past a model's own shelter radius. Once the weather has stayed clear for `back` seconds (at once by default) the bodies are
// let go, and their brains and leashes take them home. A body with no tagged place in reach stays with its brain.
//
// It runs after the brains, so it steers over them, as the leash does. The camp's state is not saved: a restored room
// reads the weather again on its first step, and a held body walks back to its place.
import type { Shardfile } from '@wildshard/format/shardSchema';
import type { SimHost } from '@wildshard/engine/sim';
import { campOf } from '../../../shared/game/shardfile/creatureCamps';
import { PlaceTagIndex, type PlacePose } from '../../../shared/game/shardfile/placeTags';
import { spawnAbsent } from './declaredSpawnWhen';
import { climateShelters } from '../../../shared/game/weather/climateCover';
import type { ModelLibrary } from '@wildshard/format/modelLibrary';

/** The step that walks sheltering bodies. */
export const SHELTER_STEP = 'data.camp.shelter';
/** How close to its place a body stops (metres). */
const AT_PLACE = 1.5;

interface Band { readonly channel: string; readonly min?: number; readonly max?: number }
const inBand = (value: number, band: Band): boolean => value >= (band.min ?? -Infinity) && value <= (band.max ?? Infinity);

/** Install the shelters of the camps that declare one; null when none does. `channel` reads a weather channel's value. */
export function installCampShelter(host: SimHost, shard: Pick<Shardfile, 'creatures'>, spawns: readonly { readonly id: string }[], channel: (id: string) => number, tagsSection: unknown,
  placed?: { readonly library: unknown; readonly scenes: unknown }): { readonly sheltering: () => ReadonlySet<string> } | null {
  const camps = (shard.creatures.camps ?? []).filter(row => row.shelter !== undefined);
  if (camps.length === 0) return null;
  const tags = new PlaceTagIndex(tagsSection);
  const scenes = placed?.scenes as { readonly placements?: readonly unknown[] } | undefined;
  const models = camps.some(camp => camp.shelter?.models !== undefined) ? climateShelters(placed?.library as ModelLibrary | undefined, scenes?.placements ?? []) : [];
  const plans = camps.map(camp => {
    const shelter = camp.shelter; if (shelter === undefined) throw new Error('Missing camp shelter');
    const kinds = shelter.models?.kinds ?? [], least = shelter.models?.share ?? 0;
    // a placed model's shelter carries its size (`radius`, the row's footprint at the pose's scale); a tagged point has none
    const places: { readonly x: number; readonly z: number; readonly radius?: number }[] = [...shelter.tags.flatMap(tag => tags.pointsTagged(tag).map((point): PlacePose => point.pose)),
      ...models.filter(model => kinds.includes(model.kind) && model.share >= least)];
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
      const chosen: { readonly id: string; readonly place: { readonly x: number; readonly z: number; readonly radius?: number } }[] = [];
      for (const id of plan.bodies) {
        const body = host.entities.get(id); if (body === undefined || !body.alive || spawnAbsent(body)) continue;
        let best: { readonly x: number; readonly z: number; readonly radius?: number } | undefined, far = plan.shelter.reach;
        for (const place of plan.places) {
          const d = Math.hypot(place.x - body.position.x, place.z - body.position.z);
          if (d <= far) { far = d; best = place; }
        }
        if (best !== undefined) chosen.push({ id, place: best });
      }
      const spread = plan.shelter.spread ?? 0;
      for (const { id, place } of chosen) {
        const body = host.entities.get(id); if (body === undefined) continue;
        // the k-th of m bodies at one place stands `spread` from it at k/m of a turn (one alone stands on it)
        const mates = chosen.filter(row => row.place === place), k = mates.findIndex(row => row.id === id), a = Math.PI * 2 * k / mates.length;
        // HOST-AUDIT HA15: under a model the ring stays inside its shelter, so no body stands out in the rain
        const r = mates.length > 1 ? Math.min(spread, place.radius ?? spread) : 0, x = place.x + r * Math.sin(a), z = place.z + r * Math.cos(a);
        const far = Math.hypot(x - body.position.x, z - body.position.z);
        sheltering.add(id);
        body.cancelAttack();
        if (far > AT_PLACE) body.setMotion(Math.atan2(x - body.position.x, z - body.position.z), Math.max(1, body.speed), 4);
        else body.setMotion(body.yaw, 0, 2);
      }
    }
  });
  return { sheltering: () => sheltering };
}
