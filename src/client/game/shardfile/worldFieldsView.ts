import { WORLD_FIELD_COMMANDS } from '@wildshard/format/worldFieldBytes';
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
 * - `script`: lent at rest, and written by a view script's `view.worldField` (id 106) through `WorldFieldWrites`; its cells
 *   relax back to rest over `relax` as a stamp's do.
 *
 * A page with no fields installs nothing, so its frame costs nothing.
 */
export interface WorldFieldBodies { readonly each: (visit: (x: number, z: number) => void) => void }
/** HOST-AUDIT HA7: a script's write to a `script` field, by its place in `look.fields` (format `world-field-bytes.ts`):
 *  the cells within `radius` metres of (x, z) set to `value` (`mode` 0), raised to at least it (1) or lowered to at most it
 *  (2). False, writing nothing, for a field that isn't a `script` row, a channel it lacks, a mode or number out of range. */
export interface WorldFieldWrites { readonly write: (field: number, channel: number, x: number, z: number, radius: number, value: number, mode: number) => boolean }
/** The farthest a script write reaches, in metres. */
const MAX_WRITE_RADIUS = 256;

/** Install the page's world fields. */
export function installWorldFields(ctx: Pick<ShardContext, 'system' | 'scope' | 'game'>, rows: readonly Readonly<WorldField>[], bodies: WorldFieldBodies,
  read?: (hash: string) => Uint8Array | undefined): WorldFieldWrites | undefined {
  if (rows.length === 0) return undefined;
  const fields = rows.map(row => ({ row, cells: new WorldFieldCells(row) }));
  for (const { row, cells } of fields) {
    const bytes = row.source === 'bake' && row.file !== undefined ? read?.(row.file) : undefined;
    if (bytes === undefined) continue;
    try { const sampler = bakedWorldField(row, bytes); cells.bake(sampler.at, row.channels); }
    catch (error) { console.warn(`look.fields ${row.id}: its baked cells stay at rest`, error); }
  }
  const giveBack = fields.map(({ cells }) => cells.lend());
  const stamped = fields.filter(({ row }) => row.source === 'bodies' && row.stamp !== undefined);
  const scripted = fields.filter(({ row }) => row.source === 'script');
  ctx.system({ id: 'game.shardfile.world-fields', phase: 'update', run: (dt) => {
    for (const { cells } of scripted) cells.update(dt);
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
  return { write: (field, channel, x, z, radius, value, mode) => {
    const entry = fields[field];
    if (entry === undefined || entry.row.source !== 'script' || !Number.isInteger(channel) || channel < 0 || channel >= entry.row.channels
      || (mode !== 0 && mode !== 1 && mode !== 2) || ![x, z, radius, value].every(Number.isFinite) || radius < 0 || radius > MAX_WRITE_RADIUS) return false;
    entry.cells.write(x, z, radius, channel, value, mode); return true;
  } };
}

/** HOST-AUDIT HA7: a view lane's `command` target for `view.worldField` (106): the record's target is the field's place in
 *  `look.fields`, its operands the channel, x, z, radius, value and mode. A view command with no adapter (ids 100 to 105 have
 *  none since Z9: weather field tables supply that eased state) lands nothing. */
export function worldFieldCommand(writes: WorldFieldWrites): (binding: number, op: number, target: number, operands: Float64Array) => void {
  return (_binding, op, target, operands) => {
    if (op !== WORLD_FIELD_COMMANDS['view.worldField']) return;
    writes.write(target, operands[0] ?? -1, operands[1] ?? 0, operands[2] ?? 0, operands[3] ?? 0, operands[4] ?? 0, operands[5] ?? -1);
  };
}
