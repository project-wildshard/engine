import type { SimHost } from '@wildshard/engine/sim';
import type { NpcDialogueRow } from '@wildshard/format/npcs';
import { lineFor } from '@wildshard/engine/quest/core';
import { questBooks } from '@wildshard/engine/quest/players';
import { actRoutes } from '@wildshard/engine/sim/actRoutes';

/** How far past a talk's own prompt a finished reading still counts: walking off closes it, a beat late (the chapters' slack). */
const TALK_SLACK = 2;

/** A quest host's speaker, where its prompt stands. */
export interface SpokenPerson { readonly kind: string; readonly prompt: { readonly x: number; readonly z: number; readonly radius: number } }

/**
 * meta QA 12-01 row 4 (t24's zone reviews): a quest host's talks read on the page, and the page sends what a reading raised
 * as `story:<flag>`. Only the chapters answered `story`, so a quest-host shard's server dropped it (Pine Hollow:
 * `talked:ranger`, `errand:asked`) and the page took the server's word a second later: the main quest never started.
 * The server now takes a flag the current line of a speaker the player stands at sets, as that player's own, like the
 * chapters' `spoke`. Any other story flag goes on to the route that stood before.
 */
export function acceptSpokenFlags(host: SimHost, speakers: Readonly<Record<string, NpcDialogueRow>>, people: readonly SpokenPerson[]): void {
  const talks = people.flatMap(person => {
    const npc = speakers[person.kind];
    return npc === undefined ? [] : [{ npc, at: person.prompt, reach: person.prompt.radius + TALK_SLACK }];
  });
  const offered = new Set(talks.flatMap(({ npc }) => npc.dialogue.flatMap(line => line.sets ?? [])));
  if (offered.size === 0) return;
  const books = questBooks(host), routes = actRoutes(host), before = routes.story;
  routes.story = (player, flag) => {
    const body = host.players.get(player);
    if (body !== undefined && offered.has(flag)) {
      const book = books.of(player);
      for (const { npc, at, reach } of talks) {
        if (Math.hypot(body.position.x - at.x, body.position.z - at.z) > reach) continue;
        if (lineFor(npc, book.flags)?.sets?.includes(flag) === true) { book.flags.set(flag); return; }
      }
    }
    before?.(player, flag);
  };
}
