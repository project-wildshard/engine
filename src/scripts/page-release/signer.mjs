// Meta FAST-ENGINE-RELEASE FER5 (a): has the signer finished without signing this build? `check` waits on the channel's
// signed release file, and a held publish (`server-release.yml` → publish.mjs: `::notice title=<channel> held::<build7> is
// not signed: ...`) never signs it, so before this the wait ran to its 45-minute deadline (four times, v0.1.100 to
// v0.1.107). The tag's run (push, its head is the build), the staging release branch's run (workflow_run, the same head)
// and a hand or staging-deploy dispatch (its head is main; only its notice names the build) all count. A newer run
// still going means the answer may yet change, so it says nothing.

const REPO = 'project-wildshard/engine';
const HOUR = 3_600_000;

/**
 * @typedef {{databaseId: number, status: string, conclusion?: string, headSha: string, event: string, createdAt: string, url?: string}} SignerRun
 * @typedef {{title?: string, message?: string}} Annotation
 * @typedef {{runs: () => SignerRun[], jobs: (run: number) => {name: string, databaseId: number}[], annotations: (job: number) => Annotation[]}} SignerGitHub
 */

/**
 * The held notice of the newest finished signer run for this build and channel, or undefined while none says so.
 * @param {{build: string, channel: string, since: number, github: SignerGitHub, seen?: Map<number, string | null>}} input
 *   `since` is when the wait began: dispatches made over 6 hours before it are not this release's.
 * @returns {{held: string} | undefined}
 */
export function signerHeld({build, channel, since, github, seen = new Map()}) {
  const title = `${channel} held`, prefix = build.slice(0, 7);
  for (const run of github.runs()) {
    const ours = run.headSha === build;
    if (!ours && (run.event !== 'workflow_dispatch' || Date.parse(run.createdAt) < since - 6 * HOUR)) continue;
    if (run.status !== 'completed') return undefined;
    let held = seen.get(run.databaseId);
    if (held === undefined) {
      held = null;
      for (const job of github.jobs(run.databaseId).filter(row => row.name === 'publish')) {
        const notice = github.annotations(job.databaseId).find(row => row.title === title && row.message?.startsWith(prefix));
        if (notice?.message !== undefined) held = `${notice.message.trim()}${run.url === undefined ? '' : ` (${run.url})`}`;
      }
      seen.set(run.databaseId, held);
    }
    if (held !== null) return {held};
  }
  return undefined;
}

/**
 * The live probe for page-release.mjs, through `gh`. Each run's answer is read once.
 * @param {(args: string[]) => string} gh @param {string} build @param {string} channel @param {number} since
 * @returns {() => Promise<{held: string} | undefined>}
 */
export function ghSigner(gh, build, channel, since) {
  /** @type {Map<number, string | null>} */
  const seen = new Map();
  /** @type {SignerGitHub} */
  const github = {
    runs: () => JSON.parse(gh(['run', 'list', '-R', REPO, '--workflow', 'server-release.yml', '--limit', '10',
      '--json', 'databaseId,status,conclusion,headSha,event,createdAt,url'])),
    jobs: run => JSON.parse(gh(['run', 'view', String(run), '-R', REPO, '--json', 'jobs'])).jobs ?? [],
    annotations: job => JSON.parse(gh(['api', `repos/${REPO}/check-runs/${job}/annotations`])),
  };
  return () => Promise.resolve(signerHeld({build, channel, since, github, seen}));
}
