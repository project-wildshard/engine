// J171, Q41: what a channel serves, as promotion wrote it to R2. The game server reads this and cooked packs and nothing else, so it boots
// with `api-server` down and no bad catalogue row reaches a player until something signs it.
// oxlint-disable-next-line import/no-nodejs-modules -- The next build's own bundle reads its packs in a child process (F15).
import { spawn } from 'node:child_process';
// oxlint-disable-next-line import/no-nodejs-modules -- Ed25519, with a key only the promoter holds.
import { createPublicKey, verify } from 'node:crypto';
// oxlint-disable-next-line import/no-nodejs-modules -- The child's exit.
import { once } from 'node:events';
// oxlint-disable-next-line import/no-nodejs-modules -- A `file:` release is a local run's.
import { readFile } from 'node:fs/promises';
// oxlint-disable-next-line import/no-nodejs-modules -- The pull leaves the verified bundle in a local folder.
import { join } from 'node:path';
import * as v from 'valibot';
import { Scope } from '@wildshard/engine/app/scope';
import { ReleaseSchema, SignedSchema, type ReleaseFile } from '../../../shared/host/releaseRows';

/** How often the server looks, in ms: as the cook worker does, outbound, so the VPS opens no port (J175, Q91). */
const POLL_MS = 60_000;
/** A look that hangs would stop every later look: one minute's poll is the most it may take. */
const FETCH_MS = 30_000;
interface BundleCell { readonly instance: string; readonly slug: string }
const BundleCells: v.GenericSchema<readonly BundleCell[]> = v.array(v.object({ instance: v.string(), slug: v.string() }));
/** A signed file's text as what it says. It throws on a bad signature, before a byte of the body is believed. `publicKey` is SPKI DER in hex, and the signature is hex.
 *  The release file and SA33's placement file share it, each under its own key. */
export function readSigned<T>(text: string, publicKey: string, schema: v.GenericSchema<T>, what: string): T {
  const signed = v.parse(SignedSchema, JSON.parse(text)), key = createPublicKey({ key: Buffer.from(publicKey, 'hex'), format: 'der', type: 'spki' });
  if (!verify(null, Buffer.from(signed.body), key, Buffer.from(signed.signature, 'hex'))) throw new Error(`A ${what} has a bad signature`);
  return v.parse(schema, JSON.parse(signed.body));
}
/** A signed file's text at `url`, an `https:` bucket or a `file:` path. */
export async function fetchSignedText(url: string, what: string): Promise<string> {
  if (url.startsWith('file:')) return readFile(new URL(url), 'utf8');
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(FETCH_MS) });
  if (!response.ok) throw new Error(`No ${what} at ${url}: ${String(response.status)}`);
  return response.text();
}
/** The release file's text as what it says. */
export function readReleaseFile(text: string, publicKey: string): ReleaseFile { return readSigned(text, publicKey, ReleaseSchema, 'release file'); }
/** The release file at `url`, an `https:` bucket or a `file:` path. */
export async function fetchReleaseFile(url: string, publicKey: string): Promise<ReleaseFile> { return readReleaseFile(await fetchSignedText(url, 'release file'), publicKey); }

/** Read the grid checked by the pull. The alias may have advanced since the watch read it. */
export async function readPulledReleaseCells(home: string, next: ReleaseFile, key: string): Promise<readonly BundleCell[]> {
  if (!/^\w[\w.+-]*$/u.test(next.engineBuild)) throw new Error('Invalid pulled release build');
  const folder = join(home, 'bundles', next.engineBuild);
  const kept = readReleaseFile(await readFile(join(folder, 'release.json'), 'utf8'), key);
  if (JSON.stringify(kept) !== JSON.stringify(next)) throw new Error('The pulled release differs from the watched release');
  const cells = await readFile(join(folder, 'cells.json'), 'utf8').catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return '[]';
    throw error;
  });
  return v.parse(BundleCells, JSON.parse(cells));
}

/** Meta odd-jobs 2026-11-30 row 8 (F15): `bundle.json`'s `preload` mark. A bundle with it has a `main.mjs` that answers
 *  `--preload <slug,...>`: it reads the named shards' packs for its own kept release into the pack cache, then exits, before it
 *  opens a save, a port or a worker. */
export const BUNDLE_PRELOAD = 1;
export const PRELOAD_FLAG = '--preload';
const PRELOAD_SLUG = /^_?[a-z0-9][a-z0-9-]*$/u;

/** What `preloadNextBuild` needs from its process. */
export interface NextBuildPreload {
  /** The build this process serves. */
  readonly build: string;
  /** WILDSHARD_HOME: the pull unpacks each bundle in `bundles/<engineBuild>/`. */
  readonly home: string;
  readonly next: ReleaseFile;
  readonly shards: readonly string[];
  /** A bundle folder's `bundle.json`, parsed; a throw reads as no mark. */
  readonly identity: (folder: string) => Promise<unknown>;
  /** `node <main> --preload <slugs>` with WILDSHARD_BUILD set to the bundle's build; its exit code. */
  readonly run: (main: string, args: readonly string[], build: string) => Promise<number | null>;
  /** This process's own pack reader: for its own build, and for a bundle older than the mark. */
  readonly inProcess: () => Promise<void>;
  readonly log: (line: Record<string, unknown>) => void;
}

const field = (value: unknown, name: string): unknown => typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[name] : undefined;

/** F15: a new build's packs are read by that build's own code. The running server's reader is one release older, so a cook format the
 *  new build reads and it does not (cook 1.33.0's zone store, J545, against v0.1.104's version-prefixed keys) refused every look and
 *  the server never counted down. A bundle without the mark (older than this) keeps the in-process read. A refusal throws, so the
 *  watch logs it, everyone plays on, and the next look tries again. */
export async function preloadNextBuild(options: NextBuildPreload): Promise<'own' | 'bundle'> {
  const { next } = options;
  // QA 11-30 row 4: every path that read the packs says so, so the standing check ("Production moved with no restart") reads
  // one `release.preloaded` line for each move, a flip onto this same build included
  const own = async (): Promise<'own'> => {
    await options.inProcess();
    options.log({ at: 'release.preloaded', build: next.engineBuild, serial: next.serial, shards: options.shards.length, via: 'own' });
    return 'own';
  };
  if (next.engineBuild === options.build) return own();
  if (!/^\w[\w.+-]*$/u.test(next.engineBuild)) throw new Error('Invalid next release build');
  const folder = join(options.home, 'bundles', next.engineBuild);
  const identity = await options.identity(folder).catch(() => null);
  if (field(identity, 'engineBuild') !== next.engineBuild || field(identity, 'preload') !== BUNDLE_PRELOAD) {
    options.log({ at: 'release.preload-own', build: next.engineBuild, why: 'the next bundle has no preload mark' });
    return own();
  }
  const refused = options.shards.find(slug => !PRELOAD_SLUG.test(slug));
  if (refused !== undefined) throw new Error(`Invalid shard slug to preload: ${refused}`);
  const code = await options.run(join(folder, 'main.mjs'), [PRELOAD_FLAG, options.shards.join(',')], next.engineBuild);
  if (code !== 0) throw new Error(`Build ${next.engineBuild} refused its own packs (exit ${String(code)})`);
  options.log({ at: 'release.preloaded', build: next.engineBuild, serial: next.serial, shards: options.shards.length, via: 'bundle' });
  return 'bundle';
}

/** What the running server's move needs: `preloadNextBuild`'s own ports, less the bundle reads this wires itself. */
export interface ReleaseMoveOptions extends Pick<NextBuildPreload, 'build' | 'home' | 'inProcess' | 'log'> {
  /** The countdown: the world's grace, which restarts the server onto the pulled bundle. */
  readonly beginGrace: (build: string) => void;
}
/** QA 11-30 row 4: the running server's `ReleaseWatch` `changed`, as `main.ts` wires it. The next build reads its own packs
 *  (`node bundles/<build>/main.mjs --preload`, F15) and only then the countdown starts; a refusal throws before it, so the
 *  watch logs `release.failed`, everyone plays on, and the next look tries again. Production's move to v0.1.107 logged no
 *  preload because the server that ran the watch was v0.1.105, cut before F15 (56287c113): the old build's watch does the move. */
export function releaseMove(options: ReleaseMoveOptions): ReleaseWatchOptions['changed'] {
  return async (next, shards) => {
    await preloadNextBuild({ build: options.build, home: options.home, next, shards, log: options.log, inProcess: options.inProcess,
      identity: async folder => JSON.parse(await readFile(join(folder, 'bundle.json'), 'utf8')) as unknown,
      run: async (main, args, nextBuild) => {
        const child = spawn(process.execPath, [main, ...args], { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, WILDSHARD_BUILD: nextBuild } });
        const [code] = await once(child, 'exit') as [number | null];
        return code;
      } });
    options.beginGrace(next.engineBuild);
  };
}

/** The `--preload` run's shards, or undefined when this run is no preload. */
export function preloadShards(argv: readonly string[]): readonly string[] | undefined {
  const at = argv.indexOf(PRELOAD_FLAG);
  if (at === -1) return undefined;
  const shards = (argv[at + 1] ?? '').split(',').filter(name => name.length > 0);
  const refused = shards.find(slug => !PRELOAD_SLUG.test(slug));
  if (refused !== undefined) throw new Error(`Invalid shard slug to preload: ${refused}`);
  return shards;
}

/** Boot from the release whose bundle passed the pull. Remote metadata alone cannot change its epoch.
 * A direct local boot without a kept file may use the signed file for its build and configured channel. */
export function servingRelease(build: string, channel: string, newest: ReleaseFile | null, kept: ReleaseFile | null, installed = false): ReleaseFile {
  if (kept?.engineBuild === build && kept.channel === channel) return kept;
  if (newest?.engineBuild === build && newest.channel === channel && kept === null && !installed) return newest;
  throw new Error(`No installed release for ${build} on ${channel}`);
}

/** How a watch is built. */
export interface ReleaseWatchOptions {
  readonly read: () => Promise<ReleaseFile>;
  /** What this process is serving. */
  readonly serving: ReleaseFile;
  /** A newer release, once. Packs reach disk here, then the grace starts. A throw is told to `failed`, and the next look tries again. */
  readonly changed: (next: ReleaseFile, shards: readonly string[]) => Promise<void>;
  /** A look that failed. The server plays on with what it has. */
  readonly failed: (error: unknown) => void;
  readonly everyMs?: number;
  /** The shards the next release must preload, after its bundle is ready. */
  readonly requiredShards?: (next: ReleaseFile) => readonly string[] | Promise<readonly string[]>;
}
/** J174's one trigger, for a build or a flip: a release newer than the one served. */
export class ReleaseWatch {
  private readonly options: ReleaseWatchOptions;
  private readonly scope = new Scope('dedicated.release');
  private looking = false;
  private done = false;
  constructor(options: ReleaseWatchOptions) {
    this.options = options;
    this.scope.interval(options.everyMs ?? POLL_MS, () => { void this.look(); });
  }
  /** One look. An older or equal file changes nothing. */
  async look(): Promise<void> {
    if (this.looking || this.done) return;
    this.looking = true;
    try {
      const next = await this.options.read();
      if (next.channel !== this.options.serving.channel) throw new Error(`A ${next.channel} release on a ${this.options.serving.channel} server`);
      if (next.serial <= this.options.serving.serial) return;
      const shards = await this.options.requiredShards?.(next) ?? [];
      await this.options.changed(next, shards);
      this.done = true;
      this.scope.dispose();
    } catch (error) { this.options.failed(error); } finally { this.looking = false; }
  }
  dispose(): void { this.scope.dispose(); }
}
