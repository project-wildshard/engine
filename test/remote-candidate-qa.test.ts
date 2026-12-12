// Lane remote-qa (draft): the remote candidate QA's verdict reading. No network, no gh, no browser: gh and the private health
// read are fakes, and the remote run's artifact is a file the fake gh writes.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CHANNELS, qaGap, zoneEntryGap } from '../src/scripts/page-release/flow.mjs';
import { checkedCandidate, dispatchInputs, healthFindings, readQualification, readZoneEntry, remoteCandidateQa, remoteLeg }
  from '../src/scripts/remote-candidate-qa.mjs';
import { isScratch, isStagingVersionUrl, keepScratch, mirror, packPaths, readInputs, treeDigest, unpackPaths }
  from '../src/scripts/remote-candidate-qa-runner.mjs';

const build = 'a'.repeat(40);
const release = 'v0.1.142';
const id = '283a33ea-32c0-4f71-add8-63c8913c620f';
const url = 'https://283a33ea-wildshard-play-staging.wildshard.workers.dev';
const candidate = { deployment: { id, url }, serial: 208 };
const run = { id: 7, url: 'https://github.com/project-wildshard/engine/actions/runs/7', conclusion: 'success', ref: 'plan/remote-qa' };
const healthy = { build, serial: 208, now: 1, allowOrigin: CHANNELS.staging.origin };
const passing = {
  qa: true, kind: 'candidate', full: true, build, release, url: CHANNELS.staging.origin, deploymentId: id, roomsSerial: 208,
  hold: false, worst: 'none', status: 'pass', findings: [],
  scenarios: ['K1', 'K2', 'K3', 'K4', 'K5', 'K6'].map(scenario => ({ id: scenario, status: 'ran', legs: [] })),
  proofs: [{ id: 'doctor', browser: 'chromium', pass: true, seconds: 40, playedMs: 0, log: 'run.log' }],
};
const dirs: string[] = [];
const scratch = () => { const dir = mkdtempSync(join(tmpdir(), 'remote-qa-')); dirs.push(dir); return dir; };
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe('the served file list and digest', () => {
  it('round-trips the list and refuses a path outside dist/', () => {
    const paths = ['index.html', 'assets/a-1.js', '.vite/manifest.json'];
    expect(unpackPaths(packPaths(paths))).toEqual([...paths].sort());
    for (const bad of ['../etc/passwd', '/abs', 'a//b', 'a/./b', 'a\\b']) expect(() => unpackPaths(packPaths([bad]))).toThrow(/unsafe/u);
  });

  it('digests every byte and every name', () => {
    const dir = scratch();
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), 'page');
    writeFileSync(join(dir, 'assets', 'a.js'), 'code');
    const digest = treeDigest(dir, ['index.html', 'assets/a.js']);
    expect(treeDigest(dir, ['assets/a.js', 'index.html'])).toBe(digest);
    writeFileSync(join(dir, 'assets', 'a.js'), 'code!');
    expect(treeDigest(dir, ['index.html', 'assets/a.js'])).not.toBe(digest);
    expect(treeDigest(dir, ['index.html'])).not.toBe(digest);
  });

  it('mirrors each listed path from the version URL, retrying a failed read', async () => {
    const dist = join(scratch(), 'dist');
    const seen: string[] = [];
    let flaky = 0;
    const get = (address: string) => {
      seen.push(address);
      if (address.endsWith('a%20b.js') && flaky++ === 0) return Promise.reject(new Error('reset'));
      return Promise.resolve(Buffer.from(address));
    };
    await mirror({ url, dist, paths: ['index.html', 'assets/a b.js'], get });
    expect(readFileSync(join(dist, 'assets', 'a b.js'), 'utf8')).toBe(`${url}/assets/a%20b.js`);
    expect(seen.filter(address => address.endsWith('a%20b.js'))).toHaveLength(2);
  });
});

describe('the dispatch inputs', () => {
  const env = { WS_RCQ_LEG: 'qualification', WS_RCQ_RELEASE: release, WS_RCQ_BUILD: build, WS_RCQ_DEPLOYMENT_URL: url,
    WS_RCQ_DEPLOYMENT_ID: id, WS_RCQ_SERIAL: '208', WS_RCQ_DIGEST: 'b'.repeat(64), WS_RCQ_PATHS: packPaths(['index.html']) };

  it('reads a well-formed dispatch', () => {
    expect(readInputs(env)).toEqual({ leg: 'qualification', release, build, deployment: { id, url }, serial: 208, digest: 'b'.repeat(64),
      paths: ['index.html'] });
  });

  it('refuses another Worker, a URL for another version and a malformed input', () => {
    expect(isStagingVersionUrl(url, id)).toBe(true);
    expect(isStagingVersionUrl(url.replace('staging', 'preview'), id)).toBe(false);
    expect(() => readInputs({ ...env, WS_RCQ_DEPLOYMENT_URL: 'https://283a33ea-wildshard-play.wildshard.workers.dev' })).toThrow(/deployment_url/u);
    expect(() => readInputs({ ...env, WS_RCQ_DEPLOYMENT_ID: id.replace('283a33ea', '00000000') })).toThrow(/deployment_url/u);
    expect(() => readInputs({ ...env, WS_RCQ_LEG: 'live' })).toThrow(/leg/u);
    expect(() => readInputs({ ...env, WS_RCQ_BUILD: 'main' })).toThrow(/build/u);
    expect(() => readInputs({ ...env, WS_RCQ_SERIAL: '208; rm -rf /' })).toThrow(/serial/u);
  });

  it('sends the candidate the staging check named', () => {
    const args = dispatchInputs({ leg: 'zone-entry', release, build, candidate, paths: 'P', digest: 'D', request: 'r1' });
    expect(args.filter((_, at) => at % 2 === 1)).toEqual([
      'leg=zone-entry', `release=${release}`, `build=${build}`, `deployment_url=${url}`, `deployment_id=${id}`, 'serial=208', 'digest=D',
      'request=r1', 'paths=P']);
  });

  it('is off unless the release lane asks for it', () => {
    expect(remoteCandidateQa({})).toBe(false);
    expect(remoteCandidateQa({ WS_REMOTE_CANDIDATE_QA: 'true' })).toBe(false);
    expect(remoteCandidateQa({ WS_REMOTE_CANDIDATE_QA: '1' })).toBe(true);
  });
});

describe('reading the remote qualification verdict', () => {
  it('keeps a clean candidate verdict a pass, and production reads it like the Mac\'s', () => {
    const judged = readQualification({ verdict: passing, build, release, candidate, before: healthy, after: healthy, run });
    expect(judged.hold).toBe(false);
    expect(judged.status).toBe('pass');
    expect(judged.remote).toMatchObject({ run: run.url, runId: 7 });
    expect(qaGap(judged, build)).toBeUndefined();
  });

  it('keeps a held verdict held', () => {
    const k4 = { scenario: 'K4', key: 'play', severity: 'P0', source: 'check', text: 'never reached play within 90000 ms' };
    const judged = readQualification({ verdict: { ...passing, hold: true, worst: 'P0', status: 'hold', findings: [k4] }, build, release,
      candidate, before: healthy, after: healthy, run });
    expect(judged.hold).toBe(true);
    expect(qaGap(judged, build)).toMatch(/P0 K4 never reached play/u);
  });

  it('holds when the Doctor\'s private health disagrees before or after the run', () => {
    for (const [before, after, why] of [
      [{ ...healthy, build: 'c'.repeat(40) }, healthy, /serves cccccccc/u],
      [healthy, { ...healthy, serial: 209 }, /rooms\/209, not rooms\/208/u],
      [{ problem: 'unread (timeout)' }, healthy, /unread/u],
      [healthy, { ...healthy, allowOrigin: null }, /CORS/u],
    ] as const) {
      const judged = readQualification({ verdict: passing, build, release, candidate, before, after, run });
      expect(judged.hold).toBe(true);
      expect(judged.findings[0]).toMatchObject({ scenario: 'doctor', key: 'private-health', severity: 'P0' });
      expect(judged.findings[0].text).toMatch(why);
      expect(qaGap(judged, build)).toMatch(/P0 doctor/u);
    }
    expect(healthFindings({ before: healthy, after: healthy, build, serial: 208 })).toEqual([]);
  });

  it('refuses a missing verdict or one for another build, version, Worker version or rooms serial', () => {
    expect(qaGap(readQualification({ verdict: undefined, build, release, candidate, before: healthy, after: healthy, run }), build))
      .toMatch(/wrote no verdict \(success\)/u);
    for (const [change, why] of [
      [{ build: 'c'.repeat(40) }, /names cccccccc/u], [{ release: 'v0.1.141' }, /names v0.1.141/u],
      [{ deploymentId: 'other' }, /Worker version other/u], [{ roomsSerial: 207 }, /rooms\/207/u],
      [{ kind: 'local' }, /not a candidate/u],
    ] as const) {
      const judged = readQualification({ verdict: { ...passing, ...change }, build, release, candidate, before: healthy, after: healthy, run });
      expect(qaGap(judged, build)).toMatch(why);
    }
  });
});

describe('reading the remote zone-entry proof', () => {
  it('passes the proof to zoneEntryGap unchanged, and fails a run that wrote none', () => {
    const held = { build, mode: 'smoke', engine: 'webkit', profile: 'phone', pass: false,
      failure: { from: 'driftwood-isle', to: 'pine-hollow', reason: 'never reached play within 90000 ms' } };
    expect(zoneEntryGap(readZoneEntry({ proof: held, run }), build)).toBe('driftwood-isle -> pine-hollow: never reached play within 90000 ms');
    expect(() => readZoneEntry({ proof: undefined, run: { ...run, conclusion: 'failure' } })).toThrow(/ended without a verdict: failure/u);
  });
});

describe('one remote leg end to end, with a fake gh', () => {
  function stage() {
    const root = scratch();
    mkdirSync(join(root, 'dist'), { recursive: true });
    writeFileSync(join(root, 'dist', 'index.html'), 'page');
    writeFileSync(join(root, 'dist', '_headers'), '# host only');
    mkdirSync(join(root, 'tmp', 'page-release'), { recursive: true });
    writeFileSync(join(root, 'tmp', 'page-release', `staging-${build}.json`),
      JSON.stringify({ check: { build, channel: 'staging', deployment: { id, url }, serial: 208 } }));
    return root;
  }

  it('reads the staging check the stage clone recorded, and refuses without one', () => {
    expect(checkedCandidate(stage(), build)).toEqual(candidate);
    expect(() => checkedCandidate(scratch(), build)).toThrow(/completed staging check/u);
  });

  it('dispatches, finds its run, downloads the verdict and writes it where go-live keeps it', async () => {
    const root = stage(), out = scratch();
    const calls: string[][] = [];
    const gh = (args: string[]) => {
      calls.push(args);
      if (args[0] === 'workflow') return '';
      const request = calls[0]?.find(arg => arg.startsWith('request='))?.slice('request='.length) ?? '';
      if (args[0] === 'run' && args[1] === 'list') {
        return JSON.stringify([{ databaseId: 7, url: run.url, status: 'in_progress', conclusion: '', displayTitle: `candidate QA qualification ${release} ${request}` }]);
      }
      if (args[0] === 'run' && args[1] === 'view') return JSON.stringify({ status: 'completed', conclusion: 'success' });
      if (args[0] === 'run' && args[1] === 'download') {
        expect(args[4]).toBe(`candidate-qa-qualification-${request}`);
        const dir = join(args[6] ?? '', 'qualification');
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'verdict.json'), JSON.stringify(passing));
        writeFileSync(join(args[6] ?? '', 'run.log'), 'staging-qa PASS v0.1.142 aaaaaaaa: 9.0 min\n');
        return '';
      }
      throw new Error(`unexpected gh ${args.join(' ')}`);
    };
    const lines: string[] = [];
    const judged = await remoteLeg({ leg: 'qualification', root, build, release, dir: join(out, 'qualification'), logFile: join(out, 'qualification.log'),
      log: line => { lines.push(line); }, ref: 'plan/remote-qa', gh, health: () => Promise.resolve(healthy), pollMs: 1 });
    expect(qaGap(judged, build)).toBeUndefined();
    const dispatch = calls[0] ?? [];
    expect(dispatch.slice(0, 5)).toEqual(['workflow', 'run', 'release-candidate-qa.yml', '--ref', 'plan/remote-qa']);
    // the list leaves out the file the host reads itself, as PV22's served paths do
    expect(unpackPaths(dispatch.find(arg => arg.startsWith('paths='))?.slice('paths='.length) ?? '')).toEqual(['index.html']);
    expect(dispatch).toContain(`digest=${treeDigest(join(root, 'dist'), ['index.html'])}`);
    expect(JSON.parse(readFileSync(join(out, 'qualification', 'verdict.json'), 'utf8')).remote.run).toBe(run.url);
    expect(readFileSync(join(out, 'qualification.log'), 'utf8')).toMatch(/staging-qa PASS/u);
    expect(lines.at(-1)).toBe('remote-qa qualification: PASS');
  });

  it('turns a run whose artifact never arrived into a problem, not a pass', async () => {
    const root = stage(), out = scratch();
    let request = '';
    const gh = (args: string[]) => {
      if (args[0] === 'workflow') { request = args.find(arg => arg.startsWith('request='))?.slice('request='.length) ?? ''; return ''; }
      if (args[1] === 'list') return JSON.stringify([{ databaseId: 8, url: run.url, status: 'completed', conclusion: 'failure', displayTitle: request }]);
      throw new Error('no artifact');
    };
    const judged = await remoteLeg({ leg: 'qualification', root, build, release, dir: join(out, 'q'), logFile: join(out, 'q.log'),
      log: () => undefined, gh, health: () => Promise.resolve(healthy), pollMs: 1 });
    expect(qaGap(judged, build)).toMatch(/wrote no verdict \(failure\)/u);
    expect(existsSync(join(out, 'q', 'verdict.json'))).toBe(false);
    expect(readFileSync(join(out, 'q.log'), 'utf8')).toMatch(/no verdict artifact/u);
  });
});

describe('keeping the runner scratch', () => {
  it('the preload copies a scratch directory out just before release-run.mjs removes it', async () => {
    const root = scratch(), keep = scratch();
    const work = join(root, 'tmp', 'remote-qa', 'zone-Zz9999');
    mkdirSync(work, { recursive: true });
    writeFileSync(join(work, 'zone-entry.json'), '{}');
    const saved = { keep: process.env['WS_QA_KEEP_DIR'], lane: process.env['WS_LANE_NAME'] };
    process.env['WS_QA_KEEP_DIR'] = keep;
    process.env['WS_LANE_NAME'] = 'remote-qa';
    const fs = (await import('node:fs')).default;
    const { syncBuiltinESMExports } = await import('node:module');
    const original = fs.rmSync;
    try {
      await import('../src/scripts/remote-candidate-qa-keep.mjs');
      fs.rmSync(work, { recursive: true, force: true });
    } finally {
      // vitest isolates modules per file; put the builtin back for the rest of this file anyway
      fs.rmSync = original;
      syncBuiltinESMExports();
      if (saved.keep === undefined) delete process.env['WS_QA_KEEP_DIR']; else process.env['WS_QA_KEEP_DIR'] = saved.keep;
      if (saved.lane === undefined) delete process.env['WS_LANE_NAME']; else process.env['WS_LANE_NAME'] = saved.lane;
    }
    expect(existsSync(work)).toBe(false);
    expect(readFileSync(join(keep, 'zone-Zz9999', 'zone-entry.json'), 'utf8')).toBe('{}');
  });

  it('copies only this lane\'s release scratch, never profiles or the certificate', () => {
    const root = scratch(), keep = scratch();
    const work = join(root, 'tmp', 'remote-qa', 'qa-AbC123');
    expect(isScratch(work, 'remote-qa')).toBe(true);
    expect(isScratch(join(root, 'tmp', 'other', 'qa-AbC123'), 'remote-qa')).toBe(false);
    expect(isScratch(join(work, 'K1'), 'remote-qa')).toBe(false);
    for (const dir of ['K1', 'candidate-store/v0.1.139/profiles', 'candidate-cert-x']) mkdirSync(join(work, dir), { recursive: true });
    writeFileSync(join(work, 'K1', 'clip.webm'), 'video');
    writeFileSync(join(work, 'candidate-store', 'v0.1.139', 'profiles', 'note.json'), '{}');
    writeFileSync(join(work, 'candidate-cert-x', 'site.key'), 'key');
    keepScratch(work, keep);
    expect(readFileSync(join(keep, 'qa-AbC123', 'K1', 'clip.webm'), 'utf8')).toBe('video');
    expect(existsSync(join(keep, 'qa-AbC123', 'candidate-store', 'v0.1.139', 'profiles'))).toBe(false);
    expect(existsSync(join(keep, 'qa-AbC123', 'candidate-cert-x'))).toBe(false);
  });
});
