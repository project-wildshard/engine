// DW5 reads the DW1 route-bench output alongside IP26's boot and walk captures: one zone's route (route.mjs routeFor),
// played at each cap, its legs' frame rates read against the previous release. The suite names the zone (release.mjs).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { median } from '../calibration.mjs';
import { routeFor } from './route.mjs';

export const ROUTE_CAPS = [30, 60];

/** @typedef {{fps: number, over50: number}} FrameReading */
/** @typedef {{name: string, cap: number, error?: string | null, summary?: FrameReading | null}} Leg */
/** @typedef {{cap: number, ab?: boolean | null, error?: string | null,
 * boot?: {build?: string | null, outcome?: string, error?: string | null}, legs?: Leg[]}} RouteTrial */
/** @typedef {{median: number, min: number, max: number}} Spread */
/** @typedef {{cap: number, name: string, runs: number, fps: Spread, over50: Spread}} Segment */
/** @typedef {{zone?: string, build: string | null, segments: Segment[], issue?: string}} RouteReading */

/** @param {number[]} values @returns {Spread} */
function spread(values) {
  return { median: median(values), min: Math.min(...values), max: Math.max(...values) };
}

/** @param {readonly string[]} names @param {Leg} leg @param {number} cap @param {number} index */
function measuredLeg(names, leg, cap, index) {
  const frames = leg?.summary;
  return leg?.name === names[index] && leg.cap === cap && !leg.error && frames !== null && frames !== undefined
    && Number.isFinite(frames.fps) && frames.fps > 0 && Number.isSafeInteger(frames.over50) && frames.over50 >= 0;
}

/** @param {string} directory @param {readonly string[]} suiteBuilds @param {string} zone @returns {RouteReading} */
export function readRoute(directory, suiteBuilds, zone) {
  const names = routeFor(zone).map(leg => leg.name);
  /** @type {RouteTrial[]} */
  let trials;
  try {
    const parsed = JSON.parse(readFileSync(join(directory, 'route.json'), 'utf8'));
    if (!Array.isArray(parsed)) throw new Error('Expected route trial array');
    trials = parsed;
  } catch (error) {
    const missing = /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT';
    return { zone, build: null, segments: [], issue: missing ? 'No route capture' : 'Could not read route.json' };
  }
  const builds = new Set(trials.flatMap(row => {
    const build = row?.boot?.build;
    return typeof build === 'string' && build.trim() !== '' ? [build] : [];
  }));
  const build = builds.size === 1 ? [...builds][0] ?? null : null;
  if (build === null) {
    return { zone, build, segments: [], issue: builds.size > 1 ? 'Several route builds observed' : 'Route build unconfirmed' };
  }
  if (suiteBuilds.some(suiteBuild => suiteBuild !== build)) {
    return { zone, build, segments: [], issue: 'Route build differs from the release suite' };
  }
  const segments = ROUTE_CAPS.flatMap(cap => {
    const complete = trials.filter(row => row?.cap === cap && (row.ab === null || row.ab === undefined) && !row.error
      && row.boot?.outcome === 'control' && row.boot.build === build && !row.boot.error
      && Array.isArray(row.legs) && row.legs.length === names.length
      && row.legs.every((leg, index) => measuredLeg(names, leg, cap, index)));
    if (complete.length === 0) return [];
    return names.map((name, index) => {
      const readings = complete.map(row => /** @type {FrameReading} */ (row.legs?.[index]?.summary));
      return { cap, name, runs: complete.length, fps: spread(readings.map(row => row.fps)),
        over50: spread(readings.map(row => row.over50)) };
    });
  });
  return { zone, build, segments };
}

/** @param {Spread} sample @param {number} digits */
function spreadText(sample, digits) {
  return `${sample.median.toFixed(digits)} (${sample.min.toFixed(digits)}–${sample.max.toFixed(digits)})`;
}

/** A zone's slug as its title: `some-isle` reads `Some Isle`. @param {string} slug */
const title = slug => slug.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');

/** @param {RouteReading} reading @param {RouteReading | undefined} previous @param {string} zone */
export function routeTable(reading, previous, zone) {
  const lines = ['', `${title(reading.zone ?? zone)} route (report only). Build ${reading.build ?? 'unconfirmed'}.`];
  if (reading.issue !== undefined) return [...lines, `${reading.issue}.`];
  if (reading.segments.length === 0) return [...lines, 'No complete route runs.'];
  lines.push('| Cap | Segment | Runs | FPS median (range) | Frames >50 ms median (range) | FPS change | Verdict |',
    '|---:|---|---:|---:|---:|---:|---|');
  for (const cap of ROUTE_CAPS) {
    const segments = reading.segments.filter(segment => segment.cap === cap);
    if (segments.length === 0) lines.push(`| ${cap} | No complete route runs | 0 | — | — | — | unavailable |`);
    for (const segment of segments) {
      const old = previous?.segments.find(before => before.cap === cap && before.name === segment.name);
      // Leg FPS has one decimal. A median of two middle readings can have two, so compare in hundredths.
      const currentFps = Math.round(segment.fps.median * 100);
      const oldFps = old === undefined ? null : Math.round(old.fps.median * 100);
      const change = oldFps === null ? null : 100 * (currentFps - oldFps) / oldFps;
      const verdict = oldFps === null ? 'no previous reading'
        : currentFps * 10 < oldFps * 9 ? 'FLAG: FPS down more than 10%' : 'reported';
      const delta = change === null ? '—' : `${change > 0 ? '+' : ''}${change.toFixed(2)}%`;
      lines.push(`| ${cap} | ${segment.name} | ${segment.runs} | ${spreadText(segment.fps, 2)} | ${spreadText(segment.over50, 1)} | ${delta} | ${verdict} |`);
    }
  }
  return lines;
}
