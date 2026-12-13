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

/** An old original's own `respawn` (`combat.encounter-respawn`, format 0.110 and before), when it is a pose. */
function ownRespawn(row: { readonly respawn?: unknown }): Respawn | undefined {
  const own = row.respawn;
  if (typeof own !== 'object' || own === null) return undefined;
  const { at, yaw } = own as { at?: unknown; yaw?: unknown };
  if (!Array.isArray(at) || at.length !== 3 || !at.every(n => typeof n === 'number' && Number.isFinite(n))) return undefined;
  if (typeof yaw !== 'number' || !Number.isFinite(yaw)) return undefined;
  return { at: [at[0] as number, at[1] as number, at[2] as number], yaw };
}

/** HOST-AUDIT HA29: the shard's encounters, each retrying at the `world/waypoints` respawn post naming it. A live
 *  original from before the posts (no engine pin, no grid cell, stored on the catalogue) still carries its row's own
 *  `respawn`, so a row no post names keeps that one; with neither it is refused by name. */
export function postedEncounters(shard: Shardfile, sections: ReadonlyMap<string, unknown> = outputDescriptor(shard)?.sections ?? new Map()): PostedEncounter[] {
  const rows: readonly (EncounterRow & { readonly respawn?: unknown })[] = shard.encounters;
  let posts: ReturnType<typeof sectionWaypoints> | undefined;
  return rows.map((row): PostedEncounter => {
    const post = (posts ??= sectionWaypoints(shard.spawn, sections)).encounterRespawn(row.id);
    const respawn: Respawn | undefined = post === undefined ? ownRespawn(row) : { at: [post.pose.x, post.pose.y, post.pose.z], yaw: post.pose.yaw };
    if (respawn === undefined) throw new Error(`Encounter ${row.id}: no world/waypoints respawn post names it`);
    const { respawn: _old, ...kept } = row;
    return Object.assign(structuredClone(kept), { respawn });
  });
}

/** Bind the existing declared boss panel; headless hosts omit HUD handles without importing DOM/rendering. */
export function installDeclaredEncounters(sim: SimHost, rows: readonly PhaseEncounterSpec[], ports: (id: string) => Omit<PhaseEncounterPorts, 'presentation'>, hud?: Pick<DeclaredHudHandles, 'bosses'>, decisionOwned: ReadonlySet<string> = new Set()): ReadonlyMap<string, PhaseEncounter> {
  const result = new Map<string, PhaseEncounter>();
  // HA18 (format 0.98): a `scripted` fight waits for its decision row's begin verb (`ENCOUNTER_BEGIN_VERB`); one no decision
  // row owns could never begin, so it is refused by name
  for (const row of rows) if (row.scripted === true && !decisionOwned.has(row.id)) throw new Error(`Encounter ${row.id} is scripted, and no decision row binds it to begin it`);
  // each row keeps the retry place `postedEncounters` read from its post (the format no longer carries one)
  const checked: PhaseEncounterSpec[] = v.parse(EncountersSchema, rows).map((row, at) => {
    const spec = rows[at]; if (spec === undefined) throw new Error('Missing encounter row');
    return Object.assign(row, { respawn: spec.respawn });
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
