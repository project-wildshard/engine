// HOST-AUDIT HA17 (lane ha17): the player's trail on a native world's grass field, from the page's own trail rows. Its own
// file, so the host ruler roots it under `riding.roster` (NATIVE_GATED), the only plans that keep a grass field.
import { GrassPresentationSchema } from '@wildshard/format/fieldPresentation';
import type { SimHost } from '@wildshard/engine/sim';
import * as v from 'valibot';
import { installTrampleTrail, isTrailContinuation, type TrampleField } from '../../../shared/game/systems/looks/trampleField';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import { need, type AssemblyPrepared, type NativeAssemblyContext } from './nativeAssemblyInput';
import type { AssemblyRun } from './nativeAssemblyHosts';

/** The declared trail's step (and its continuation's) id. */
export const GRASS_TRAIL_STEP = 'grass.trail';
const POST_LOOK_FILE = 'look/post.json';
/** One player's trail: the stamp's radius (m) and strength, and the speed (m/s) above which a push is a teleport. */
export interface DeclaredTrail { readonly radius: number; readonly strength: number; readonly speedLimit: number }

/** HA17: a native world with a roster tramples its grass field by the page's trail rows, unless its plan still names the
 *  `riding.trample` host, which then keeps its own rows. */
export function standsDeclaredTrail(hosts: readonly string[]): boolean {
  return hosts.includes('riding.roster') && !hosts.includes('riding.trample');
}
/** A painted world's grass rows, read structurally (`look.painted` and look/post.json's `painted` are the same row). */
type PaintedGrass = { readonly painted?: { readonly grass?: { readonly rows?: unknown } } } | undefined;
/** The page's trail rows: the painted grass `view`'s `playerRadius` and `trail`, the numbers the page's own grass
 *  tramples by: `look/look`'s `look.painted` (HA7 lane ha7-4, format 0.118) when the look carries it, else
 *  look/post.json's `painted`. A page with no painted grass declares none. */
export async function declaredTrail(product: Pick<ShardFolder, 'hasFile' | 'file'> & { readonly shardfile?: { readonly look?: unknown } }): Promise<DeclaredTrail | null> {
  const look = product.shardfile?.look as PaintedGrass;
  const post: unknown = look?.painted !== undefined ? look : !product.hasFile(POST_LOOK_FILE) ? undefined
    : JSON.parse(new TextDecoder('utf-8').decode(await product.file(POST_LOOK_FILE)));
  const rows = (post as PaintedGrass)?.painted?.grass?.rows;
  if (rows === undefined) return null;
  const { view } = v.parse(GrassPresentationSchema, rows);
  return { radius: view.playerRadius, strength: view.trail.strength, speedLimit: view.trail.speedLimit };
}
/** HA17, saves across the switch: a room saved while the `riding.trample` host stood keeps its trail under the host row's
 *  step id; that continuation is adopted into the declared trail. Called on a restoring host before the restore. */
export function adoptTrail(host: SimHost, saved: { readonly adapters: readonly { readonly id: string; readonly state: unknown }[] }): readonly string[] {
  const ids: string[] = [];
  for (const entry of saved.adapters) {
    if (entry.id === GRASS_TRAIL_STEP || host.adapters.has(entry.id) || host.hasStep(entry.id) || !isTrailContinuation(entry.state)) continue;
    host.adoptAdapter(entry.id, GRASS_TRAIL_STEP, state => state); ids.push(entry.id);
  }
  return ids;
}
/** HA17: stand the declared trail on the world's grass field (a restoring host adopts an older save's trail first). */
export function installDeclaredTrail(host: SimHost, map: TrampleField, trail: DeclaredTrail, saved?: Parameters<typeof adoptTrail>[1]): void {
  installTrampleTrail(host, map, { id: GRASS_TRAIL_STEP, ...trail });
  if (saved !== undefined) adoptTrail(host, saved);
}
/** HA17: the declared trail's step in a native world, on the field the roster's population keeps. */
export function prepareDeclaredTrail<C extends NativeAssemblyContext>(at: AssemblyPrepared<C>, trail: DeclaredTrail): (run: AssemblyRun<C>) => void {
  return run => { installDeclaredTrail(run.host, need(at.field, 'A declared trail needs its grass field').grass.trample, trail, run.context.snapshot); };
}
