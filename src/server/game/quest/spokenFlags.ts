import type { SimHost } from '@wildshard/engine/sim';
import type { NpcDialogueRow } from '@wildshard/format/npcs';
import { lineFor } from '@wildshard/engine/quest/core';
import { questBooks } from '@wildshard/engine/quest/players';
import { actRoutes } from '@wildshard/engine/sim/actRoutes';
import { TALKED_ACT } from '@wildshard/engine/net/acts';

/** How far past a talk's own prompt a finished reading still counts: walking off closes it, a beat late (the chapters' slack). */
const TALK_SLACK = 2;

/** A speaker a page's finished talk is judged against: where it stands, how far a reading still counts, and its lines. */
export interface QuestSpeaker { readonly kind: string; readonly at: SpokenPerson['prompt']; readonly reach: number; readonly npc: NpcDialogueRow }
const speakerLoans = new WeakMap<SimHost, readonly QuestSpeaker[]>();
/** HA19 quest-chain: a host's speakers, as `acceptSpokenFlags` judges them, so a driver talks as a page would. */
export function questSpeakers(host: SimHost): readonly QuestSpeaker[] { return speakerLoans.get(host) ?? []; }

/** A quest host's speaker, where its prompt stands. */
export interface SpokenPerson { readonly kind: string; readonly prompt: { readonly x: number; readonly z: number; readonly radius: number } }

/**
 * meta QA 12-01 row 4 (t24's zone reviews): a quest host's talks read on the page, and the page sends what a reading raised
 * as `story:<flag>`. Only the chapters answered `story`, so a quest-host shard's server dropped it (one zone:
 * `talked:ranger`, `errand:asked`) and the page took the server's word a second later: the main quest never started.
 * The server now takes a flag the current line of a speaker the player stands at sets, as that player's own, like the
 * chapters' `spoke`. Any other story flag goes on to the route that stood before.
 */
export function acceptSpokenFlags(host: SimHost, speakers: Readonly<Record<string, NpcDialogueRow>>, people: readonly SpokenPerson[]): void {
  const talks = people.flatMap(person => {
    const npc = speakers[person.kind];
    return npc === undefined ? [] : [{ kind: person.kind, npc, at: person.prompt, reach: person.prompt.radius + TALK_SLACK }];
  });
  speakerLoans.set(host, talks); host.scope.onDispose(() => { speakerLoans.delete(host); });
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

/**
 * meta QA 12-01 row 7: a quest host's talk steps (one zone's miller pays `errand:paid`, three ribbons and four resin) ran
 * only when the server's own reading finished, and a page reads its talks itself: it pressed the prompt once, as
 * `<speaker>.talk`, not the host's `talk.<speaker>`, and sent no press per line, so the server's reading never opened or
 * finished. A page now says `<speaker>.talked` when its talk finishes, after the flags the talk raised; a player who stands
 * at that speaker then has the talk's steps run on the server, as the server's own reading would.
 */
export function acceptFinishedTalks(host: SimHost, people: readonly SpokenPerson[], talked: (player: string, kind: string) => void): void {
  const routes = actRoutes(host);
  for (const person of people) routes.claims.set(`${person.kind}${TALKED_ACT}`, player => {
    const body = host.players.get(player), reach = person.prompt.radius + TALK_SLACK;
    if (body === undefined || Math.hypot(body.position.x - person.prompt.x, body.position.z - person.prompt.z) > reach) return;
    talked(player, person.kind);
  });
}
