// HOST-AUDIT HA15 (G8): a camp's shelter. While its weather bands hold (the published sky's channels, as a spawn's `when`
// reads them), the camp picks the shelter nearest the centre of its standing bodies within `reach`: a `world/tags` point
// carrying one of its tags, or with `models` a placement of a `models/library` row whose shelter is one of those kinds (a
// roof, a tree's crown) at least `share`. It keeps that place until it lets go. Once the weather has stayed clear for `back`
// seconds (at once by default) the camp lets go and goes home: each body that sheltered is given its camp's home (the
// centre and reach of its bodies' own places) until it has stopped wandering there (within 1.5 m of that reach). A camp with no place in reach stays as it is.
//
// The shelter is a goal, never a steer: it tells a body's brain where to wander (`campShelterGoal`), as the old herd
// shelter moved a herd's wander goal. The brain still runs, so a sheltering deer still notices, flees and fights, and walks
// back in under the tree when it next wanders. A brain that does not wander (a pursuer, a diver, none) keeps its own ways.
// The goal is a disc round the place `spread` metres wide (1.5 m at least), never past a model's own shelter radius. A
// place past the camp's leash is not its own. A camp run by a group controller is refused (a controller takes no goal).
//
// The camp's state is not saved: a restored room reads the weather again on its first step and picks again; the bodies'
// brains carry their walks in their own saves.
import type { Shardfile } from '@wildshard/format/shardSchema';
import type { SimHost } from '@wildshard/engine/sim';
import { campOf } from '../../../shared/game/shardfile/creatureCamps';
import { PlaceTagIndex, type PlacePose } from '../../../shared/game/shardfile/placeTags';
import { spawnAbsent } from './declaredSpawnWhen';
import { climateShelters } from '../../../shared/game/weather/climateCover';
import type { ModelLibrary } from '@wildshard/format/modelLibrary';

/** The step that publishes the camps' shelter goals. */
export const SHELTER_STEP = 'data.camp.shelter';
/** The least radius of a goal (metres): a body arriving this near its spot is there. */
const AT_PLACE = 1.5;

/** Where a brain should wander: a disc of radius `r` round `x, z`. */
export interface ShelterGoal { readonly x: number; readonly z: number; readonly r: number }
interface Place { readonly x: number; readonly z: number; readonly radius?: number }
interface Band { readonly channel: string; readonly min?: number; readonly max?: number }
const inBand = (value: number, band: Band): boolean => value >= (band.min ?? -Infinity) && value <= (band.max ?? Infinity);

const published = new WeakMap<SimHost, ReadonlyMap<string, ShelterGoal>>();
/** The goal a camp's shelter gives this body now (to its shelter, or home after), or null when it gives none. */
export function campShelterGoal(host: SimHost, id: string): ShelterGoal | null {
  return published.get(host)?.get(id) ?? null;
}

/** Install the shelters of the camps that declare one; null when none does. `channel` reads a weather channel's value. */
export function installCampShelter(host: SimHost, shard: Pick<Shardfile, 'creatures'>,
  spawns: readonly { readonly id: string; readonly at: readonly number[]; readonly leash?: { readonly radius: number } | undefined }[],
  channel: (id: string) => number, tagsSection: unknown, placed?: { readonly library: unknown; readonly scenes: unknown }): { readonly sheltering: () => ReadonlySet<string> } | null {
  const camps = (shard.creatures.camps ?? []).filter(row => row.shelter !== undefined);
  if (camps.length === 0) return null;
  const tags = new PlaceTagIndex(tagsSection);
  const scenes = placed?.scenes as { readonly placements?: readonly unknown[] } | undefined;
  const models = camps.some(camp => camp.shelter?.models !== undefined) ? climateShelters(placed?.library as ModelLibrary | undefined, scenes?.placements ?? []) : [];
  const controllers = new Set((shard.creatures.groups ?? []).map(group => group.id));
  const plans = camps.map(camp => {
    const shelter = camp.shelter; if (shelter === undefined) throw new Error('Missing camp shelter');
    // a group controller drives its members itself and takes no wander goal: its camp could never shelter
    if (camp.brain !== null && controllers.has(camp.brain)) throw new Error(`Camp ${camp.id} shelters, but its group controller ${camp.brain} takes no shelter goal`);
    const kinds = shelter.models?.kinds ?? [], least = shelter.models?.share ?? 0;
    // a placed model's shelter carries its size (`radius`, the row's footprint at the pose's scale); a tagged point has none
    const rows = spawns.filter(row => campOf(shard, row.id)?.camp.id === camp.id);
    // home is where the camp's bodies stand: the centre of their places, as far round as the farthest
    const hx = rows.reduce((sum, row) => sum + (row.at[0] ?? 0), 0) / Math.max(1, rows.length), hz = rows.reduce((sum, row) => sum + (row.at[2] ?? 0), 0) / Math.max(1, rows.length);
    const home: ShelterGoal = { x: hx, z: hz, r: Math.max(AT_PLACE, ...rows.map(row => Math.hypot((row.at[0] ?? 0) - hx, (row.at[2] ?? 0) - hz))) };
    // the spread (1.5 m at least), never past a model's own shelter, so no wander point lies outside the cover
    const r = (place: Place): number => Math.min(Math.max(AT_PLACE, shelter.spread ?? AT_PLACE), place.radius ?? Infinity);
    // a place any body's leash would turn it back from (its whole goal, from the body's own spawn) is none of the camp's
    const places: readonly Place[] = [...shelter.tags.flatMap(tag => tags.pointsTagged(tag).map((point): PlacePose => point.pose)),
      ...models.filter(model => kinds.includes(model.kind) && model.share >= least)]
      .filter(place => rows.every(row => Math.hypot(place.x - (row.at[0] ?? 0), place.z - (row.at[2] ?? 0)) + r(place) <= (row.leash?.radius ?? Infinity)));
    return { shelter, places, bodies: rows.map(row => row.id), home, r, on: false, clearSince: Number.NaN, place: undefined as Place | null | undefined,
      sheltered: new Set<string>(), homing: new Set<string>() };
  });
  const sheltering = new Set<string>(), goals = new Map<string, ShelterGoal>();
  published.set(host, goals);
  host.onStep(SHELTER_STEP, () => {
    const now = host.clock.now;
    sheltering.clear(); goals.clear();
    for (const plan of plans) {
      if (plan.shelter.weather.every(band => inBand(channel(band.channel), band))) { plan.on = true; plan.clearSince = Number.NaN; }
      else if (plan.on) {
        if (Number.isNaN(plan.clearSince)) plan.clearSince = now;
        if (now - plan.clearSince >= (plan.shelter.back ?? 0)) {
          plan.on = false;
          // only the bodies this shelter sent out walk home (a body that fell and stood again since was never sent)
          for (const id of plan.sheltered) plan.homing.add(id);
          plan.sheltered.clear(); plan.place = undefined;
        }
      }
      const standing = plan.bodies.flatMap(id => { const body = host.entities.get(id); return body === undefined || !body.alive || spawnAbsent(body) ? [] : [{ id, body }]; });
      // a body that fell, or stands absent, is no longer this shelter's to send home
      for (const id of plan.sheltered) if (!standing.some(row => row.id === id)) plan.sheltered.delete(id);
      if (plan.on) {
        if (plan.place === undefined && standing.length > 0) {
          // the camp's centre now, as a herd's centre was: the nearest place to it within reach
          const cx = standing.reduce((sum, row) => sum + row.body.position.x, 0) / standing.length, cz = standing.reduce((sum, row) => sum + row.body.position.z, 0) / standing.length;
          let best: Place | null = null, far = plan.shelter.reach;
          for (const place of plan.places) {
            const d = Math.hypot(place.x - cx, place.z - cz);
            if (d <= far) { far = d; best = place; }
          }
          plan.place = best;
        }
        const place = plan.place;
        if (place !== null && place !== undefined) {
          // a new shelter replaces any walk home the last one left
          const goal: ShelterGoal = { x: place.x, z: place.z, r: plan.r(place) };
          plan.homing.clear();
          for (const { id } of standing) { goals.set(id, goal); sheltering.add(id); plan.sheltered.add(id); }
          continue;
        }
      }
      // let go: each body that sheltered walks home, and is its own again once there (or once it falls)
      for (const id of plan.homing) {
        const body = host.entities.get(id);
        // home and done wandering (a body still walking out to the tree may cross home on its way: it keeps the goal)
        if (body === undefined || !body.alive || spawnAbsent(body)
          || (Math.hypot(body.position.x - plan.home.x, body.position.z - plan.home.z) <= plan.home.r + AT_PLACE && body.state !== 'wander')) plan.homing.delete(id);
        else goals.set(id, plan.home);
      }
    }
  });
  return { sheltering: () => sheltering };
}
