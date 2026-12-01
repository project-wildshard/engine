import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { expect, test, vi } from 'vitest';
import { CHANNELS, QA_LEGS } from '../scripts/page-release/flow.mjs';
import { deployStaging, toolsRoot } from '../scripts/page-release/staging-deploy.mjs';
import { LEGS } from '../scripts/staging-qa-budget.mjs';

const { spawn } = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock('node:child_process', async original => ({ ...await original(), spawn }));
vi.mock('../../src/scripts/server-release/sign.mjs', () => ({ readPublication: JSON.parse }));

test('staging moves a qualified alias when rooms have switched and MS9 has no witness', async () => {
  const root = mkdtempSync('tmp/staging-ms9-');
  const out = join(root, 'delivery');
  const build = 'a'.repeat(40), source = 'b'.repeat(40), release = 'v0.1.65';
  const { origin } = CHANNELS.staging;
  const ran = ids => ids.map(id => ({ id, status: 'ran' }));
  const base = { qa: true, full: true, release, hold: false };
  const childOutputs = [];
  spawn.mockImplementation(fakeJobs({ build, base, ran, origin, childOutputs }));
  const phase = vi.fn(async () => undefined);
  try {
    await deployStaging({
      root, out, build, source, release, phase, log: vi.fn(),
      localQa: { ...base, kind: 'local', build: source, url: 'http://localhost:4400', scenarios: ran(LEGS.local) },
      readState: () => ({ build: {}, upload: {},
        check: { deployment: { url: 'https://candidate.example' }, serial: 131 } }),
      get: async url => url === CHANNELS.staging.release ? { engineBuild: build } : { build: source },
    });
    expect(phase).toHaveBeenCalledExactlyOnceWith('go-live', expect.objectContaining({ kind: 'candidate', build }));
    const verdict = JSON.parse(readFileSync(join(out, 'verdict.json'), 'utf8'));
    // RETIRE-PACKS-BUCKET RP10: the verdict names no content set (QA 11-25 row 131's byte comparison retired with the sets)
    expect(verdict).toMatchObject({ status: 'pass', hold: false, aliasMoved: true });
    expect(verdict).not.toHaveProperty('contentBase');
    expect(verdict.findings).toEqual([expect.objectContaining({ key: 'rooms-already-switched', severity: 'P2' })]);
    expect(JSON.parse(readFileSync(join(out, 'qualification', 'leg.json'), 'utf8'))).toMatchObject({ build, kind: 'candidate' });
    expect(JSON.parse(readFileSync(join(out, 'live', 'leg.json'), 'utf8'))).toMatchObject({ build, kind: 'staging' });
    expect(JSON.parse(readFileSync(join(out, 'zone-entry', 'zone-entry.json'), 'utf8'))).toMatchObject({ build, pass: true });
    expect(childOutputs).toHaveLength(3);
    expect(childOutputs.some(dir => existsSync(dir))).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// QA 11-25 row 120: every staging train from v0.1.94 noted only "could not arm or read its baseline", and the observer's
// log went with the run's scratch, so the cause (a pre-lean baseline's builder path) hid for a day.
test('an observer that cannot arm says why and keeps its log', async () => {
  const root = mkdtempSync('tmp/staging-ms9-');
  const out = join(root, 'delivery');
  const build = 'a'.repeat(40), source = 'b'.repeat(40), release = 'v0.1.65';
  const { origin } = CHANNELS.staging;
  const ran = ids => ids.map(id => ({ id, status: 'ran' }));
  const base = { qa: true, full: true, release, hold: false };
  spawn.mockImplementation(fakeJobs({ build, base, ran, origin, childOutputs: [] }));
  try {
    await deployStaging({
      root, out, build, source, release, phase: vi.fn(async () => undefined), log: vi.fn(),
      localQa: { ...base, kind: 'local', build: source, url: 'http://localhost:4400', scenarios: ran(LEGS.local) },
      readState: () => ({ upload: {}, check: { deployment: { url: 'https://candidate.example' }, serial: 131 } }),
      get: async url => url === CHANNELS.staging.release ? { engineBuild: 'c'.repeat(40) } : { build: source },
    });
    const verdict = JSON.parse(readFileSync(join(out, 'verdict.json'), 'utf8'));
    expect(verdict.findings).toEqual([expect.objectContaining({ key: 'baseline-unavailable', severity: 'P2',
      text: expect.stringMatching(/could not arm or read its baseline \(client-prepare; mmo\.log kept\)/u) })]);
    expect(readFileSync(join(out, 'mmo.log'), 'utf8')).toMatch(/"reason":"client-prepare"/u);
    expect(JSON.parse(readFileSync(join(out, 'mmo-observer.json'), 'utf8'))).toMatchObject({ status: 'refused', reason: 'client-prepare' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Meta FAST-ENGINE-RELEASE FER33: the release train seats the observer before it publishes the server book, which lets the
// exact CI's signer switch the rooms before go-live starts. Go-live then arms no second observer and reads the train's report.
test('go-live arms no observer of its own when the train armed one, and reads the report the train writes', async () => {
  const root = mkdtempSync('tmp/staging-ms9-');
  const out = join(root, 'delivery');
  const build = 'a'.repeat(40), source = 'b'.repeat(40), release = 'v0.1.65';
  const { origin } = CHANNELS.staging;
  const ran = ids => ids.map(id => ({ id, status: 'ran' }));
  const base = { qa: true, full: true, release, hold: false };
  const jobs = fakeJobs({ build, base, ran, origin, childOutputs: [] });
  const started = [];
  spawn.mockImplementation((file, args) => {
    started.push(args.join(' '));
    // The train's observer reports while candidate QA runs.
    if (args.includes('--deploy-checks')) writeFileSync(join(out, 'mmo-observer.json'), JSON.stringify({
      status: 'observed', continuity: 'restored', to: { build, serial: 131 } }));
    return jobs(file, args);
  });
  const readState = () => ({ upload: {}, check: { deployment: { url: 'https://candidate.example' }, serial: 131 } });
  const input = { root, out, build, source, release, log: vi.fn(), readState,
    localQa: { ...base, kind: 'local', build: source, url: 'http://localhost:4400', scenarios: ran(LEGS.local) },
    get: async url => url === CHANNELS.staging.release ? { engineBuild: 'c'.repeat(40) } : { build: source } };
  try {
    await deployStaging({ ...input, phase: vi.fn(async () => undefined), observerArmed: true });
    expect(started.filter(line => line.includes('mmo-release-observer.mjs'))).toEqual([]);
    expect(JSON.parse(readFileSync(join(out, 'verdict.json'), 'utf8'))).toMatchObject({ status: 'pass', findings: [] });
    // Armed, but its report never came: go-live says so, and still arms none.
    rmSync(out, { recursive: true, force: true });
    spawn.mockImplementation((file, args) => { started.push(args.join(' ')); return jobs(file, args); });
    await deployStaging({ ...input, phase: vi.fn(async () => undefined), observerArmed: true });
    expect(started.filter(line => line.includes('mmo-release-observer.mjs'))).toEqual([]);
    expect(JSON.parse(readFileSync(join(out, 'verdict.json'), 'utf8')).findings)
      .toEqual([expect.objectContaining({ key: 'continuity-unverified', severity: 'P2' })]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Meta FAST-ENGINE-RELEASE FER34: v0.1.112's attempt 4 walked the whole tour after attempt 3's passed, and attempt 3 ran all of
// candidate QA after attempt 2's passed. A retry on the same deployment and rooms serial keeps the passing leg and resumes a
// tour held on crossings; made-up legs, nothing walks.
test('a staging retry keeps a passing leg on the same deployment and rooms serial and resumes a held tour', async () => {
  const root = mkdtempSync('tmp/staging-fer34-');
  const build = 'a'.repeat(40), source = 'b'.repeat(40), release = 'v0.1.65';
  const { origin } = CHANNELS.staging;
  const ran = ids => ids.map(id => ({ id, status: 'ran' }));
  const base = { qa: true, full: true, release, hold: false };
  const place = { deploymentId: 'candidate-worker', serial: 131 };
  const passedQa = { ...base, build, kind: 'candidate', url: origin, scenarios: ran(QA_LEGS.candidate), deploymentId: 'candidate-worker', roomsSerial: 131 };
  const heldTour = { build, mode: 'smoke', engine: 'webkit', profile: 'phone', pass: false, seed: 7,
    failure: { from: 'far-reach', to: 'nine-dragon', reason: 'seated inland' }, failures: [{ from: 'far-reach', to: 'nine-dragon' }] };
  const passedTour = { build, engine: 'webkit', profile: 'phone', pass: true, expected: 2,
    arrivals: [{ from: 'driftwood-isle', to: 'far-reach' }, { from: 'far-reach', to: 'driftwood-isle' }] };
  const run = async (name, prior, serial = 131) => {
    const legsFrom = join(root, `${name}.json`), out = join(root, name), started = [];
    writeFileSync(legsFrom, JSON.stringify({ build, hold: true, deploy: { candidate: place, ...prior } }));
    const jobs = fakeJobs({ build, base, ran, origin, childOutputs: [] });
    spawn.mockImplementation((file, args) => { started.push(args.join(' ')); return jobs(file, args); });
    const phase = vi.fn(async () => undefined);
    await deployStaging({ root, out, build, source, release, phase, log: vi.fn(), legsFrom, observerArmed: true,
      localQa: { ...base, kind: 'local', build: source, url: 'http://localhost:4400', scenarios: ran(LEGS.local) },
      readState: () => ({ upload: {}, check: { deployment: { id: 'candidate-worker', url: 'https://candidate.example' }, serial: 131 } }),
      get: async url => url === CHANNELS.staging.release ? { engineBuild: build } : url === CHANNELS.staging.health ? { serial } : { build: source } });
    return { out, phase, qa: started.filter(line => line.includes('--deploy-checks')), tour: started.filter(line => line.includes('zone-entry-tour.mjs')),
      verdict: JSON.parse(readFileSync(join(out, 'verdict.json'), 'utf8')), legsFrom };
  };
  try {
    // After a tour hold: candidate QA is kept, the held crossings resume, and the page is neither uploaded nor checked again.
    const tourHeld = await run('tour-held', { qualification: passedQa, zoneEntry: heldTour });
    expect(tourHeld.qa).toEqual([]);
    expect(tourHeld.tour).toEqual([expect.stringContaining(`--zone-entry-resume=${tourHeld.legsFrom}`)]);
    expect(tourHeld.phase).toHaveBeenCalledExactlyOnceWith('go-live', expect.objectContaining({ deploymentId: 'candidate-worker' }));
    expect(tourHeld.verdict).toMatchObject({ status: 'pass', deploy: { candidate: place, qualification: passedQa } });
    expect(JSON.parse(readFileSync(join(tourHeld.out, 'qualification', 'leg.json'), 'utf8'))).toEqual(passedQa);
    // After a QA hold: the passing tour is kept and candidate QA runs again.
    const qaHeld = await run('qa-held', { qualification: { ...passedQa, hold: true }, zoneEntry: passedTour });
    expect(qaHeld.tour).toEqual([]);
    expect(qaHeld.qa).toHaveLength(1);
    expect(qaHeld.verdict).toMatchObject({ status: 'pass', deploy: { zoneEntry: passedTour } });
    // The rooms moved on since: the page is checked again before any leg runs.
    const moved = await run('moved', { qualification: passedQa, zoneEntry: heldTour }, 132);
    expect(moved.phase).toHaveBeenCalledWith('check');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

/** Fake QA, tour and observer jobs; the observer refuses before its baseline, as v0.1.94 and v0.1.95 did. */
function fakeJobs({ build, base, ran, origin, childOutputs }) {
  return (_file, args) => {
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), exitCode: null });
    queueMicrotask(() => {
      if (args.some(arg => arg.endsWith('/mmo-release-observer.mjs'))) {
        const shared = args[args.indexOf('--work-dir') + 1], report = join(shared, 'report.json');
        mkdirSync(shared, { recursive: true });
        writeFileSync(report, JSON.stringify({ status: 'refused', reason: 'client-prepare' }));
        child.stdout.end(`${JSON.stringify({ status: 'refused', reason: 'client-prepare', report })}\n`);
        child.exitCode = 1;
        setTimeout(() => child.emit('close', 1), 10);
        return;
      }
      const qualification = args.includes('--deploy-checks');
      const kind = qualification ? 'candidate' : 'staging';
      const tour = args.some(arg => arg.endsWith('/zone-entry-tour.mjs'));
      const dir = tour
        ? args.find(arg => arg.startsWith('--out=')).slice('--out='.length)
        : args[args.indexOf('--out') + 1];
      childOutputs.push(dir);
      mkdirSync(dir, { recursive: true });
      const proof = tour ? {
        build, engine: 'webkit', profile: 'phone', pass: true, expected: 2,
        arrivals: [
          { from: 'driftwood-isle', to: 'far-reach' },
          { from: 'far-reach', to: 'driftwood-isle' },
        ],
      } : { ...base, build, kind, url: origin, scenarios: ran(QA_LEGS[kind]) };
      writeFileSync(join(dir, tour ? 'zone-entry.json' : 'verdict.json'), JSON.stringify(proof));
      child.stdout.end();
      child.exitCode = 0;
      child.emit('close', 0);
    });
    return child;
  };
}

// v0.1.94: after the lean move the deploy's scratch, observer and QA jobs ran from src/, and its src/tmp/ dirtied the
// release clone mid go-live, so the page upload refused it.
test('the staging deploy runs its jobs and scratch from the repository root, whose tmp/ git ignores', () => {
  expect(existsSync(join(toolsRoot, 'package.json'))).toBe(true);
  expect(existsSync(join(toolsRoot, 'src', 'scripts', 'page-release', 'staging-deploy.mjs'))).toBe(true);
  expect(readFileSync(join(toolsRoot, '.gitignore'), 'utf8')).toMatch(/^\/?tmp\/?$/mu);
});
