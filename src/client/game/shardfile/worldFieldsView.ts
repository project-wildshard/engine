import type { WorldField } from '@wildshard/format/lookStyle';
import { WorldFieldCells } from '@wildshard/engine/render/graph/worldFields';
import { bakedWorldField } from '../../../shared/game/shardfile/worldFieldSample';
import type { ShardContext } from '../shard/context';

/**
 * HOST-AUDIT HA7 (G30), the page's owner of `look.fields`: each declared field's cells, lent to every material graph that
 * samples it (`worldField`), for the level's life.
 *
 * - `bodies`: every body near the player (the player itself, the other players and living creatures the wire carries)
 *   writes the field's `stamp` each frame, and the cells relax to rest over `relax` seconds: tracks in snow, a wake.
 * - `bake`: its file's cells (`bakedWorldField`, the same decode the server's senses read), from `read` when the page
 *   holds the file; one it can't read, or whose bytes don't fit the layout, stays at rest (a warning, never a throw).
 * - `script`: lent at rest; a script's writes (`view.worldField`, id 106) are the next step. A graph samples the rest
 *   values until then, never an unbound texture.
 *
 * A page with no fields installs nothing, so its frame costs nothing.
 */
export interface WorldFieldBodies { readonly each: (visit: (x: number, z: number) => void) => void }

/** Install the page's world fields. */
export function installWorldFields(ctx: Pick<ShardContext, 'system' | 'scope' | 'game'>, rows: readonly Readonly<WorldField>[], bodies: WorldFieldBodies,
  read?: (hash: string) => Uint8Array | undefined): void {
  if (rows.length === 0) return;
  const fields = rows.map(row => ({ row, cells: new WorldFieldCells(row) }));
  for (const { row, cells } of fields) {
    const bytes = row.source === 'bake' && row.file !== undefined ? read?.(row.file) : undefined;
    if (bytes === undefined) continue;
    try { const sampler = bakedWorldField(row, bytes); cells.bake(sampler.at, row.channels); }
    catch (error) { console.warn(`look.fields ${row.id}: its baked cells stay at rest`, error); }
  }
  const giveBack = fields.map(({ cells }) => cells.lend());
  const stamped = fields.filter(({ row }) => row.source === 'bodies' && row.stamp !== undefined);
  ctx.system({ id: 'game.shardfile.world-fields', phase: 'update', run: (dt) => {
    for (const { row, cells } of stamped) {
      const stamp = row.stamp; if (stamp === undefined) continue;
      // relax first, so a body standing still keeps its full mark
      cells.update(dt);
      const write = (x: number, z: number): void => { cells.stamp(x, z, stamp.radius, stamp.channel, stamp.value); };
      const eye = ctx.game.runtime?.viewer(); if (eye !== undefined) write(eye.x, eye.z);
      bodies.each(write);
    }
  } });
  ctx.scope.onDispose(() => { for (const give of giveBack) give(); for (const { cells } of fields) cells.dispose(); });
}
