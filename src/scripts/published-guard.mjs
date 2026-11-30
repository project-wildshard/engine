#!/usr/bin/env node
// Meta FAST-ENGINE-RELEASE FER1 and FER10: three release steps make sense only once production's page serves the tag.
// `release.sh vX.Y.Z --published` waits for npm to list the tag, and npm latest is published only by production go-live:
// run before production it can never finish (v0.1.107's lane sat 58 minutes in it after the tag). `--merge-back` and
// `npm-final.mjs` finish a release: v0.1.107's train moved the production servers to serial 60 and left the page on
// 07264dbf, and npm-final's latest gate refused only at the end. The engine wrapper and npm-final run this first and refuse
// unless production's version.json names the tag's build.
//
//   node src/scripts/published-guard.mjs vX.Y.Z [--step=published|merge-back|npm-final]   exit 0 when production serves it
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const PRODUCTION_VERSION = 'https://play.wildshard.io/version.json';

/**
 * Why `step` must not run yet, or undefined.
 * @param {string} tag @param {{build?: unknown, clientVersion?: unknown} | undefined} served production's version.json, undefined when unreadable
 * @param {string | undefined} [build] the tag's commit; without it the served version is compared
 * @param {string} [step]
 */
export function publishedGap(tag, served, build, step = 'published') {
  const want = tag.replace(/^v/u, '');
  if (served !== undefined && (build === undefined ? served.clientVersion === want : served.build === build)) return undefined;
  const now = served === undefined ? 'production version.json is unreadable'
    : build === undefined ? `production serves ${String(served.clientVersion)}` : `production serves build ${String(served.build).slice(0, 10)} (${String(served.clientVersion)})`;
  const not = build === undefined ? want : `${tag}'s ${build.slice(0, 10)}`;
  const why = step === 'published' ? `npm lists ${tag} only after production go-live publishes it, so this would wait an hour for nothing`
    : 'the rooms may already have moved to this tag, and its page is not live';
  return `release: --${step} refused: ${now}, not ${not}. ${why}. Run the production half now: \`src/scripts/release.sh ${tag} --production\` `
    + `(production go-live, then the merge-back, whose npm-final.mjs proves npm latest) (meta FAST-ENGINE-RELEASE FER1, FER10).`;
}

/** Production's version.json, read with the agent marker. */
export async function readProduction() {
  const {agentFetch} = await import('./agent-requests.mjs');
  try {
    const response = await agentFetch(PRODUCTION_VERSION, {cache: 'no-store', signal: AbortSignal.timeout(20_000)});
    return response.ok ? /** @type {{build?: unknown, clientVersion?: unknown}} */ (await response.json()) : undefined;
  } catch { return undefined; }
}

/** The tag's commit in `cwd`, or undefined when the tag is unknown there. @param {string} tag @param {string} cwd */
export function tagBuild(tag, cwd) {
  try { return execFileSync('git', ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`], {cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim() || undefined; }
  catch { return undefined; }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const tag = process.argv[2] ?? '', step = process.argv.find(arg => arg.startsWith('--step='))?.slice('--step='.length) ?? 'published';
  if (!/^v\d+\.\d+\.\d+$/u.test(tag) || !['published', 'merge-back', 'npm-final'].includes(step)) {
    console.error('usage: published-guard.mjs vX.Y.Z [--step=published|merge-back|npm-final]');
    process.exit(2);
  }
  const gap = publishedGap(tag, await readProduction(), tagBuild(tag, process.cwd()), step);
  if (gap !== undefined) { console.error(gap); process.exitCode = 1; }
}
