import type { Shardfile } from '@wildshard/format/shardSchema';
import type { GrappleMode } from '@wildshard/format/modes';
import { parseGrappleProfile, type GrappleProfile } from '@wildshard/format/grapple';

/** A `state/modes` grapple row that carries its tool (OF41c). */
export type DeclaredGrappleRow = GrappleMode & Required<Pick<GrappleMode, 'profile' | 'hooks'>>;

/** ONE-FORMAT OF41c: the one grapple row of a plain upload that carries its tool `profile` and `hooks`, or null. A shard
 *  declares one grapple tool: the server's sim and the page each install it from this row alone. */
export function declaredGrappleRow(shard: Pick<Shardfile, 'modes'>): DeclaredGrappleRow | null {
  const rows = (shard.modes?.grapple ?? []).filter((row): row is DeclaredGrappleRow => row.profile !== undefined && row.hooks !== undefined);
  if (rows.length > 1) throw new Error(`A shard declares one grapple tool; ${rows.map(row => row.id).join(', ')} each carry a profile`);
  return rows[0] ?? null;
}

/** The equipped tool's id: a `tool.` id, as every equipped tool has. */
export function declaredGrappleToolId(row: Pick<DeclaredGrappleRow, 'id'>): `tool.${string}` {
  return row.id.startsWith('tool.') ? row.id as `tool.${string}` : `tool.${row.id}`;
}

/** The declared tool row the grapple's claw is (by its equipped id or the row's own), or null. The claw builds it from the
 *  mode row, so an items installer without a runtime leaves it alone: a native tool's family is only ever a runtime's. */
export function declaredGrappleItem(shard: Pick<Shardfile, 'modes' | 'items'>): string | null {
  const row = declaredGrappleRow(shard);
  if (row === null) return null;
  const id = declaredGrappleToolId(row);
  return shard.items.rows.find(item => item.kind === 'tool' && (item.id === row.id || item.id === id))?.id ?? null;
}

/** The row's timings, the course mode both sides step. */
export function declaredGrappleMode(row: DeclaredGrappleRow): GrappleMode {
  const { profile: _profile, hooks: _hooks, guard: _guard, rise: _rise, ...mode } = row;
  return mode;
}

/** The native profile file, rebuilt from the row: its course mode is the row's own timings. `id` is the row's, unless the
 *  page names its equipped tool (`tool.<row>`). */
export function declaredGrappleProfile(row: DeclaredGrappleRow, id: string = row.id): GrappleProfile {
  return parseGrappleProfile({ ...row.profile, id, course: { ...row.profile.course, mode: declaredGrappleMode(row) } });
}
