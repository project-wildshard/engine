/**
 * HOST-AUDIT HA19: a quest section's place guides (`quests/quests` `placeGuides`). A place guide points its player toward
 * the nearest place on the page they have not found yet: while they move slower than `idleSpeed` m/s for `idle` seconds, or
 * wander `wander` seconds finding no new place, it asks toward it (`cooldown` seconds between two asks, `retry` after one
 * nothing could answer), only while the player stands at or below `below` m. The quest page's places are the points (its
 * discovery), and each ask is lent to the page's view programs as `quest.placeGuides.<id>` (`requests`, and the asked
 * place's `x` and `z`), or flies the page's ambient flock where it has one. Presentation only: it sets no flag.
 *
 * It replaces a discovery file's `guide` and a quest page's guide system and height. Read off the rows, so the engine reads
 * them on a format pin that has none.
 */
import * as v from 'valibot';

/** A place guide row as the page reads it. */
export interface PlaceGuideRow {
  readonly id: string; readonly wander: number; readonly idle: number; readonly idleSpeed: number;
  readonly cooldown: number; readonly retry: number; readonly below?: number | undefined;
}
const seconds = v.pipe(v.number(), v.finite(), v.minValue(0));
const PlaceGuideRowSchema: v.GenericSchema<unknown, PlaceGuideRow> = v.looseObject({
  id: v.pipe(v.string(), v.minLength(1), v.maxLength(128)), wander: seconds, idle: seconds, idleSpeed: seconds, cooldown: seconds, retry: seconds,
  below: v.optional(v.pipe(v.number(), v.finite())),
});

/** The name a place guide's asks are lent under, and its frame system's id. */
export const placeGuideSource = (row: Pick<PlaceGuideRow, 'id'>): string => `quest.placeGuides.${row.id}`;

/** The `placeGuides` rows of a quest section (none on a format that has no such field). */
export function placeGuideRows(quests: unknown): readonly PlaceGuideRow[] {
  const rows: unknown = typeof quests === 'object' && quests !== null ? Reflect.get(quests, 'placeGuides') : undefined;
  if (rows === undefined) return [];
  const parsed = v.parse(v.pipe(v.array(PlaceGuideRowSchema), v.maxLength(64)), rows);
  if (new Set(parsed.map(row => row.id)).size !== parsed.length) throw new Error('Place guide ids repeat');
  return parsed;
}
