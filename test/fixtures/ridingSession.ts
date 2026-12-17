// HOST-AUDIT HA17 (lane f114-pins2): a product's page riding session as the engine reads it (serverChapters.ts,
// withMountSession): its `riding/session.json` file where it ships one, else its species mount's `session` (a
// `mounts` on build, e.g. Nalati r27, ships no session file). Undefined where it has neither.
import { mountSessionOf } from '../../src/shared/game/riding/mountSession';
import type { ShardFolder } from '../../src/shared/game/shardfile/shardFolder';

/** The file a riding session stood in before the species mount held it. */
export const RIDING_SESSION_FILE = 'riding/session.json';

/** The product's riding session rows, unparsed, as its file held them or its mount holds them. */
export async function productRidingSession(product: Pick<ShardFolder, 'hasFile' | 'json' | 'shardfile'>): Promise<unknown> {
  if (product.hasFile(RIDING_SESSION_FILE)) return product.json<unknown>(RIDING_SESSION_FILE);
  return mountSessionOf(product.shardfile)?.session;
}
