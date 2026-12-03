// @vitest-environment node
// Meta FAST-ENGINE-RELEASE FER2a: v0.1.107's prefill re-cooked all 27 zones (40 minutes) into bytes it already held. Its
// record (e6753673) was declared same output as a75231af, which was never cooked, while b3176a60, the same output two
// declarations back, was. A same-output record now carries from any cook of its cook version once two canary cooks match
// that donor's digests. A made-up job and a folder store only: nothing real is cooked.
// oxlint-disable-next-line import/no-nodejs-modules -- Shardfiles are addressed by their real hash.
import {createHash} from 'node:crypto';
// oxlint-disable-next-line import/no-nodejs-modules -- The test owns a folder store and a scratch folder.
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Fixture paths.
import {tmpdir} from 'node:os';
// oxlint-disable-next-line import/no-nodejs-modules -- Fixture paths.
import {join, resolve} from 'node:path';
import {afterAll, expect, test} from 'vitest';
import {cookOutputDigest, createCookWorker, sameVersionCooks, smallestCanaries} from '../src/cook/game/cookWorker';
import {DEFAULT_LIMITS, runJob, type JobLauncher} from '../src/cook/game/cookRunJob';
import {folderStore} from '../src/cook/game/packStore';
import {readVersionedCook, writeVersionedCook} from '../src/cook/game/publishCooked';

const root = resolve('.'), scratch = mkdtempSync(join(tmpdir(), 'cook-same-version-'));
afterAll(() => { rmSync(scratch, {recursive: true, force: true}); });
const launcher: JobLauncher = {root, execPath: process.execPath, loader: join(root, 'src/scripts/bake-loader.mjs'),
  script: join(root, 'test/fixtures/cook-job-no-map.mjs'), wrap: [], limits: {...DEFAULT_LIMITS, seconds: 60}};
const sha = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');
const [A, B, C] = ['a', 'b', 'c'].map(c => c.repeat(64)) as [string, string, string];
const cookVersion = '1.37.0', validator = 'v1';
// Three live zones; the made-up job's output depends on the slug alone.
const zones = [{slug: 'big-zone', seconds: 900}, {slug: 'small-zone', seconds: 4}, {slug: 'tiny-zone', seconds: 2}].map(zone => {
  const bytes = new TextEncoder().encode(`shardfile ${zone.slug}`);
  return {...zone, bytes, hash: sha(bytes), shardVersion: '0.1.0'};
});

/** What the made-up job writes for a zone, digested as the worker digests a canary. */
async function digestOf(slug: string): Promise<string> {
  const work = mkdtempSync(join(scratch, 'digest-')), tar = join(work, 'input.tar'), out = join(work, 'out');
  writeFileSync(tar, `shardfile ${slug}`);
  const outcome = await runJob(launcher, tar, out, slug);
  if (outcome.kind !== 'cooked') throw new Error(`made-up job ${outcome.kind}`);
  return cookOutputDigest(out);
}

async function storeWith(name: string, donorDigests: (slug: string) => Promise<string>) {
  const at = join(scratch, name), store = folderStore(join(at, 'r2'));
  for (const zone of zones) {
    const ref = {slug: zone.slug, shardVersion: zone.shardVersion, cookVersion, cookHash: A};
    await writeVersionedCook(store, ref, {version: 1, build: 'old-build', ...ref, hash: zone.hash, header: '', manifests: [], keys: [],
      objects: {}, server: {url: '', index: '', wireBytes: 0, files: 0}, proof: 'unmeasured', check: {pass: true}, seconds: zone.seconds,
      verdict: {revision: validator}, outputDigest: await donorDigests(zone.slug)} as unknown as Parameters<typeof writeVersionedCook>[2]);
  }
  const lines: string[] = [], alarms: string[] = [];
  const worker = createCookWorker({build: 'new-build', store, launcher, validator, log: line => { lines.push(line); }, alarm: line => { alarms.push(line); },
    serverPacks: join(at, 'server'), scratch: join(at, 'work'),
    source: {heads: () => Promise.resolve(zones.map(({slug, hash, shardVersion}, row) => ({slug, hash, shardVersion, revision: row + 1}))),
      download: hash => Promise.resolve(zones.find(zone => zone.hash === hash)?.bytes ?? new Uint8Array())},
    versioned: {store, cookVersion, cookHash: C, sameOutputFrom: B}});
  return {store, worker, lines, alarms};
}

test('a record declared same as an uncooked hash carries every zone from another cook of its version', {timeout: 60_000}, async () => {
  const {store, worker, lines} = await storeWith('carry', digestOf);
  mkdirSync(join(scratch, 'carry', 'work'), {recursive: true});
  expect(await sameVersionCooks(store, {slug: 'big-zone', shardVersion: '0.1.0', cookVersion, cookHash: C})).toEqual([A]);
  const rows = await worker.recook(['live']);
  expect(rows.map(row => [row.slug, row.state, row.detail])).toEqual(zones.map(zone => [zone.slug, 'present', `carried from ${A.slice(0, 12)}`]));
  // The two canaries are the two smallest zones by the donor's seconds, cooked once for every zone it carries.
  expect(lines.filter(line => line.startsWith('cook hash reuse matched'))).toEqual(['cook hash reuse matched: tiny-zone, small-zone']);
  for (const zone of zones) {
    const carried = await readVersionedCook(store, {slug: zone.slug, shardVersion: zone.shardVersion, cookVersion, cookHash: C}, zone.hash);
    expect(carried).toMatchObject({cookHash: C, carried: 'old-build', seconds: zone.seconds});
  }
});

// v0.1.119 held at production go-live: the box's canary disagreed with a donor the MacBook cooked, and the thrown proof failed
// the two production heads only the box carries, on every retry. A refused carry alarms with both digests; each head cooks fresh.
test('a canary whose bytes differ from the donor refuses the carry, alarms and cooks each head fresh', {timeout: 60_000}, async () => {
  const {store, worker, lines, alarms} = await storeWith('differs', async slug => slug === 'small-zone' ? 'd'.repeat(64) : digestOf(slug));
  const rows = await worker.recook(['live']);
  for (const row of rows) expect(row.detail ?? '').not.toMatch(/^carried|Cook output changed/u);
  // The made-up job draws no map, so a fresh cook is refused at publish: proof the head went past the carry to its own cook.
  expect(rows.map(row => [row.slug, row.detail])).toEqual(zones.map(zone => [zone.slug, 'The cook drew no map (J450): its index would list no cooked-map-v1']));
  expect(alarms).toHaveLength(1);
  expect(alarms[0]).toMatch(new RegExp(`^ALARM cook hash reuse refused from ${A.slice(0, 12)}: Cook output changed for small-zone \\(d{12} held, [a-f0-9]{12} cooked here\\)`, 'u'));
  expect(lines).toContain(alarms[0]);
  expect(await readVersionedCook(store, {slug: 'tiny-zone', shardVersion: '0.1.0', cookVersion, cookHash: C}, zones[2]?.hash ?? '')).toBeUndefined();
});

test('the canaries are the two smallest by the donor\'s seconds, and other cook versions are not donors', async () => {
  const rows = [{slug: 'a', index: {seconds: 30}}, {slug: 'b', index: {seconds: 3}}, {slug: 'c', index: {seconds: 7}}];
  expect(smallestCanaries(rows).map(row => row.slug)).toEqual(['b', 'c']);
  const store = {list: (prefix: string) => Promise.resolve([
    {key: `${prefix}${A}/index.json`, bytes: 1, modified: 1}, {key: `${prefix}${B}/index.json`, bytes: 1, modified: 5},
    {key: `${prefix}${C}/index.json`, bytes: 1, modified: 9}, {key: `${prefix}${B}/other.json`, bytes: 1, modified: 9}])};
  const ref = {slug: 'zone', shardVersion: '0.1.0', cookVersion, cookHash: C};
  expect(await sameVersionCooks(store, ref)).toEqual([B, A]);
  const asked: string[] = [];
  await sameVersionCooks({list: prefix => { asked.push(prefix); return Promise.resolve([]); }}, ref);
  expect(asked).toEqual([`shards/zone/0.1.0/cooks/${cookVersion}/`]);
});
