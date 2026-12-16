/**
 * HOST-AUDIT HA18 (lane pine-elites): AssemblyScript's own `Math.atan2` (std/assembly/math.ts, musl's atan2.c), bit for
 * bit in TypeScript. Pine's elite guests are AS and round with it; the sim's portable atan2 is a different last bit. The TS
 * references of their laws use this so they are the guests' numbers exactly.
 */
const view = new DataView(new ArrayBuffer(8));
const words = (x: number): [number, number] => { view.setFloat64(0, x); return [view.getUint32(0), view.getUint32(4)]; };
const f64 = (hi: number, lo: number): number => { view.setUint32(0, hi); view.setUint32(4, lo); return view.getFloat64(0); };
const ATANHI = [f64(0x3FDDAC67, 0x0561BB4F), f64(0x3FE921FB, 0x54442D18), f64(0x3FEF730B, 0xD281F69B), f64(0x3FF921FB, 0x54442D18)];
const ATANLO = [f64(0x3C7A2B7F, 0x222F65E2), f64(0x3C81A626, 0x33145C07), f64(0x3C700788, 0x7AF0CBBD), f64(0x3C91A626, 0x33145C07)];
const AT = [f64(0x3FD55555, 0x5555550D), f64(0xBFC99999, 0x9998EBC4), f64(0x3FC24924, 0x920083FF), f64(0xBFBC71C6, 0xFE231671), f64(0x3FB745CD, 0xC54C206E),
  f64(0xBFB3B0F2, 0xAF749A6D), f64(0x3FB10D66, 0xA0D03D51), f64(0xBFADDE2D, 0x52DEFD9A), f64(0x3FA97B4B, 0x24760DEB), f64(0xBFA2B444, 0x2C6A6C2F), f64(0x3F90AD3A, 0xE322DA11)];
const PI_LO = f64(0x3CA1A626, 0x33145C07), PI = Math.PI;
const at = (list: readonly number[], i: number): number => list[i] ?? Number.NaN;

/** AS `Math.atan` (musl atan.c). */
export function asAtan(input: number): number {
  let x = input, z: number, id: number;
  const ix = (words(x)[0] & 0x7FFFFFFF) >>> 0;
  const sx = x;
  if (ix >= 0x44100000) { if (Number.isNaN(x)) return x; z = at(ATANHI, 3) + 2 ** -120; return sx < 0 || Object.is(sx, -0) ? -z : z; }
  if (ix < 0x3FDC0000) { if (ix < 0x3E400000) return x; id = -1; }
  else {
    x = Math.abs(x);
    if (ix < 0x3FF30000) { if (ix < 0x3FE60000) { id = 0; x = (2.0 * x - 1.0) / (2.0 + x); } else { id = 1; x = (x - 1.0) / (x + 1.0); } }
    else if (ix < 0x40038000) { id = 2; x = (x - 1.5) / (1.0 + 1.5 * x); } else { id = 3; x = -1.0 / x; }
  }
  z = x * x;
  const w = z * z;
  const s1 = z * (at(AT, 0) + w * (at(AT, 2) + w * (at(AT, 4) + w * (at(AT, 6) + w * (at(AT, 8) + w * at(AT, 10))))));
  const s2 = w * (at(AT, 1) + w * (at(AT, 3) + w * (at(AT, 5) + w * (at(AT, 7) + w * at(AT, 9)))));
  const s3 = x * (s1 + s2);
  if (id < 0) return x - s3;
  z = at(ATANHI, id) - ((s3 - at(ATANLO, id)) - x);
  return sx < 0 || Object.is(sx, -0) ? -z : z;
}

/** AS `Math.atan2` (musl atan2.c). */
export function asAtan2(y: number, x: number): number {
  if (Number.isNaN(x) || Number.isNaN(y)) return x + y;
  let [ix, lx] = words(x), [iy, ly] = words(y); // eslint-disable-line prefer-const -- ix and iy are masked below
  if ((((ix - 0x3FF00000) >>> 0) | lx) === 0) return asAtan(y);
  const m = ((iy >>> 31) & 1) | ((ix >>> 30) & 2);
  ix = (ix & 0x7FFFFFFF) >>> 0; iy = (iy & 0x7FFFFFFF) >>> 0;
  if ((iy | ly) === 0) return m === 2 ? PI : m === 3 ? -PI : y;
  if ((ix | lx) === 0) return m & 1 ? -PI / 2 : PI / 2;
  if (ix === 0x7FF00000) {
    const t = iy === 0x7FF00000 ? (m & 2 ? 3 * PI / 4 : PI / 4) : (m & 2 ? PI : 0);
    return m & 1 ? -t : t;
  }
  if (ix + (64 << 20) < iy || iy === 0x7FF00000) return m & 1 ? -PI / 2 : PI / 2;
  const z = (m & 2) && iy + (64 << 20) < ix ? 0 : asAtan(Math.abs(y / x));
  return m === 0 ? z : m === 1 ? -z : m === 2 ? PI - (z - PI_LO) : (z - PI_LO) - PI;
}
