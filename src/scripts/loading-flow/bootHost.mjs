// PLAY-IN-30S TP19 (meta docs/plans/2026-11-28-opus-play-in-30s-PLAN.md, J546): a boot time is a phone's only when the
// machine that read it can stand in for one. The 30 s cap was set on the MacBook's read (WebKit, and Chromium with its CPU
// slowed 4x) with a real GPU. A hosted Linux runner draws WebGL in software (SwiftShader, llvmpipe), so every shader,
// texture upload and draw a phone's GPU does runs on its CPU too: it read Pine 51 to 86 s where the MacBook read 10 to 20 s.
// A hosted macOS runner's virtualized GPU read the same client 50.7 s, 29.1 s and 84.3 s (budgets run 46480806776).
// So a run reads its host first (the cpuProbe workload and the WebGL renderer), slows a Chromium CPU by what makes it the
// reference's phone CPU (not a fixed 4x of whatever runner it got), and never calls a software-drawn, virtualized or
// too-slow read a phone's boot time. The reference is boot-reference.json, the MacBook's probe.
import {readFileSync} from 'node:fs';

/** @typedef {{probeMs: {webkit: number, chromium: number}, host: string, measured: string, why: string}} BootReference */

/** @returns {BootReference} */
export const readBootReference = () => JSON.parse(readFileSync(new URL('./boot-reference.json', import.meta.url), 'utf8'));

/** A WebGL renderer with no phone-class GPU behind it: drawn on the CPU (SwiftShader, llvmpipe) or a VM's virtual GPU.
 * @param {string} gpu */
export const softwareGpu = gpu => /swiftshader|llvmpipe|softpipe|lavapipe|software|basic render|paravirtual|virtio|virgl|vmware|no webgl|^error/iu.test(gpu);

/** How much slower a host may run the probe than the reference and still stand in for a phone in an unslowed WebKit
 * (its speed cannot be slowed to match, only judged): the reference and the phone it stands for (an iPhone 17 Pro's A19
 * Pro) are both M5-class cores. A hosted M1 VM (about 1.8x slower by core) is no phone: WebKit there can name its virtual
 * GPU plain `Apple GPU`, so the CPU bound is what catches it. */
export const WEBKIT_SLOWEST = 1.5;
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
 * WebKit names every renderer "Apple GPU", whatever draws it, so off macOS its GPU can't be judged: budgets run 47953887299's
 * ubuntu runner drew WebKit in software, read "Apple GPU" and a 1.40x probe, and its 50 s Pine boot was judged against the
 * phone's 30 s cap. A WebKit read is a phone's only on macOS.
 * @param {{browser: string, throttle: number, gpu: string, probeMs: number, platform?: string}} run the probe at the rate the
 *   boot ran at, on `platform` (default this process's)
 * @param {BootReference} reference */
export function hostVerdict({browser, throttle, gpu, probeMs, platform = process.platform}, reference) {
  if (softwareGpu(gpu)) return {ok: false, why: `WebGL draws in software or a virtual GPU here (${gpu}), not a phone's GPU, so the read is no phone's`};
  if (browser === 'webkit' && platform !== 'darwin') return {ok: false, why: `WebKit on ${platform} names its renderer "${gpu}" whatever draws it, so the read is no phone's`};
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
