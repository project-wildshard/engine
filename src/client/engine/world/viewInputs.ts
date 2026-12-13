/**
 * HOST-AUDIT HA12: two engine values a material graph reads as inputs, shared by reference by every program as
 * `fogUniforms` are, so a look placed as generic scene rows needs no field of its own to write them each frame:
 * - `keyLightColour`: the world sky rig's key light colour (the sun's, or the moon's at night) before its intensity, read
 *   live from the rig (`SkyRig.sunColor`, which the day's clock moves);
 * - `viewerPosition`: the frame's viewer, the player or Explore's free camera (`runtime.viewer`), written late each frame;
 * - `lampLevel`, `nightLevel` (HA12 cabin life): the rig's lamp curve and night, 0..1, read live (`SkyRig.lamps`, `.night`).
 * A program compiled with no world served reads white, the origin, full lamps and day (as a rig with no clock reads).
 */
import * as THREE from 'three';
import type { Scope } from '../../../shared/engine/app/scope';

const WHITE = new THREE.Color(1, 1, 1);
/** The rig values the inputs read: `SkyRig` serves all four. */
export interface ViewInputSky { readonly sunColor: THREE.Color; readonly lamps: number; readonly night: number }
let keySky: ViewInputSky | null = null;
const viewer = { value: new THREE.Vector3() };
const keyLight: THREE.IUniform<THREE.Color> = {
  get value(): THREE.Color { return keySky?.sunColor ?? WHITE; },
  set value(_: THREE.Color) { /* the sky rig owns it */ },
};
const lamps: THREE.IUniform<number> = { get value(): number { return keySky?.lamps ?? 1; }, set value(_: number) { /* the sky rig owns it */ } };
const night: THREE.IUniform<number> = { get value(): number { return keySky?.night ?? 0; }, set value(_: number) { /* the sky rig owns it */ } };
/** The uniforms the graph back-end hands its `keyLightColour`, `viewerPosition`, `lampLevel` and `nightLevel` host inputs. */
export const viewInputs: {
  readonly keyLight: THREE.IUniform<THREE.Color>; readonly viewer: THREE.IUniform<THREE.Vector3>;
  readonly lamps: THREE.IUniform<number>; readonly night: THREE.IUniform<number>;
} = { keyLight, viewer, lamps, night };

/** Serve the world's sky rig and viewer to the graph inputs while `scope` lives; `late` runs the viewer write each frame. */
export function serveViewInputs(sky: ViewInputSky, read: () => THREE.Vector3, late: (run: () => void) => void, scope: Scope): void {
  keySky = sky;
  late(() => { viewer.value.copy(read()); });
  scope.onDispose(() => { if (keySky === sky) { keySky = null; viewer.value.set(0, 0, 0); } });
}
