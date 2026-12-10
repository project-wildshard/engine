import * as v from 'valibot';
import { EncountersSchema } from '@wildshard/format/encounters';
import { PhaseEncounter, type PhaseEncounterPorts, type PhaseEncounterSpec } from '@wildshard/engine/ai/phases';
import type { SimHost } from '@wildshard/engine/sim';
import type { DeclaredHudHandles } from '@wildshard/engine/ui/declared';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { sectionWaypoints } from '../../../shared/game/shardfile/waypoints';
import { outputDescriptor } from '../../../shared/game/shardfile/outputDescriptor';

type EncounterRow = Shardfile['encounters'][number];
type Respawn = NonNullable<EncounterRow['respawn']>;
/** An encounter row with its retry place known. */
export type PostedEncounter = Omit<EncounterRow, 'respawn'> & { respawn: Respawn };
// read loosely: the pinned format may still say every encounter names one
type LooseEncounter = Omit<EncounterRow, 'respawn'> & { respawn?: Respawn };
const namesOwn = (row: LooseEncounter): row is PostedEncounter => row.respawn !== undefined;

/** HOST-AUDIT HA29 (format 0.110: an encounter's `respawn` is optional): the shard's encounters, each that names no
 *  `respawn` retrying at the `world/waypoints` respawn post naming it. One with neither is refused by name. */
export function postedEncounters(shard: Shardfile, sections: ReadonlyMap<string, unknown> = outputDescriptor(shard)?.sections ?? new Map()): PostedEncounter[] {
  const rows: readonly LooseEncounter[] = shard.encounters;
  let posts: ReturnType<typeof sectionWaypoints> | undefined;
  return rows.map((row): PostedEncounter => {
    // a row that names its own keeps its identity (readers cache by it)
    if (namesOwn(row)) return row;
    const post = (posts ??= sectionWaypoints(shard.spawn, sections)).encounterRespawn(row.id);
    if (post === undefined) throw new Error(`Encounter ${row.id} names no respawn and no world/waypoints respawn post names it`);
    const respawn: Respawn = { at: [post.pose.x, post.pose.y, post.pose.z], yaw: post.pose.yaw };
    return Object.assign(structuredClone(row), { respawn });
  });
}

/** Bind the existing declared boss panel; headless hosts omit HUD handles without importing DOM/rendering. */
export function installDeclaredEncounters(sim: SimHost, rows: readonly PhaseEncounterSpec[], ports: (id: string) => Omit<PhaseEncounterPorts, 'presentation'>, hud?: Pick<DeclaredHudHandles, 'bosses'>, decisionOwned: ReadonlySet<string> = new Set()): ReadonlyMap<string, PhaseEncounter> {
  const result = new Map<string, PhaseEncounter>();
  // HA18 (format 0.98): a `scripted` fight waits for its decision row's begin verb (`ENCOUNTER_BEGIN_VERB`); one no decision
  // row owns could never begin, so it is refused by name
  for (const row of rows) if (row.scripted === true && !decisionOwned.has(row.id)) throw new Error(`Encounter ${row.id} is scripted, and no decision row binds it to begin it`);
  // each row keeps the retry place it came in with (format 0.110 parses a row's `respawn` as optional; `postedEncounters`
  // filled any the row left out)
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
