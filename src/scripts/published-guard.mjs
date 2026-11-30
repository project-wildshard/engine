#!/usr/bin/env node
// Meta FAST-ENGINE-RELEASE FER1 (hand-run path): `release.sh vX.Y.Z --published` waits for npm to list the tag's version,
// and npm latest is published only by production go-live (npm-final.mjs npmStart). Run before production it can never
// finish: v0.1.107's lane sat 58 minutes in it after the tag. The engine wrapper runs this first and refuses unless
// production already serves the tag. Merge-back's npm-final.mjs is the one npm wait a release needs.
//
//   node src/scripts/published-guard.mjs vX.Y.Z      exit 0 when production serves vX.Y.Z, else 1 with why
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const PRODUCTION_VERSION = 'https://play.wildshard.io/version.json';

/**
 * Why `--published` must not run yet, or undefined. @param {string} tag
 * @param {{clientVersion?: unknown} | undefined} served production's version.json, undefined when unreadable
 */
export function publishedGap(tag, served) {
  const want = tag.replace(/^v/u, '');
  if (served !== undefined && served.clientVersion === want) return undefined;
  const now = served === undefined ? 'production version.json is unreadable' : `production serves ${String(served.clientVersion)}`;
  return `release: --published refused: ${now}, not ${want}. npm lists ${tag} only after production go-live publishes it, so `
    + `this would wait an hour for nothing. Run production now (page-release.mjs production check, then go-live), then `
    + `\`release.sh ${tag} --merge-back\`, whose npm-final.mjs proves npm latest (meta FAST-ENGINE-RELEASE FER1).`;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const tag = process.argv[2] ?? '';
  if (!/^v\d+\.\d+\.\d+$/u.test(tag)) { console.error('usage: published-guard.mjs vX.Y.Z'); process.exit(2); }
  const {agentFetch} = await import('./agent-requests.mjs');
  /** @type {{clientVersion?: unknown} | undefined} */ let served;
  try {
    const response = await agentFetch(PRODUCTION_VERSION, {cache: 'no-store', signal: AbortSignal.timeout(20_000)});
    served = response.ok ? await response.json() : undefined;
  } catch { served = undefined; }
  const gap = publishedGap(tag, served);
  if (gap !== undefined) { console.error(gap); process.exitCode = 1; }
}
