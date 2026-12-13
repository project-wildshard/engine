import type { Waypoints } from '@wildshard/format/waypoints';

// HOST-AUDIT HA29 (the D step): a fight retries at the `world/waypoints` respawn post naming it; an encounter row names no
// `respawn`. A test world's section: the start post at the shard's spawn, then one respawn post per fight.
export interface FightPost { readonly id: string; readonly at: readonly [number, number, number]; readonly yaw?: number }
export function encounterPosts(fights: readonly FightPost[], spawn: Readonly<{ x: number; y: number; z: number; yaw: number }> = { x: 0, y: 0, z: 0, yaw: 0 }): Waypoints {
  return { posts: [{ id: 'start', kind: 'respawn', at: [spawn.x, spawn.y, spawn.z], yaw: spawn.yaw, start: true },
    ...fights.map(fight => ({ id: `${fight.id}.respawn`, kind: 'respawn' as const, at: [fight.at[0], fight.at[1], fight.at[2]] as [number, number, number], yaw: fight.yaw ?? 0, encounter: fight.id }))] };
}
/** An existing `world/waypoints` section (a zone fixture's) with one more fight's respawn post. */
export function withFightPost(section: unknown, fight: FightPost): Waypoints {
  const posts = (section as Waypoints | undefined)?.posts ?? [];
  return { ...(section as Waypoints | undefined), posts: [...posts, { id: `${fight.id}.respawn`, kind: 'respawn', at: [fight.at[0], fight.at[1], fight.at[2]], yaw: fight.yaw ?? 0, encounter: fight.id }] };
}
