import * as v from 'valibot';
import { EncountersSchema } from '@wildshard/format/encounters';
import { PhaseEncounter, type PhaseEncounterPorts, type PhaseEncounterSpec } from '@wildshard/engine/ai/phases';
import type { SimHost } from '@wildshard/engine/sim';
import type { DeclaredHudHandles } from '@wildshard/engine/ui/declared';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { sectionWaypoints } from '../../../shared/game/shardfile/waypoints';
import { outputDescriptor } from '../../../shared/game/shardfile/outputDescriptor';

type EncounterRow = Shardfile['encounters'][number];
/** Where a fight's fallen stand up: the pose of the `world/waypoints` respawn post naming the fight. */
interface Respawn { at: [number, number, number]; yaw: number }
/** An encounter row with its retry place known. */
export type PostedEncounter = Omit<EncounterRow, 'respawn'> & { respawn: Respawn };

/** HOST-AUDIT HA29 (the D step): the shard's encounters, each retrying at the `world/waypoints` respawn post naming it.
 *  A row's own `respawn` (`combat.encounter-respawn`) is no longer read: format 0.113 refuses it, and its chain step
 *  `ha29-spawn-posts` lifts an old original's own place into a post (an old live original's served copy too). One with
 *  no post is refused by name. */
export function postedEncounters(shard: Shardfile, sections: ReadonlyMap<string, unknown> = outputDescriptor(shard)?.sections ?? new Map()): PostedEncounter[] {
  const rows: readonly (EncounterRow & { readonly respawn?: unknown })[] = shard.encounters;
  let posts: ReturnType<typeof sectionWaypoints> | undefined;
  return rows.map((row): PostedEncounter => {
    const post = (posts ??= sectionWaypoints(shard.spawn, sections)).encounterRespawn(row.id);
    if (post === undefined) throw new Error(`Encounter ${row.id}: no world/waypoints respawn post names it`);
    const { respawn: _old, ...kept } = row;
    const respawn: Respawn = { at: [post.pose.x, post.pose.y, post.pose.z], yaw: post.pose.yaw };
    return Object.assign(structuredClone(kept), { respawn });
  });
}

/** Bind the existing declared boss panel; headless hosts omit HUD handles without importing DOM/rendering. */
export function installDeclaredEncounters(sim: SimHost, rows: readonly PhaseEncounterSpec[], ports: (id: string) => Omit<PhaseEncounterPorts, 'presentation'>, hud?: Pick<DeclaredHudHandles, 'bosses'>, decisionOwned: ReadonlySet<string> = new Set()): ReadonlyMap<string, PhaseEncounter> {
  const result = new Map<string, PhaseEncounter>();
  // HA18 (format 0.98): a `scripted` fight waits for its decision row's begin verb (`ENCOUNTER_BEGIN_VERB`); one no decision
  // row owns could never begin, so it is refused by name
  for (const row of rows) if (row.scripted === true && !decisionOwned.has(row.id)) throw new Error(`Encounter ${row.id} is scripted, and no decision row binds it to begin it`);
  // each row keeps the retry place `postedEncounters` read from its post. The format no longer carries one (HA29, format
  // 0.113 refuses the key), so the row is checked without it and the place is put back after, just before `phases`,
  // where 0.112's schema kept it: a room's state walks the row's keys in order, and Ring 1's digests read that order
  const checked: PhaseEncounterSpec[] = v.parse(EncountersSchema, rows.map(({ respawn: _place, ...row }) => row)).map((row, at) => {
    const spec = rows[at]; if (spec === undefined) throw new Error('Missing encounter row');
    const keys = Object.entries(row).flatMap(([key, value]): [string, unknown][] => key === 'phases' ? [['respawn', spec.respawn], [key, value]] : [[key, value]]);
    return Object.fromEntries(keys) as unknown as PhaseEncounterSpec;
  });
  for (const row of checked) {
    if (!sim.entities.has(row.entity) || sim.adapters.has(`encounter.${row.id}`)) throw new Error('Missing actor or already installed encounter');
    const panel = row.panel === null ? undefined : hud?.bosses.get(row.id);
    if (hud && row.panel !== null && !panel) throw new Error('Missing declared boss panel');
    if (panel && (panel.definition.name !== row.name || panel.definition.title !== row.title || panel.definition.retryTitle !== row.retry)) throw new Error('Boss panel and encounter labels differ');
  }
  for (const row of checked) {
    const panel = row.panel === null ? undefined : hud?.bosses.get(row.id);
    result.set(row.id, new PhaseEncounter(sim, row, { ...ports(row.id), ...(panel ? { presentation: panel.presentation } : {}) }, decisionOwned.has(row.id)));
  }
  return result;
}
