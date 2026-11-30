// PLAY-IN-30S TP19 (meta docs/plans/2026-11-28-opus-play-in-30s-PLAN.md, J546): a boot time is a phone's only when the
// machine that read it can stand in for one. The 30 s cap was set on the MacBook's read (WebKit, and Chromium with its CPU
// slowed 4x) with a real GPU. A hosted Linux runner draws WebGL in software (SwiftShader, llvmpipe), so every shader,
// texture upload and draw a phone's GPU does runs on its CPU too: it read Pine 51 to 86 s where the MacBook read 13 to 19 s.
// So a run reads its host first (the cpuProbe workload and the WebGL renderer), slows a Chromium CPU by what makes it the
// reference's phone CPU (not a fixed 4x of whatever runner it got), and refuses to call a software-drawn or too-slow read a
// phone's boot time. The reference is boot-reference.json, the MacBook's probe.
import {readFileSync} from 'node:fs';

/** @typedef {{probeMs: {webkit: number, chromium: number}, host: string, measured: string, why: string}} BootReference */

/** @returns {BootReference} */
export const readBootReference = () => JSON.parse(readFileSync(new URL('./boot-reference.json', import.meta.url), 'utf8'));

/** A WebGL renderer that draws on the CPU: no GPU behind it. @param {string} gpu */
export const softwareGpu = gpu => /swiftshader|llvmpipe|softpipe|lavapipe|software|basic render|no webgl/iu.test(gpu);

/** How much slower a host may run the probe than the reference and still stand in for a phone in an unslowed WebKit
 * (its speed cannot be slowed to match, only refused): a hosted M1 runner (about 1.8x an M5 by core) reads a little
 * slow, so its WebKit read errs long, never short; a host slower than this is no phone. */
export const WEBKIT_SLOWEST = 2.5;
/** How far a slowed Chromium's probe may land from the reference's at the asked rate (the throttle is coarse). */
export const CHROMIUM_SPREAD = 0.25;

/** The CPU throttle that makes this host's Chromium run the probe as the reference does at `throttle`: the reference's
 * phone CPU, whatever runner the job got. Never below 1 (a host slower than the target cannot be sped up).
 * @param {number} throttle @param {number} probeMs this host, unslowed @param {number} referenceMs the reference, unslowed */
export function calibratedThrottle(throttle, probeMs, referenceMs) {
  if (!(throttle > 1)) return 1;
  if (!(probeMs > 0) || !(referenceMs > 0)) throw new Error(`boot host: no probe to calibrate on (${probeMs} ms, reference ${referenceMs} ms)`);
  return Math.max(1, Math.round(throttle * referenceMs / probeMs * 100) / 100);
}

/** Whether this run's host reads a phone's boot, and why not.
 * @param {{browser: string, throttle: number, gpu: string, probeMs: number}} run the probe at the rate the boot ran at
 * @param {BootReference} reference */
export function hostVerdict({browser, throttle, gpu, probeMs}, reference) {
  if (softwareGpu(gpu)) return {ok: false, why: `WebGL draws in software here (${gpu}): a phone's GPU work runs on this CPU, so the read is no phone's`};
  const base = browser === 'webkit' ? reference.probeMs.webkit : reference.probeMs.chromium;
  if (browser === 'webkit') {
    const slower = probeMs / base;
    return slower <= WEBKIT_SLOWEST ? {ok: true, why: `probe ${probeMs} ms, ${slower.toFixed(2)}x the reference`}
      : {ok: false, why: `this host runs the probe ${slower.toFixed(2)}x slower than the reference (${probeMs} ms against ${base} ms; at most ${WEBKIT_SLOWEST}x)`};
  }
  const target = base * Math.max(1, throttle), off = probeMs / target - 1;
  return Math.abs(off) <= CHROMIUM_SPREAD ? {ok: true, why: `probe ${probeMs} ms at the calibrated rate, target ${Math.round(target)} ms`}
    : {ok: false, why: `the slowed probe read ${probeMs} ms against the phone target ${Math.round(target)} ms (${(off * 100).toFixed(0)}%, at most ${CHROMIUM_SPREAD * 100}%)`};
}
