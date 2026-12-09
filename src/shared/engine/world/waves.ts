import * as waterWaves from '@wildshard/format/waterWaves';
import { LAGOON_SWELL, shoreDamp, swellTerms, type SwellTerm, type WaterSwell } from '@wildshard/format/waterMotion';


/** Existing renderer/physics swell rows retain the same immutable format array. */
export const WAVES: readonly (readonly [number, number, number, number, number, number])[] = waterWaves.WAVES;

/** `t`: where the drawn surface stands. `stepped`: the fixed step's swell seconds, null until a player steps. A drawn sea takes
 *  that when it moves, so a swimmer stays on the water they see; in a menu or a capture, with nothing stepping, it runs on. */
export const waveClock: { t: number; stepped: number | null } = { t: 0, stepped: null };

/** Unbounded open water (the standalone level's sea runs to the horizon). */
export const WATER_UNBOUNDED = 1e9;
/**
 * The square half-extent (level metres, around the level's origin) the level's open water reaches: its swell body's rest
 * surface and any sea surface shader that reads `uWaterHalf` (a shared uniform, live). Unbounded unless a host confines it
 * (a level placed among others keeps its sea inside its own square).
 */
export const waterExtent: { uWaterHalf: { value: number; }; } = { uWaterHalf: { value: WATER_UNBOUNDED } };
/** The open water's rest surface reaches (x, z) (inside the confining square, or anywhere when unbounded). */
export function insideWaterExtent(x: number, z: number): boolean { return Math.max(Math.abs(x), Math.abs(z)) <= waterExtent.uWaterHalf.value; }

/** shore damping from the water depth (m): the swell flattens over the sand so the foam line stays put (HOST-AUDIT HA10:
 *  the format's `shoreDamp`, on the lagoon swell's shore) */
export function seaDamp(depth: number, swell: Readonly<WaterSwell> = LAGOON_SWELL): number { return shoreDamp(swell, depth); }

/** One swell's Gerstner coefficients (the format's `swellTerms`, the one swell function a renderer and a boat share). */
export type GerstnerTerms = readonly Readonly<SwellTerm>[];
/** Shared CPU/material-graph Gerstner coefficients of the lagoon swell (a sea's `waves: true`), derived once. HOST-AUDIT
 *  HA10: the format's `swellTerms(LAGOON_SWELL)`, the same arithmetic this module held. */
export const GERSTNER_TERMS: GerstnerTerms = Object.freeze(swellTerms(LAGOON_SWELL).map(term => Object.freeze(term)));
const TERMS = new WeakMap<Readonly<WaterSwell>, GerstnerTerms>([[LAGOON_SWELL, GERSTNER_TERMS]]);
/** A declared swell's terms, derived once per swell row. */
export function swellTermsOf(swell: Readonly<WaterSwell>): GerstnerTerms {
  let terms = TERMS.get(swell);
  if (terms === undefined) { terms = Object.freeze(swellTerms(swell).map(term => Object.freeze(term))); TERMS.set(swell, terms); }
  return terms;
}

/** displacement (dx, dy, dz) of the surface point whose rest position is (x, z); `terms` is the body's swell (the lagoon's
 *  when none is named). The format's `swellDisplace`, without its allocations. */
export function waveDisplace(x: number, z: number, t: number, damp: number, out: { x: number; y: number; z: number }, terms: GerstnerTerms = GERSTNER_TERMS): { x: number; y: number; z: number } {
  let dx = 0, dy = 0, dz = 0;
  // an index loop: the destructuring for-of was garbage in every call (the boat, the floats, the foam — E186)
  for (let w = 0; w < terms.length; w++) {
    const wave = terms[w];
    if (wave === undefined) continue;
    const ph = wave.k * (wave.x * x + wave.z * z - wave.speed * t);
    const c = Math.cos(ph), sine = Math.sin(ph);
    dx += wave.horizontalX * c; dz += wave.horizontalZ * c; dy += wave.amplitude * sine;
  }
  out.x = dx * damp; out.y = dy * damp; out.z = dz * damp;
  return out;
}

const _o = { x: 0, y: 0, z: 0 };
/** surface height above the still level at world (x, z) — what a floating thing should ride (the format's `swellHeight`) */
export function waveHeight(x: number, z: number, t: number = waveClock.t, damp = 1, terms: GerstnerTerms = GERSTNER_TERMS): number {
  let px = x, pz = z;
  for (let i = 0; i < 2; i++) { waveDisplace(px, pz, t, damp, _o, terms); px = x - _o.x; pz = z - _o.z; }
  return waveDisplace(px, pz, t, damp, _o, terms).y;
}
