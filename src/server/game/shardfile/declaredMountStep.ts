// HOST-AUDIT HA17: the declared mount's step in a native world, beside the plan's hosts. Its own file, so the host ruler
// roots it under `riding.roster` (NATIVE_GATED), the only plans that can stand it.
import type { Shardfile } from '@wildshard/format/shardSchema';
import type { SimHost } from '@wildshard/engine/sim';
import { DECLARED_RIDE_STEP, installDeclaredRiding, type DeclaredRiding } from './declaredRiding';
import { readMountedContinuation } from '../riding/native';
import { need, type AssemblyPrepared, type NativeAssemblyContext } from './nativeAssemblyInput';
import type { AssemblyRun } from './nativeAssemblyHosts';
import { mountSessionOf } from '../../../shared/game/riding/mountSession';

type Step<C extends NativeAssemblyContext> = (run: AssemblyRun<C>) => void;

/** HOST-AUDIT HA17: a native world with a roster whose species row declares a mount rides the declared mount (the
 *  `riding.mounted` host it replaced is deleted). */
export function standsDeclaredMount(shard: Pick<Shardfile, 'rows'>, hosts: readonly string[]): boolean {
  return hosts.includes('riding.roster') && shard.rows.species.some(row => row.mount !== undefined);
}
/** HA17: the declared mount's step in a native world. Its seats are the ones the laws beside a ride read (taming, held arms,
 *  senses, weather, the population); anyone may ride the roster's saddled bodies (the boot rows' `mountable`), and a bond's
 *  owner alone a body the population brought back bonded. A page that keeps a ride law of its own is sent the ride's words. */
export function prepareDeclaredMount<C extends NativeAssemblyContext>(at: AssemblyPrepared<C>): Step<C> {
  const { product } = at, shard = product.shardfile, any = product as unknown as { readonly has: (name: string) => boolean; readonly section: (name: string) => unknown };
  const tags = any.has('world/tags') ? any.section('world/tags') : undefined;
  const plan = any.has('client/plan') ? any.section('client/plan') as { readonly features?: readonly { readonly kind?: unknown }[] } : undefined;
  // a page riding session predicts the ride: the plan's `riding.session` row, or a species mount's session (HA17)
  const predicted = plan?.features?.some(row => row.kind === 'riding.session') === true || mountSessionOf(shard) !== null;
  return run => {
    const camp = (need(at.boot, 'A declared mount requires boot rows') as { readonly mountable?: readonly string[] }).mountable ?? [];
    const mountables = [...camp, ...need(run.creatures, 'A mount needs its creatures').bondedHorseIds()];
    const riding = installDeclaredRiding(run.host, shard, () => false, { tags, seats: { mountables, predicted } });
    if (run.context.snapshot !== undefined && riding !== null) adoptMountedSeats(run.host, riding, run.context.snapshot);
  };
}
/** HA17, saves across the switch: a room saved while the plan's mounted host stood where the declared mount stands now
 *  keeps its riders. That host's seats continuation (saved under its row's step id) is adopted into the declared step, the
 *  lead's seat first. Called on a restoring host before the restore; returns the adopted ids. */
export function adoptMountedSeats(host: SimHost, riding: Pick<DeclaredRiding, 'lentContinuation'>, saved: { readonly adapters: readonly { readonly id: string; readonly state: unknown }[] }): readonly string[] {
  const lead = host.players.keys().next().value; if (lead === undefined) return [];
  const ids: string[] = [];
  for (const entry of saved.adapters) {
    if (host.adapters.has(entry.id) || host.hasStep(entry.id)) continue;
    const old = readMountedContinuation(entry.state); if (old === undefined) continue;
    host.adoptAdapter(entry.id, DECLARED_RIDE_STEP, () => riding.lentContinuation({ strides: old.poses,
      seats: [[lead, old.lead] as const, ...Object.entries(old.others)].map(([player, seat]) => ({ player, horse: seat.horse, body: seat.body, motor: seat.motor, clock: seat.decisionClock, rider: seat.rider })) }));
    ids.push(entry.id);
  }
  return ids;
}
