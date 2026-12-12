/**
 * HOST-AUDIT HA12: two engine values a material graph reads as inputs, shared by reference by every program as
 * `fogUniforms` are, so a look placed as generic scene rows needs no field of its own to write them each frame:
 * - `keyLightColour`: the world sky rig's key light colour (the sun's, or the moon's at night) before its intensity, read
 *   live from the rig (`SkyRig.sunColor`, which the day's clock moves);
 * - `viewerPosition`: the frame's viewer, the player or Explore's free camera (`runtime.viewer`), written late each frame.
 * A program compiled with no world served reads white and the origin.
 */
import * as THREE from 'three';
import type { Scope } from '../../../shared/engine/app/scope';

const WHITE = new THREE.Color(1, 1, 1);
let keySky: { readonly sunColor: THREE.Color } | null = null;
const viewer = { value: new THREE.Vector3() };
const keyLight: THREE.IUniform<THREE.Color> = {
  get value(): THREE.Color { return keySky?.sunColor ?? WHITE; },
  set value(_: THREE.Color) { /* the sky rig owns it */ },
};
/** The uniforms the graph back-end hands its `keyLightColour` and `viewerPosition` host inputs. */
export const viewInputs: { readonly keyLight: THREE.IUniform<THREE.Color>; readonly viewer: THREE.IUniform<THREE.Vector3> } = { keyLight, viewer };

/** Serve the world's sky rig and viewer to the graph inputs while `scope` lives; `late` runs the viewer write each frame. */
export function serveViewInputs(sky: { readonly sunColor: THREE.Color }, read: () => THREE.Vector3, late: (run: () => void) => void, scope: Scope): void {
  keySky = sky;
  late(() => { viewer.value.copy(read()); });
  scope.onDispose(() => { if (keySky === sky) { keySky = null; viewer.value.set(0, 0, 0); } });
}
