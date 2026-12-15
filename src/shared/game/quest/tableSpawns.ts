// HOST-AUDIT HA19 (format 0.117): a quest's spawn script as each page hears it, as a quest table `spawns` row. Read by
// a `quest.spawns` client row that names it (`spawn`), it is the runtime file's `spawns` as the page used them: each
// cue with a sound plays it, a cue with none is the page moment (`quest.spawns.<owner>`, kind 1) a view module draws.
// The old puff look (colour, count, burst) has no home and is dropped, so the legacy dome views draw no puff for it.
import type { QuestSpawnPageRows } from '@wildshard/format/questSteps';

/** One `quests/quests` spawn, as the format admits it (`quest-table.ts` `QuestSpawn`). */
interface TableSpawn {
  readonly id: string; readonly quest: string; readonly script: string; readonly channel: number;
  readonly limit: QuestSpawnPageRows['limit']; readonly complete: QuestSpawnPageRows['complete'];
  readonly cues: readonly { readonly id: number; readonly sound?: string }[];
}
/** The page's spawn rows, with no puff look. */
export type TableQuestSpawnPage = Omit<QuestSpawnPageRows, 'puffs'> & { readonly puffs?: QuestSpawnPageRows['puffs'] };

/** The table's spawn `id` as the page reads it; a missing table or row refuses by name. */
export function tableQuestSpawn(section: unknown, id: string): TableQuestSpawnPage {
  const spawns = (section as { quests?: { spawns?: readonly TableSpawn[] } } | undefined)?.quests?.spawns ?? [];
  const row = spawns.find(spawn => spawn.id === id);
  if (row === undefined) throw new Error(`Quest spawns name table spawn ${id}, which quests/quests does not declare`);
  return { quest: row.quest, script: row.script, channel: row.channel, limit: row.limit, complete: row.complete,
    cues: row.cues.map(cue => cue.sound === undefined ? { id: cue.id, kind: 'puff' as const } : { id: cue.id, kind: 'sound' as const, name: cue.sound }) };
}
