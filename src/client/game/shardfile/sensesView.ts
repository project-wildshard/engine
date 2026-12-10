import { parse } from 'valibot';
import { SensesSchema, type Senses } from '@wildshard/format/senses';
import type { ShardContext } from '../shard/context';

/** The touch crouch disc a senses section may declare (format 0.102, `crouchDisc`): its glyph and label, both plain text. */
interface CrouchDisc { readonly icon: string; readonly label: string }
type SensesView = Pick<ShardContext, 'answer'> & { readonly hud?: Pick<ShardContext['hud'], 'disc'> };

/**
 * HOST-AUDIT HA20, the page's half of `actors/senses`: the server decides cover, stance, noise and ambush; the page only
 * lets the player crouch, which those rows read. With no answer the page never crouches (`player.crouch` answers "not
 * allowed"), so a shard whose senses take a crouch (a cover row with `crouch`, or a `stance` row) gets one here: held
 * crouch is always allowed, and the toggle latches on each press. With a `crouchDisc` row a touch page also draws the
 * disc: pressing it toggles the same latch, and it is lit while latched. A shard whose senses read no crouch installs
 * nothing. Installed on the entered scope with the client plan's `prepare-play` phase, so a regional entry gets it too
 * and it leaves with the entry.
 */
export function installSensesView(ctx: SensesView, section: unknown): boolean {
  const rows: Senses & { readonly crouchDisc?: CrouchDisc } = parse(SensesSchema, section);
  if (rows.stance === undefined && rows.cover?.some(row => row.crouch) !== true) return false;
  let latched = false, was = false, disc: HTMLElement | undefined;
  const light = (): void => { disc?.classList.toggle('on', latched); };
  if (rows.crouchDisc !== undefined && ctx.hud !== undefined) {
    // the glyph is the shard's text, never markup: the disc's own icon slot takes platform SVG only
    disc = ctx.hud.disc({ cls: 'ws-senses-crouch', icon: '', label: rows.crouchDisc.label, spot: 'up0', press: () => { latched = !latched; light(); } });
    disc.prepend(document.createTextNode(rows.crouchDisc.icon)); disc.classList.add('show');
  }
  ctx.answer('player.crouch', request => {
    if (request.via === 'toggle') { if (request.want && !was) { latched = !latched; light(); } was = request.want; return { allowed: false, latched }; }
    return { allowed: true, latched };
  });
  return true;
}
