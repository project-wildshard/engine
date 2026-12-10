import { parse } from 'valibot';
import { SensesSchema } from '@wildshard/format/senses';
import type { ShardContext } from '../shard/context';

/**
 * HOST-AUDIT HA20, the page's half of `actors/senses`: the server decides cover, stance, noise and ambush; the page only
 * lets the player crouch, which those rows read. With no answer the page never crouches (`player.crouch` answers "not
 * allowed"), so a shard whose senses take a crouch (a cover row with `crouch`, or a `stance` row) gets one here: held
 * crouch is always allowed, and the toggle latches on each press. A shard whose senses read no crouch installs nothing.
 */
export function installSensesView(ctx: Pick<ShardContext, 'answer'>, section: unknown): boolean {
  const rows = parse(SensesSchema, section);
  if (rows.stance === undefined && rows.cover?.some(row => row.crouch) !== true) return false;
  let latched = false, was = false;
  ctx.answer('player.crouch', request => {
    if (request.via === 'toggle') { if (request.want && !was) latched = !latched; was = request.want; return { allowed: false, latched }; }
    return { allowed: true, latched };
  });
  return true;
}
