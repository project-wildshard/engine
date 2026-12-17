// HOST-AUDIT HA17: the page's riding session from a species `mount` row (format creature-mount-session). A zone with a
// mount writes its session there in place of a `riding.session` plan row with its file and a `taming.entry` row; the
// session's speeds, thrown hit and roads are the mount's own `gaits`, `thrown` and `roads` (a `world/tags` tag).
import type { Shardfile } from '@wildshard/format/shardSchema';
import type { ClientRidingSessionRows } from '@wildshard/format/riding';
import { parsePlaceTags } from '@wildshard/format/placeTags';
import type { RoadXZ } from './physics';

type SpeciesRow = Shardfile['rows']['species'][number];
type MountRow = NonNullable<SpeciesRow['mount']>;
/** A species row's mount session. */
export type MountSessionRows = NonNullable<MountRow['session']>;
/** The session rows the page rides by: a session file's, with the mount's speeds, thrown hit and roads filled in. */
export type RideSessionRows = Omit<ClientRidingSessionRows, 'profile' | 'roads'> & {
  readonly profile: NonNullable<ClientRidingSessionRows['profile']>; readonly roads: NonNullable<ClientRidingSessionRows['roads']>;
};
/** HA17 (ha17-4 delete): the page rows a mount session stands in. They are the engine's own: the format has no
 *  `riding.session` or `taming.entry` plan kind, so a plan cannot name them. */
export interface MountRidingRow { readonly kind: 'riding.session'; readonly owner?: string }
export interface MountTamingRow { readonly kind: 'taming.entry'; readonly riding: string; readonly publish: string; readonly object?: string }
export type MountPlanRow = MountRidingRow | MountTamingRow;

/** HA17: the road lines a `world/tags` tag's links draw, in declared order: a link from the last one's end extends it. */
export function taggedRoads(section: unknown, tag: string): RoadXZ[][] {
  if (section === undefined) return [];
  // a road is laid on world points (format's mount rule): a point riding a mover or piece is in its frame, and no road
  const tags = parsePlaceTags(section), riding = new Set((tags.points ?? []).filter(row => row.on !== undefined).map(row => row.id));
  const at = new Map((tags.points ?? []).map(row => [row.id, row.at] as const));
  const lines: RoadXZ[][] = []; let line: RoadXZ[] | null = null, end: string | null = null;
  for (const link of tags.links ?? []) {
    if (!(link.tags ?? []).includes(tag) || riding.has(link.from) || riding.has(link.to)) continue;
    const from = at.get(link.from), to = at.get(link.to);
    if (from === undefined || to === undefined) throw new Error(`A road link names an unknown point (${link.from}, ${link.to})`);
    if (line === null || end !== link.from) { line = [[from[0], from[2]]]; lines.push(line); }
    line.push([to[0], to[2]]); end = link.to;
  }
  return lines;
}

/** The shard's mount session (the format admits one a shard) with its species and mount rows, or null. */
export function mountSessionOf(shard: Pick<Shardfile, 'rows'>): { readonly species: SpeciesRow; readonly mount: MountRow; readonly session: MountSessionRows } | null {
  for (const species of shard.rows.species) {
    const mount = species.mount, session = mount?.session;
    if (mount !== undefined && session !== undefined) return { species, mount, session };
  }
  return null;
}

/** A mount's ride speeds (trot and canter, when it has none, at the gait below), its thrown hit (or its session's, for a
 *  mount whose server never throws its rider) and its road lines. */
export function mountRideProfile(mount: MountRow, tags: unknown): Pick<RideSessionRows, 'profile' | 'roads'> {
  const { walk, gallop } = mount.gaits, trot = mount.gaits.trot ?? walk, canter = mount.gaits.canter ?? trot;
  const thrown = mount.thrown ?? mount.session?.thrown;
  if (thrown === undefined) throw new Error('A ride session needs a thrown hit');
  const roads = mount.roads === undefined ? [] : taggedRoads(tags, mount.roads).map(line => line.map(([x, z]): [number, number] => [x, z]));
  return { profile: { speeds: { walk, trot, canter, gallop }, thrownDamage: thrown.damage, thrownLabel: thrown.label }, roads };
}

/** The page's session rows: the shard's mount session, with the mount's speeds, thrown hit and roads. */
export function pageRidingRows(shard: Pick<Shardfile, 'rows'>, tags: unknown): RideSessionRows {
  const at = mountSessionOf(shard);
  if (at === null) throw new Error('A riding session needs a mount session');
  const { session } = at, ride = mountRideProfile(at.mount, tags);
  return { preset: session.preset, programs: session.programs, profile: ride.profile, roads: ride.roads, rest: session.rest,
    taming: { binding: session.taming.binding, rail: session.taming.rail }, naming: session.naming };
}

/** HOST-AUDIT HA17: the rows a species mount's page session rides as: the riding session under its owner, and its taming
 *  published as the old `taming.entry` row did. */
export function mountPlanRows(shard: Pick<Shardfile, 'rows'>): readonly MountPlanRow[] {
  const at = mountSessionOf(shard); if (at === null) return [];
  const { owner, taming } = at.session;
  const riding: MountRidingRow = owner === undefined ? { kind: 'riding.session' } : { kind: 'riding.session', owner };
  if (owner === undefined || taming.publish === undefined) return [riding];
  return [riding, { kind: 'taming.entry', riding: owner, publish: taming.publish, ...taming.object === undefined ? {} : { object: taming.object } }];
}
