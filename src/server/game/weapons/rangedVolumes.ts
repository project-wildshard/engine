import type { Vector3 } from 'three';
import type { SimHost } from '@wildshard/engine/sim';
import type { AnimalSim } from '@wildshard/engine/entities/AnimalSim';

/** Published numeric contact points. A live joint query cannot overwrite this separate frame. */
export interface NativeRangedVolumes { readonly head: Vector3; readonly rear: Vector3; readonly front: Vector3; readonly left: Vector3; readonly right: Vector3 }
const publications = new WeakMap<AnimalSim, NativeRangedVolumes>();
/** Bind borrowed numeric points, updated by the existing pose publication owner. No callback or pose clock is installed.
 *  Its own module, so a pose owner binds volumes without importing the ranged items (and the simulation behind them). */
export function bindNativeRangedVolumes(host: SimHost, id: string, points: NativeRangedVolumes): void {
  const body = host.entities.get(id); if (body === undefined) throw new Error('Missing published native item target');
  publications.set(body, points);
}
/** A body's published points, if a pose owner bound them. */
export function publishedRangedVolumes(body: AnimalSim): NativeRangedVolumes | undefined { return publications.get(body); }
