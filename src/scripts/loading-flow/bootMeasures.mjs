// PLAY-IN-30S TP9 (meta docs/plans/2026-11-28-opus-play-in-30s-PLAN.md, J546): a play30.mjs run's visits as budget measures
// (budgets/cli.mjs): each visit's card total, keyed `boot/<profile>/<zone>/<visit>`, on the zone's pin. A visit that never
// reached READY reads as the run's whole timeout, so the 30 s hard cap fails it rather than dropping the reading.

/**
 * TP19: a run that read its host (play30's probe) carries it as `host`, so a reading says what machine it stands for.
 * @param {readonly {visit: string, ready: boolean, card: {total: number, start: number, download: number, load: number},
 *   gpu?: string, rate?: number, probe?: {ms: number}}[]} runs
 * @param {{zone: string, profile: string, pin: string | undefined, timeout: number}} o
 * @returns {{measures: Record<string, {value: number, contentKey: string, detail: Record<string, number>, host?: {gpu: string, probeMs: number, rate: number}}>}}
 */
export function bootMeasures(runs, {zone, profile, pin, timeout}) {
  /** @type {Record<string, {value: number, contentKey: string, detail: Record<string, number>, host?: {gpu: string, probeMs: number, rate: number}}>} */
  const measures = {};
  for (const run of runs) {
    const read = run.ready && Number.isFinite(run.card.total);
    measures[`boot/${profile}/${zone}/${run.visit}`] = {value: read ? Math.round(run.card.total) : timeout, contentKey: `${zone}@${pin?.slice(0, 12) ?? 'unpinned'}`,
      detail: read ? {start: Math.round(run.card.start), download: Math.round(run.card.download), load: Math.round(run.card.load)} : {},
      ...run.gpu === undefined || run.probe === undefined ? {} : {host: {gpu: run.gpu, probeMs: run.probe.ms, rate: run.rate ?? 1}}};
  }
  return {measures};
}

/** The profile a run measures: WebKit's phone, or Chromium's phone with its CPU slowed. TP19: a host that cannot stand in
 * for a phone (bootHost.mjs) reads `hosted` instead, a regression line on its own hardware, never the phone's 30 s cap.
 * @param {string} browser @param {number} throttle @param {boolean} [hosted] */
export const bootProfile = (browser, throttle, hosted = false) => {
  const phone = browser === 'webkit' ? 'phone' : throttle > 1 ? `phone-cpu${throttle}` : 'phone-chromium';
  return hosted ? phone.replace(/^phone/u, 'hosted') : phone;
};
