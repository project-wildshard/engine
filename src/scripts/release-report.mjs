#!/usr/bin/env node
// The weekly release report (meta LEAN-RELEASE LR9, D9). Jake judges release speed by the week, not by one clean run:
// commit-to-production p50 and p90, releases, holds per release, versions burned, FLAKE receipts by leg (LR5) and
// rollbacks (LR6). Target (Jake's numbers): p50 under 90 min, p90 under 6 h, under 0.5 holds per release, none burned.
//
//   node src/scripts/release-report.mjs [--from <iso>] [--to <iso>] [--json] [--receipt]
//
// The window is the last 7 days unless named. A commit is each first-parent main commit that landed in it (merges and
// release commits left out); its lead time runs to the first version tag that holds it (`git merge-base --is-ancestor`),
// the time the tag was pushed: that is what the target judges (Jake, 12-02, grill Q19). A second line runs to the tag's
// release commit instead, the cut, as the 12-02 audit measured. A cut version is one with a START receipt or a stage
// clock (`release-qa/times/vX.Y.Z.jsonl`) in the window; its holds are its HOLD receipts; it is burned when it has no tag
// and a newer version was cut. Receipt lines carry a time, not a date: the date comes from the log's order and its land
// receipts' `finished=` stamps. `--receipt` writes `RELEASE-REPORT <from>..<to>: ...; target met|MISSED (...)`, which
// meta's Alarms list reads: a miss is a line there, and a report older than 7 days is one too.
import {execFileSync, spawnSync} from 'node:child_process';
import {appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const DAY = 864e5, HOUR = 36e5;
const VERSION = /^v(\d+)\.(\d+)\.(\d+)$/u;
export const TARGET = Object.freeze({p50Hours: 1.5, p90Hours: 6, holdsPerRelease: 0.5, burned: 0});

/** @param {string} tag */
const parts = tag => (VERSION.exec(tag) ?? []).slice(1).map(Number);
/** @param {string} a @param {string} b */
export const byVersion = (a, b) => { const [x, y] = [parts(a), parts(b)]; for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0); return 0; };

/** The audit's quantile: the value at floor(p * (n - 1)) of the sorted list. @param {number[]} sorted @param {number} p */
export function quantile(sorted, p) {
  return sorted.length === 0 ? undefined : sorted[Math.floor(p * (sorted.length - 1))];
}

/**
 * Each receipt line with its time. A line names `HH:MM UTC` or `HH:MM Cancún`, not a date: the date is the last one the
 * log stated (a line that starts with an ISO time, or a land receipt's `finished=`), moved a day on when the clock wraps.
 * @param {string} text @returns {{at: number, lane: string, text: string}[]}
 */
export function datedReceipts(text) {
  const out = [];
  /** @type {number | undefined} */ let day;
  let last = 0;
  for (const line of text.split('\n')) {
    const head = /^(\d\d):(\d\d) (UTC|Cancún) (\S+) (.*)$/u.exec(line);
    const iso = /^(20\d\d-\d\d-\d\d)T(\d\d):(\d\d)\S* (\S+) (.*)$/u.exec(line);
    if (head === null) {
      if (iso !== null) {
        day = Date.parse(`${iso[1]}T00:00Z`);
        last = Number(iso[2]) * 60 + Number(iso[3]);
        out.push({at: day + last * 6e4, lane: iso[4] ?? '', text: iso[5] ?? ''});
      }
      continue;
    }
    const minute = (Number(head[1]) * 60 + Number(head[2]) + (head[3] === 'Cancún' ? 300 : 0)) % 1440;
    const finished = /finished=(20\d\d-\d\d-\d\d)T(\d\d):(\d\d)/u.exec(line);
    if (day === undefined) {
      if (finished === null) continue;
      day = Date.parse(`${finished[1]}T00:00Z`);
    } else if (minute < last - 720) day += DAY;
    last = minute;
    if (finished !== null) {
      const stated = Date.parse(`${finished[1]}T${finished[2]}:${finished[3]}Z`);
      if (Math.abs(stated - (day + minute * 6e4)) > 6 * HOUR) day = Date.parse(`${finished[1]}T00:00Z`);
    }
    out.push({at: day + minute * 6e4, lane: head[4] ?? '', text: head[5] ?? ''});
  }
  return out;
}

/**
 * The week's numbers. `leads` are hours from landing to the production tag for each commit that shipped, which the target
 * judges; `cutLeads` the same commits to their release commit (the audit's measure); `unshipped` counts the rest. `cuts`
 * maps each version cut in the window to when; `tags` names every version tag.
 * @param {{from: number, to: number, leads: number[], cutLeads?: number[], unshipped: number, cuts: Map<string, number>,
 *   tags: Map<string, number>, receipts: {at: number, lane: string, text: string}[]}} input
 */
export function summarise({from, to, leads, cutLeads = [], unshipped, cuts, tags, receipts}) {
  const sorted = [...leads].sort((a, b) => a - b), cutSorted = [...cutLeads].sort((a, b) => a - b);
  const versions = [...cuts.keys()].sort(byVersion);
  const newest = [...cuts.keys(), ...tags.keys()].sort(byVersion).at(-1);
  const holds = new Map(versions.map(version => [version, 0]));
  /** @type {Map<string, number>} */ const flakes = new Map();
  const rollbacks = [];
  for (const {at, text} of receipts) {
    const hold = /\bHOLD (v\d+\.\d+\.\d+)\b/u.exec(text);
    if (hold?.[1] !== undefined && holds.has(hold[1])) holds.set(hold[1], (holds.get(hold[1]) ?? 0) + 1);
    const flake = /^FLAKE (v\d+\.\d+\.\d+) ([^:]+):/u.exec(text);
    if (flake?.[1] !== undefined && cuts.has(flake[1])) flakes.set(flake[2] ?? '', (flakes.get(flake[2] ?? '') ?? 0) + 1);
    if (/^ROLL(?:BACK|FORWARD) v\d+\.\d+\.\d+ to v\d+\.\d+\.\d+/u.test(text) && at >= from && at < to) rollbacks.push(text.split(' (')[0] ?? text);
  }
  const holdCount = [...holds.values()].reduce((a, b) => a + b, 0);
  const burned = versions.filter(version => !tags.has(version) && newest !== undefined && byVersion(version, newest) < 0);
  const released = [...tags].filter(([, at]) => at >= from && at < to).map(([tag]) => tag).sort(byVersion);
  const p50 = quantile(sorted, 0.5), p90 = quantile(sorted, 0.9);
  const perRelease = versions.length === 0 ? 0 : holdCount / versions.length;
  const misses = [
    p50 !== undefined && p50 >= TARGET.p50Hours ? `p50 ${p50.toFixed(1)} h, target under ${TARGET.p50Hours}` : undefined,
    p90 !== undefined && p90 >= TARGET.p90Hours ? `p90 ${p90.toFixed(1)} h, target under ${TARGET.p90Hours}` : undefined,
    perRelease >= TARGET.holdsPerRelease ? `${perRelease.toFixed(1)} holds per release, target under ${TARGET.holdsPerRelease}` : undefined,
    burned.length > TARGET.burned ? `${burned.length} burned (${burned.join(', ')})` : undefined,
  ].filter(line => line !== undefined);
  return {
    from: new Date(from).toISOString(), to: new Date(to).toISOString(),
    commits: sorted.length + unshipped, shipped: sorted.length, unshipped,
    hours: {min: sorted[0], p25: quantile(sorted, 0.25), p50, p75: quantile(sorted, 0.75), p90, max: sorted.at(-1)},
    cutHours: {min: cutSorted[0], p25: quantile(cutSorted, 0.25), p50: quantile(cutSorted, 0.5), p75: quantile(cutSorted, 0.75),
      p90: quantile(cutSorted, 0.9), max: cutSorted.at(-1)},
    released, cut: versions, holds: holdCount, holdsBy: Object.fromEntries(holds), holdsPerRelease: perRelease, burned,
    flakes: Object.fromEntries(flakes), rollbacks, misses,
  };
}

/** @param {number | undefined} hours */
const h = hours => (hours === undefined ? '-' : hours.toFixed(1));

/** @param {ReturnType<typeof summarise>} report */
export function reportLines(report) {
  const {hours, cutHours: cut} = report;
  return [
    `Release report ${report.from.slice(0, 16)}Z to ${report.to.slice(0, 16)}Z (meta LEAN-RELEASE LR9)`,
    `  commit to the production tag: p50 ${h(hours.p50)} h, p90 ${h(hours.p90)} h (p25 ${h(hours.p25)}, p75 ${h(hours.p75)}, min ${h(hours.min)}, max ${h(hours.max)}); ${report.commits} commits, ${report.unshipped} not shipped yet`,
    `  commit to the release commit (the 12-02 audit's measure, not judged): p50 ${h(cut.p50)} h, p90 ${h(cut.p90)} h (p25 ${h(cut.p25)}, p75 ${h(cut.p75)}, max ${h(cut.max)})`,
    `  releases: ${report.released.length} (${report.released.join(', ') || 'none'}); cut ${report.cut.length} (${report.cut.join(', ') || 'none'})`,
    `  holds: ${report.holds}, ${report.holdsPerRelease.toFixed(1)} per cut (${Object.entries(report.holdsBy).filter(([, n]) => n > 0).map(([v, n]) => `${v} ${n}`).join(', ') || 'none'})`,
    `  burned: ${report.burned.length}${report.burned.length > 0 ? ` (${report.burned.join(', ')})` : ''}`,
    `  flakes: ${Object.entries(report.flakes).map(([leg, n]) => `${leg} ${n}`).join(', ') || 'none'}`,
    `  rollbacks: ${report.rollbacks.length}${report.rollbacks.length > 0 ? ` (${report.rollbacks.join('; ')})` : ''}`,
    `  target (p50 under ${TARGET.p50Hours} h, p90 under ${TARGET.p90Hours} h, under ${TARGET.holdsPerRelease} holds per release, none burned): ${report.misses.length === 0 ? 'met' : `MISSED: ${report.misses.join('; ')}`}`,
  ];
}

/** A miss by the measure it names (p50, p90, holds, burned). @param {string} miss */
const missName = miss => miss.split(/[ ,]/u).find(word => ['p50', 'p90', 'holds', 'burned'].includes(word)) ?? miss;

/** The receipt meta's Alarms list reads, under 200 characters: misses by name only. @param {ReturnType<typeof summarise>} report */
export function reportReceipt(report) {
  return `RELEASE-REPORT ${report.from.slice(0, 10)}..${report.to.slice(0, 10)}: p50 ${h(report.hours.p50)} h, p90 ${h(report.hours.p90)} h, `
    + `${report.released.length} releases, ${report.holdsPerRelease.toFixed(1)} holds per release, ${report.burned.length} burned, `
    + `${Object.values(report.flakes).reduce((a, b) => a + b, 0)} flakes, ${report.rollbacks.length} rollbacks; `
    + `target ${report.misses.length === 0 ? 'met' : `MISSED (${report.misses.map(missName).join(', ')})`}`;
}

// --- CLI ---

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
/** @param {string[]} args */
const git = args => execFileSync('git', args, {cwd: root, encoding: 'utf8', maxBuffer: 1 << 28}).trim();

async function main() {
  const {values} = parseArgs({options: {from: {type: 'string'}, to: {type: 'string'}, json: {type: 'boolean'}, receipt: {type: 'boolean'}}});
  const to = values.to === undefined ? Date.now() : Date.parse(values.to);
  const from = values.from === undefined ? to - 7 * DAY : Date.parse(values.from);
  if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to) throw new Error('--from and --to are ISO times, --from first');
  const receiptsFile = process.env.WS_RECEIPTS_LOG ?? join(homedir(), '.cache/wildshard/lane-receipts.log');
  const timesDir = join(homedir(), '.cache/wildshard/plan-artifacts/release-qa/times');
  const main = spawnSync('git', ['rev-parse', '--verify', '--quiet', 'origin/main'], {cwd: root}).status === 0 ? 'origin/main' : 'main';
  /** @type {Map<string, number>} the release commit time of each version tag, as the audit measured */
  const tags = new Map(git(['for-each-ref', '--format=%(refname:short)', 'refs/tags/v*']).split('\n').filter(tag => VERSION.test(tag))
    .map(tag => [tag, Number(git(['log', '-1', '--format=%ct', tag])) * 1000]));
  /** @type {Map<string, number>} each tag's own time, for "released in the window" */
  const tagged = new Map(git(['for-each-ref', '--format=%(refname:short) %(creatordate:unix)', 'refs/tags/v*']).split('\n')
    .map(line => line.split(' ')).filter(([tag = '']) => VERSION.test(tag)).map(([tag = '', at = '0']) => [tag, Number(at) * 1000]));
  const ordered = [...tags.keys()].sort(byVersion);
  const commits = git(['log', '--first-parent', main, `--since=${new Date(from - DAY).toISOString()}`, '--format=%H %ct %s']).split('\n').filter(Boolean)
    .map(line => { const [sha = '', at = '0', ...subject] = line.split(' '); return {sha, at: Number(at) * 1000, subject: subject.join(' ')}; })
    .filter(row => row.at >= from && row.at < to && !/^Merge|release v0|chore\(release\)/iu.test(row.subject));
  const leads = [], cutLeads = [];
  let unshipped = 0;
  for (const commit of commits) {
    const tag = ordered.find(name => (tags.get(name) ?? 0) >= commit.at - HOUR && spawnSync('git', ['merge-base', '--is-ancestor', commit.sha, name], {cwd: root}).status === 0);
    if (tag === undefined) unshipped++;
    else {
      leads.push(((tagged.get(tag) ?? 0) - commit.at) / HOUR);
      cutLeads.push(((tags.get(tag) ?? 0) - commit.at) / HOUR);
    }
  }
  const receipts = datedReceipts(existsSync(receiptsFile) ? readFileSync(receiptsFile, 'utf8') : '');
  /** @type {Map<string, number>} */ const cuts = new Map();
  for (const {at, text} of receipts) {
    const start = /^START (v\d+\.\d+\.\d+) /u.exec(text)?.[1];
    if (start !== undefined && at >= from && at < to && !cuts.has(start)) cuts.set(start, at);
  }
  if (existsSync(timesDir)) for (const file of readdirSync(timesDir).filter(name => /^v\d+\.\d+\.\d+\.jsonl$/u.test(name))) {
    const first = JSON.parse(readFileSync(join(timesDir, file), 'utf8').split('\n')[0] ?? '{}');
    const at = Date.parse(first.start ?? '');
    const version = file.slice(0, -6);
    if (at >= from && at < to && !cuts.has(version)) cuts.set(version, at);
  }
  for (const [tag, at] of tagged) if (at >= from && at < to && !cuts.has(tag)) cuts.set(tag, at); // a tagged version was cut
  const report = summarise({from, to, leads, cutLeads, unshipped, cuts, tags: tagged, receipts});
  console.log(values.json === true ? JSON.stringify(report, null, 2) : reportLines(report).join('\n'));
  if (values.receipt === true) {
    mkdirSync(dirname(receiptsFile), {recursive: true});
    appendFileSync(receiptsFile, `${new Date().toISOString().slice(11, 16)} UTC ${process.env.WS_LANE_NAME || 'release-report'} ${reportReceipt(report)}\n`);
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
