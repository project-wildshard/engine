// @vitest-environment node
// Meta FAST-ENGINE-RELEASE FER8: production's fail-fast preflight. One case per item, each refusing and naming every failed
// item at once; made-up commands and a made-up key only: nothing reaches Cloudflare, GitHub, the box or the rooms.
// oxlint-disable-next-line import/no-nodejs-modules -- A made-up Ed25519 key stands in for the release key.
import {generateKeyPairSync} from 'node:crypto';
// oxlint-disable-next-line import/no-nodejs-modules -- The train's source is read for the preflight's place in it.
import {readFileSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Source paths.
import {join} from 'node:path';
import {expect, test} from 'vitest';
import {preflight, productionChecks, workflowSecrets, type PreflightDeps, type Ran} from '../src/scripts/release-preflight.mjs';
import {releasePublicKey} from '../src/scripts/server-release/sign.mjs';

const pair = generateKeyPairSync('ed25519'), pem = pair.privateKey.export({type: 'pkcs8', format: 'pem'}).toString();
const pinnedKey = releasePublicKey(pem);
const ok = (stdout = ''): Ran => ({status: 0, stdout, stderr: '', timedOut: false});
const workflow = 'env:\n  A: ${{ secrets.E7_RELEASE_SIGNING_KEY }}\n  B: ${{ secrets.R2_ACCOUNT_ID }}\n  C: ${{ secrets.PRODUCTION_FLIP_TOKEN }}\n  T: ${{ secrets.GITHUB_TOKEN }}\n';

function deps(change: Partial<PreflightDeps> & {fail?: (file: string, args: string[]) => Ran | undefined} = {}): PreflightDeps {
  const {fail, ...rest} = change;
  return {
    home: '/home/me', pinnedKey, workflow, wrangler: 'wrangler',
    readFile: path => (path === '/home/me/.config/wildshard/e7-release-signing.pem' ? pem : undefined),
    run: (file, args) => {
      const failed = fail?.(file, args);
      if (failed !== undefined) return Promise.resolve(failed);
      if (file === 'wrangler' && args[0] === 'versions') return Promise.resolve(ok('[{"id":"v1"}]'));
      if (file === 'gh' && args[0] === 'secret') return Promise.resolve(ok(args.includes('--env') ? 'PRODUCTION_FLIP_TOKEN\n' : 'E7_RELEASE_SIGNING_KEY\nR2_ACCOUNT_ID\n'));
      return Promise.resolve(ok());
    },
    fetchStatus: () => Promise.resolve(200),
    ...rest,
  };
}
const failed = async (input: PreflightDeps) => {
  const run = await preflight(productionChecks(input), 2000);
  return {pass: run.pass, bad: run.lines.filter(line => !line.startsWith('PASS'))};
};

test('every item passes on a healthy Mac, one line each, and no value is printed', async () => {
  const run = await preflight(productionChecks(deps()), 2000);
  expect(run.pass).toBe(true);
  expect(run.lines).toHaveLength(10);
  expect(run.lines.join('\n')).not.toContain('PRIVATE');
  expect(workflowSecrets(workflow)).toEqual(['E7_RELEASE_SIGNING_KEY', 'PRODUCTION_FLIP_TOKEN', 'R2_ACCOUNT_ID']);
});

test('the signing key: missing, unparsable or not the pinned key', async () => {
  expect(await failed(deps({readFile: () => undefined}))).toEqual({pass: false, bad: ['MISSING signing key: ~/.config/wildshard/e7-release-signing.pem does not exist']});
  expect((await failed(deps({readFile: () => 'not a key'}))).bad).toEqual(['BROKEN signing key: ~/.config/wildshard/e7-release-signing.pem does not parse as an Ed25519 key']);
  expect((await failed(deps({pinnedKey: 'ab'}))).bad).toEqual(["BROKEN signing key: ~/.config/wildshard/e7-release-signing.pem's public key is not the pinned RELEASE_PUBLIC_KEY"]);
});

test('Cloudflare: whoami failing, or no version of the production Worker', async () => {
  const whoami = await failed(deps({fail: (file, args) => (file === 'wrangler' && args[0] === 'whoami' ? {status: 1, stdout: '', stderr: 'You are not authenticated.', timedOut: false} : undefined)}));
  expect(whoami.bad).toEqual(['BROKEN cloudflare login: wrangler whoami failed: You are not authenticated.']);
  const none = await failed(deps({fail: (file, args) => (file === 'wrangler' && args[0] === 'versions' ? ok('[]') : undefined)}));
  expect(none.bad).toEqual(['BROKEN cloudflare wildshard-play: wrangler lists no version of wildshard-play']);
});

test('GitHub: a secret name the workflow reads but GitHub lacks, and gh logged out', async () => {
  const lacking = await failed(deps({workflow: `${workflow}  D: \${{ secrets.ADMIN_TOKEN }}\n`}));
  expect(lacking.bad).toEqual(['MISSING github secrets: server-release.yml reads ADMIN_TOKEN, which neither the repo nor the production environment holds']);
  const out = await failed(deps({fail: (file, args) => (file === 'gh' && args[0] === 'auth' ? {status: 1, stdout: '', stderr: 'not logged in', timedOut: false} : undefined)}));
  expect(out.bad).toEqual(['BROKEN github login: gh auth status failed: not logged in']);
});

test('the box: ssh timing out names every item behind it at once', async () => {
  const down = await failed(deps({fail: file => (file === 'ssh' ? {status: null, stdout: '', stderr: '', timedOut: true} : undefined)}));
  expect(down.bad).toEqual(['BROKEN ssh wildshard-agent: ssh wildshard-agent did not answer in time',
    'BROKEN cook config: wildshard-config show cook did not answer in time', "BROKEN cook health: the cook's /health did not answer in time"]);
  const hung = await preflight([{item: 'hung', check: () => new Promise(() => undefined)}], 50);
  expect(hung.lines).toEqual(['BROKEN hung: no answer in 0.05 s']);
});

test('a rooms URL answering 521 refuses', async () => {
  const rooms = await failed(deps({fetchStatus: url => Promise.resolve(url.includes('staging') ? 200 : 521)}));
  expect(rooms.bad).toEqual(['BROKEN rooms https://rooms.wildshard.io/up: answered 521']);
});

test('the train runs the preflight before any page-release, gh workflow run or tag; the timer makes it its first step', () => {
  const train = readFileSync(join(import.meta.dirname, '../src/scripts/release-train.ts'), 'utf8');
  const at = train.indexOf("'src/scripts/release-preflight.mjs', 'production'");
  expect(at).toBeGreaterThan(0);
  for (const later of ['page-release.mjs', "'workflow', 'run'", '--prepare', '--finish', 'cook-prefill.mjs']) {
    const first = train.indexOf(later);
    if (first >= 0) expect(first, later).toBeGreaterThan(at);
  }
  const timer = readFileSync(join(import.meta.dirname, '../src/scripts/release-timer.mjs'), 'utf8');
  expect(timer).toMatch(/\[\s*\{ name: 'preflight', cwd: root, argv: \(\) => \['node', 'src\/scripts\/release-preflight\.mjs', 'production', tag\] \},/u);
});

// Meta FAST-ENGINE-RELEASE FER19: v0.1.109 found its browser slots full five minutes into local QA; the preflight says so first.
test('the preflight reports full browser slots from the release\'s side', async () => {
  const slots = (total: number, outside: number[]) => () => ({ total, releaseSlots: 4, holders: [1, 2], outside });
  const ok = await preflight(productionChecks({ ...deps(), browsers: slots(8, [3, 4, 5, 6, 7, 8]) }).filter(row => row.item === 'browser slots'), 2000);
  expect(ok.lines).toEqual(['PASS browser slots: 2 of 4 free for the release; 6 outside the ledger not counted']);
  const full = await preflight(productionChecks({ ...deps(), browsers: slots(5, [9]) }).filter(row => row.item === 'browser slots'), 2000);
  expect(full.lines[0]).toMatch(/^BROKEN browser slots: the ledger's browsers hold all 4 slots \(holders 1, 2\); local QA would wait$/u);
  expect(productionChecks(deps()).some(row => row.item === 'browser slots')).toBe(false);
});
