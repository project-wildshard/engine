import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { cookHash } from './cookHash.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const LOCK = 'src/cook/game/cook-version.json';
/** The golden cook's inputs, in order (folders under test/fixtures). */
export const GOLDEN_FIXTURES = ['made-up-old', 'made-up-fence'] as const;
const DIGEST = /^[a-f0-9]{64}$/u;
const VERSION = /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/u;

export interface CookVersion {
  readonly cookVersion: string;
  readonly cookHash: string;
  readonly formatVersion: string;
  readonly goldenDigest: string;
  readonly sameOutputFrom?: string;
}

function readVersion(text: string): CookVersion {
  const row = JSON.parse(text) as Partial<CookVersion>;
  if (typeof row.cookVersion !== 'string' || !VERSION.test(row.cookVersion)
    || typeof row.cookHash !== 'string' || !DIGEST.test(row.cookHash)
    || typeof row.goldenDigest !== 'string' || !DIGEST.test(row.goldenDigest)
    || typeof row.formatVersion !== 'string' || row.formatVersion === ''
    || row.sameOutputFrom !== undefined && (!DIGEST.test(row.sameOutputFrom) || row.sameOutputFrom === row.cookHash)) {
    throw new Error('Invalid cook-version.json');
  }
  return { cookVersion: row.cookVersion, cookHash: row.cookHash, formatVersion: row.formatVersion, goldenDigest: row.goldenDigest,
    ...(row.sameOutputFrom === undefined ? {} : {sameOutputFrom: row.sameOutputFrom}) };
}

function newer(version: string, previous: string): boolean {
  const before = previous.split('.');
  const difference = version.split('.').map((value, index) => BigInt(value) - BigInt(before[index] ?? '0')).find(delta => delta !== 0n);
  return difference !== undefined && difference > 0n;
}

/** Validate the record and require a fresh golden cook for every same-output declaration. */
export async function checkCookVersion(current: CookVersion, actual: Readonly<{cookHash: string; formatVersion: string}>,
  previous: CookVersion | undefined, golden: () => Promise<string>): Promise<void> {
  if (current.cookHash !== actual.cookHash || current.formatVersion !== actual.formatVersion) {
    throw new Error('Cook inputs moved. Bump cookVersion or record a same-output declaration.');
  }
  if (previous === undefined) return;
  if (current.cookVersion !== previous.cookVersion) {
    if (!newer(current.cookVersion, previous.cookVersion) || current.sameOutputFrom !== undefined) throw new Error('A cook version bump must increase semver');
    if (current.goldenDigest !== await golden()) throw new Error('Golden cook differs from the recorded digest');
    return;
  }
  if (current.formatVersion !== previous.formatVersion) throw new Error('A shard format change requires a cook version bump');
  if (current.goldenDigest !== previous.goldenDigest) throw new Error('The golden digest can change only with the cook version');
  if (current.cookHash === previous.cookHash) {
    if (current.sameOutputFrom !== previous.sameOutputFrom) throw new Error('A same-output declaration must name a changed cook hash');
    return;
  }
  if (current.sameOutputFrom !== previous.cookHash) throw new Error('A changed cook hash needs a version bump or same-output declaration');
  if (current.goldenDigest !== await golden()) throw new Error('Golden cook differs from the recorded digest. Bump cookVersion.');
}

type CookInputs = Readonly<Pick<CookVersion, 'cookHash' | 'formatVersion'>>;

async function generateCookVersion(version: string, actual: CookInputs, previous: CookVersion | undefined,
  golden: () => Promise<string>): Promise<CookVersion> {
  const goldenDigest = await golden();
  const same = previous?.cookVersion === version;
  const current: CookVersion = {cookVersion: version, ...actual, goldenDigest,
    ...(same ? {sameOutputFrom: previous.cookHash} : {})};
  await checkCookVersion(current, actual, previous, () => Promise.resolve(goldenDigest));
  return current;
}

/** Reapply the author's declaration to the new parent and prove the merged bytes. */
export async function rebasedCookVersion(base: CookVersion, replayed: CookVersion, parent: CookVersion,
  actual: CookInputs, golden: () => Promise<string>): Promise<CookVersion> {
  await checkCookVersion(replayed, replayed, base, () => Promise.resolve(replayed.goldenDigest));
  if (base.cookVersion !== replayed.cookVersion) {
    if (!newer(replayed.cookVersion, parent.cookVersion)) {
      throw new Error(`The replayed cookVersion ${replayed.cookVersion} would reuse an issued version. Choose a bump above ${parent.cookVersion}.`);
    }
    return generateCookVersion(replayed.cookVersion, actual, parent, golden);
  }
  if (actual.cookHash === parent.cookHash && actual.formatVersion === parent.formatVersion) return parent;
  return generateCookVersion(parent.cookVersion, actual, parent, golden);
}

export function recordedCookVersion(root = ROOT): CookVersion {
  return readVersion(readFileSync(join(root, LOCK), 'utf8'));
}

async function goldenCook(): Promise<string> {
  await import(new URL('./bake-loader.mjs', import.meta.url).href);
  const { cookOutputDigest } = await import('../cook/game/cookWorker.ts');
  const { DEFAULT_LIMITS, runJob } = await import('../cook/game/cookRunJob.ts');
  const { folderTarball } = await import('../cook/game/folderTarball.ts');
  const scratch = resolve(process.env['COOK_VERSION_SCRATCH'] ?? join(ROOT, 'tmp/cook-version'));
  mkdirSync(scratch, {recursive: true});
  const work = mkdtempSync(join(scratch, 'golden-'));
  try {
    // made-up-old: an old draft through the migration chain. made-up-fence (SF11): a prepared fence shard with its own sfx
    // set, so a change to what a fence shard's sets carry moves the golden (44ab5ec53 changed it with made-up-old alone unmoved).
    const digests: string[] = [];
    for (const fixture of GOLDEN_FIXTURES) {
      const tar = join(work, `${fixture}.tar`), out = join(work, fixture);
      writeFileSync(tar, folderTarball(join(ROOT, 'test/fixtures', fixture)));
      const result = await runJob({ root: ROOT, execPath: process.execPath, loader: join(ROOT, 'src/scripts/bake-loader.mjs'),
        script: join(ROOT, 'src/scripts/cook-job.mjs'), limits: DEFAULT_LIMITS, wrap: [] }, tar, out, 'cli-fixture');
      if (result.kind !== 'cooked') throw new Error(`Golden cook of ${fixture} ${result.kind}: ${result.reason}`);
      digests.push(cookOutputDigest(out));
    }
    return digests.length === 1 ? digests[0] ?? '' : createHash('sha256').update(digests.join('\n')).digest('hex');
  } finally { rmSync(work, {recursive: true, force: true}); }
}

const git = (args: string[]): string => execFileSync('git', args, {cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});

function fromBase(base: string): CookVersion | undefined {
  const commit = git(['rev-parse', '--verify', '--end-of-options', `${base}^{commit}`]).trim();
  const file = git(['ls-tree', commit, '--', LOCK]);
  return file === '' ? undefined : readVersion(git(['show', `${commit}:${LOCK}`]));
}

function writeVersion(current: CookVersion): void {
  writeFileSync(join(ROOT, LOCK), `${JSON.stringify(current, null, 2)}\n`);
  console.log(`Recorded cook ${current.cookVersion} ${current.cookHash}`);
}

async function main(): Promise<void> {
  const {values} = parseArgs({options: {base: {type: 'string'}, bump: {type: 'string'}, same: {type: 'boolean'}, rebase: {type: 'boolean'}}});
  if (values.bump !== undefined && values.same === true) throw new Error('Choose either --bump VERSION or --same');
  if (values.rebase === true && (values.bump !== undefined || values.same === true || values.base !== undefined)) {
    throw new Error('--rebase reads its version declaration from the conflicted index');
  }
  await import(new URL('./format-hook.mjs', import.meta.url).href);
  const {SHARDFILE_VERSION: formatVersion} = await import('@wildshard/format/version');
  const actual = {cookHash: cookHash(ROOT).cookHash, formatVersion};
  const previous = fromBase(values.base === undefined ? 'HEAD' : /^0+$/u.test(values.base) ? 'HEAD~1' : values.base);
  if (values.rebase === true) {
    if (previous === undefined) throw new Error('Cook rebase requires a cook record on its new parent');
    const base = readVersion(git(['show', `:1:${LOCK}`]));
    const replayed = readVersion(git(['show', `:3:${LOCK}`]));
    writeVersion(await rebasedCookVersion(base, replayed, previous, actual, goldenCook));
    return;
  }
  if (values.bump === undefined && values.same !== true) {
    const current = recordedCookVersion();
    await checkCookVersion(current, actual, previous, goldenCook);
    console.log(`Cook ${current.cookVersion} ${current.cookHash}`);
    return;
  }
  if (values.same === true && previous === undefined) throw new Error('The first cook version needs --bump VERSION');
  const version = values.bump ?? previous?.cookVersion ?? '';
  if (!VERSION.test(version)) throw new Error('cookVersion must be X.Y.Z');
  if (values.bump !== undefined && previous !== undefined && !newer(version, previous.cookVersion)) throw new Error('Choose a higher cook version');
  if (values.same === true && previous?.cookHash === actual.cookHash) throw new Error('The cook hash is unchanged');
  writeVersion(await generateCookVersion(version, actual, previous, goldenCook));
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === import.meta.filename) await main();
