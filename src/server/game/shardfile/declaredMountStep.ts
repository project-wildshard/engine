// HOST-AUDIT HA17: the declared mount's step in a native world, beside the plan's hosts. Its own file, so the host ruler
// roots it under `riding.roster` (NATIVE_GATED), the only plans that can stand it.
import type { Shardfile } from '@wildshard/format/shardSchema';
import { installDeclaredRiding } from './declaredRiding';
import { need, type AssemblyPrepared, type NativeAssemblyContext } from './nativeAssemblyInput';
import type { AssemblyRun } from './nativeAssemblyHosts';

type Step<C extends NativeAssemblyContext> = (run: AssemblyRun<C>) => void;

/** HOST-AUDIT HA17: a native world whose plan names no `riding.mounted` host while a species row declares a mount rides the
 *  declared mount, where that host stood. */
export function standsDeclaredMount(shard: Pick<Shardfile, 'rows'>, hosts: readonly string[]): boolean {
  return hosts.includes('riding.roster') && !hosts.includes('riding.mounted') && shard.rows.species.some(row => row.mount !== undefined);
}
/** HA17: the declared mount's step in a native world. Its seats are the ones the laws beside a ride read (taming, held arms,
 *  senses, weather, the population); anyone may ride the roster's saddled bodies (the boot rows' `mountable`), and a bond's
 *  owner alone a body the population brought back bonded. A page that keeps a ride law of its own is sent the ride's words. */
export function prepareDeclaredMount<C extends NativeAssemblyContext>(at: AssemblyPrepared<C>): Step<C> {
  const { product } = at, shard = product.shardfile, any = product as unknown as { readonly has: (name: string) => boolean; readonly section: (name: string) => unknown };
  const tags = any.has('world/tags') ? any.section('world/tags') : undefined;
  const plan = any.has('client/plan') ? any.section('client/plan') as { readonly features?: readonly { readonly kind?: unknown }[] } : undefined;
  const predicted = plan?.features?.some(row => row.kind === 'riding.session') === true;
  return run => {
    const camp = (need(at.boot, 'A declared mount requires boot rows') as { readonly mountable?: readonly string[] }).mountable ?? [];
    const mountables = [...camp, ...need(run.creatures, 'A mount needs its creatures').bondedHorseIds()];
    installDeclaredRiding(run.host, shard, () => false, { tags, seats: { mountables, predicted } });
  };
}
