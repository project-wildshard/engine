import { parse } from 'valibot';
import { PlayerLevelsSchema } from '@wildshard/format/playerLevels';
import type { Scope } from '@wildshard/engine/app/scope';
import { levelReading } from '../../../shared/game/systems/playerLevels';
import { serveRead } from '@wildshard/engine/ui/engineReads';

/** The owned line the server's XP owner publishes each player's XP on (`playerXp.ts`'s `XP_LINE`). */
export const XP_LINE = 'progress.xp';

/**
 * HOST-AUDIT HA30 (G19): the page serves the HUD's `progress.*` reads from the shard's `player/levels` row and the XP the
 * server's owner publishes on the player's own line: the level, the XP into it, and the XP the next level takes (none at
 * the top). A badge and an XP bar read them.
 */
export function serveProgressReads(section: unknown, line: () => number | undefined, scope: Scope): void {
  const row = parse(PlayerLevelsSchema, section);
  const reading = (): ReturnType<typeof levelReading> | undefined => { const xp = line(); return xp === undefined ? undefined : levelReading(row, xp); };
  serveRead('progress.level', () => reading()?.level, scope);
  serveRead('progress.xp', () => reading()?.into, scope);
  serveRead('progress.xp.next', () => reading()?.next ?? undefined, scope);
}
