import type { Shardfile } from '@wildshard/format/shardSchema';
import type { installGrapple } from '../grapple/native';
import { declaredGrappleRow } from '../../../shared/game/grapple/declared';

/** HOST-AUDIT HA5 (HD24): the mechanic hosts a shard's simulation installs, each loaded only when the shard declares it.
 *  A sim builds synchronously, so its host prepares these first and lends them as `ShardfileSimPorts.mechanics`. */
export interface SimMechanics {
  /** The grapple tool's installer, when a `state/modes` grapple row carries its profile and hooks. */
  readonly grapple?: typeof installGrapple;
}

/** Load the mechanic hosts `shard` declares, and no other. A shard that declares none loads nothing. */
export async function prepareSimMechanics(shard: Pick<Shardfile, 'modes'>): Promise<SimMechanics> {
  return declaredGrappleRow(shard) === null ? {} : { grapple: (await import('../grapple/native')).installGrapple };
}
