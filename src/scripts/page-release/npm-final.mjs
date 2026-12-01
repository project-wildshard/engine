// QA 11-26 row 90 (J505): v0.1.102 reached production at 08:27 UTC on 2026-11-28 and npm latest stayed 0.1.100, because no
// step dispatched npm-publish.yml's `publish_final`. Production go-live now starts it: npm latest must equal the tag the
// alias just moved to, or the release is not done.
//
// Meta odd jobs 11-30 row 11: v0.1.105's production go-live took 865 s against the page step's 180 s budget, because it
// watched that npm run to the end. So go-live calls npmStart: it reads npm latest and, when it is behind, dispatches
// `npm-publish.yml publish_final=<tag>` (once: an existing `npm latest <tag>` run is reused) and returns its run id
// without waiting. The proof moved, it was not dropped: npmFinal waits for that run, then reads npm latest again until it
// names the version. `src/scripts/release.sh vX.Y.Z --merge-back`, the release's last step, ends with it, and it runs
// alone as `node src/scripts/page-release/npm-final.mjs vX.Y.Z`.
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';

const ENGINE_REPO = 'project-wildshard/engine';

/**
 * @typedef {object} NpmFinalDeps
 * @property {() => Promise<string|undefined>} latest  `npm view @wildshard/engine@latest version`, fresh.
 * @property {(tag: string) => Promise<number|undefined>} existingRun  The id of an `npm latest <tag>` dispatch, if any.
 * @property {(tag: string) => Promise<number>} dispatch  `gh workflow run npm-publish.yml -f publish_final=<tag>`: the run id.
 * @property {(run: number) => Promise<string>} watch  Waits for the run and answers its conclusion.
 * @property {(line: string) => void} log
 * @property {(ms: number) => Promise<void>} sleep
 * @property {() => number} now
 * @property {number} [waitMs]  How long npm may take to show the version after the run (default 15 minutes).
 * @property {number} [pollMs]
 */

/** @param {string} tag */
function versionOf(tag) {
  if (!/^v\d+\.\d+\.\d+$/u.test(tag)) throw new Error(`npm final: ${tag} is not a release tag vX.Y.Z`);
  return tag.slice(1);
}

/**
 * Go-live's half: npm latest already at the tag, or the `publish_final` run that will put it there. Never waits for a run.
 * @param {string} tag  `vX.Y.Z`, the tag production now serves.
 * @param {Omit<NpmFinalDeps, 'watch'>} deps
 * @returns {Promise<{version: string, run?: number, already: boolean}>}
 */
export async function npmStart(tag, deps) {
  const version = versionOf(tag);
  const before = await deps.latest();
  if (before === version) {
    deps.log(`PASS npm latest is ${version}`);
    return {version, already: true};
  }
  let run = await deps.existingRun(tag);
  if (run === undefined) {
    run = await deps.dispatch(tag);
    deps.log(`npm latest is ${before ?? 'unreadable'}, not ${version}: dispatched npm-publish.yml publish_final=${tag} (run ${run})`);
  } else deps.log(`npm latest is ${before ?? 'unreadable'}, not ${version}: reusing npm-publish run ${run} for ${tag}`);
  deps.log(`npm latest follows in run ${run}; src/scripts/release.sh ${tag} --merge-back proves it (or node src/scripts/page-release/npm-final.mjs ${tag})`);
  return {version, run, already: false};
}

/**
 * The proof: npm latest names the tag. Starts the run if go-live did not, waits for it, then reads npm latest again.
 * @param {string} tag  `vX.Y.Z`, the tag production now serves.
 * @param {NpmFinalDeps} deps
 * @returns {Promise<{version: string, run?: number, already: boolean}>}  Throws when npm latest never names the version.
 */
export async function npmFinal(tag, deps) {
  const started = await npmStart(tag, deps);
  const {version, run} = started;
  if (run === undefined) return started;
  const conclusion = await deps.watch(run);
  if (conclusion !== 'success') throw new Error(`npm final: npm-publish run ${run} for ${tag} ended ${conclusion}`);
  const deadline = deps.now() + (deps.waitMs ?? 15 * 60_000);
  for (;;) {
    const now = await deps.latest();
    if (now === version) {
      deps.log(`PASS npm latest is ${version} (run ${run})`);
      return {version, run, already: false};
    }
    if (deps.now() >= deadline) throw new Error(`npm final: run ${run} passed but npm latest is ${now ?? 'unreadable'}, not ${version}`);
    await deps.sleep(deps.pollMs ?? 15_000);
  }
}

/**
 * The run's conclusion once it completed: polls while it still runs (up to 30 minutes), and names gh's own error when it
 * cannot read the run, never "unknown" (FER11).
 * @param {() => {status?: string, conclusion?: string}} view @param {(ms: number) => Promise<unknown>} sleep @param {() => number} now
 * @returns {Promise<string>}
 */
export async function finishedConclusion(view, sleep, now, limitMs = 30 * 60_000, everyMs = 30_000) {
  const deadline = now() + limitMs;
  for (;;) {
    let state;
    try { state = view(); } catch (error) {
      throw new Error(`npm final: gh could not read the npm-publish run: ${(error instanceof Error ? error.message : String(error)).split('\n')[0]}`);
    }
    if (state.status === 'completed') return state.conclusion || 'completed without a conclusion';
    if (now() >= deadline) return `still ${state.status ?? 'unread'} after ${Math.round(limitMs / 60_000)} minutes`;
    await sleep(everyMs);
  }
}

// v0.1.111: npm-publish run 46606210645 finished at 08:24 UTC, but `npm view ... --prefer-online` kept answering 0.1.107
// until after 08:39, so the merge-back held on a 15-minute deadline. The registry's dist-tags endpoint is not served from
// that cache and named 0.1.111 at once (meta FAST-ENGINE-RELEASE FER22).
export const DIST_TAGS = 'https://registry.npmjs.org/-/package/@wildshard/engine/dist-tags';

/**
 * npm latest: the registry's dist-tags first, else `npm view`.
 * @param {() => Promise<unknown>} tags  The dist-tags JSON, or undefined.
 * @param {() => string} view  `npm view @wildshard/engine@latest version`.
 * @returns {Promise<string|undefined>}
 */
export async function latestVersion(tags, view) {
  try {
    const latest = /** @type {{latest?: unknown}|undefined} */ (await tags())?.latest;
    if (typeof latest === 'string' && latest) return latest;
  } catch { /* the npm CLI below */ }
  try { return view() || undefined; } catch { return undefined; }
}

/**
 * npm and gh from `root`, for page-release.mjs and this file's command line.
 * @param {string} root  The engine checkout gh and npm run in.
 * @param {(line: string) => void} log
 * @returns {NpmFinalDeps}
 */
export function cliDeps(root, log) {
  const cli = (/** @type {string} */ file, /** @type {string[]} */ argv, /** @type {string|undefined} */ input = undefined) =>
    execFileSync(file, argv, {cwd: root, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...(input === undefined ? {} : {input})}).trim();
  return {
    latest: () => latestVersion(
      async () => {
        const response = await fetch(DIST_TAGS, {headers: {accept: 'application/json', 'cache-control': 'no-cache'}});
        return response.ok ? /** @type {unknown} */ (await response.json()) : undefined;
      },
      () => cli('npm', ['view', '@wildshard/engine@latest', 'version', '--prefer-online']),
    ),
    existingRun: async tag => {
      const runs = JSON.parse(cli('gh', ['run', 'list', '-R', ENGINE_REPO, '--workflow', 'npm-publish.yml', '--event', 'workflow_dispatch', '--limit', '50', '--json', 'displayTitle,databaseId,conclusion']));
      return runs.find((/** @type {{displayTitle: string, conclusion: string}} */ run) => run.displayTitle === `npm latest ${tag}` && run.conclusion !== 'failure' && run.conclusion !== 'cancelled')?.databaseId;
    },
    dispatch: async tag => {
      const answer = cli('gh', ['workflow', 'run', 'npm-publish.yml', '-R', ENGINE_REPO, '--ref', 'main', '--json'], JSON.stringify({publish_final: tag}));
      const run = Number(/actions\/runs\/(\d+)/u.exec(answer)?.[1]);
      if (!Number.isSafeInteger(run) || run <= 0) throw new Error(`could not confirm the npm-publish dispatch for ${tag}`);
      return run;
    },
    // FER11 (v0.1.107): a gh error was swallowed and the run reported "ended unknown" while it still ran.
    watch: async run => {
      try { cli('gh', ['run', 'watch', String(run), '-R', ENGINE_REPO, '--exit-status', '--interval', '60']); } catch { /* read below */ }
      return finishedConclusion(() => JSON.parse(cli('gh', ['run', 'view', String(run), '-R', ENGINE_REPO, '--json', 'status,conclusion'])), delay, Date.now);
    },
    log, sleep: delay, now: () => Date.now(),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [tag, ...rest] = process.argv.slice(2);
  if (tag === undefined || rest.length > 0) {
    console.error('usage: node src/scripts/page-release/npm-final.mjs vX.Y.Z');
    process.exit(2);
  }
  // FER10 (v0.1.107): npm latest follows the production page; refuse while production serves another build.
  const {publishedGap, readProduction, tagBuild} = await import('../published-guard.mjs');
  const gap = process.env.ALLOW_PAGE_BEHIND === '1' ? undefined : publishedGap(tag, await readProduction(), tagBuild(tag, process.cwd()), 'npm-final');
  if (gap !== undefined) { console.error(gap); process.exit(1); }
  try { await npmFinal(tag, cliDeps(process.cwd(), line => console.log(line))); }
  catch (error) {
    console.error(`${error instanceof Error ? error.message : String(error)}; the release is not done until npm latest is ${tag.slice(1)}`);
    process.exitCode = 1;
  }
}
