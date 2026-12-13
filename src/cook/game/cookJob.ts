/** C4 (J28): the part of a cook that touches untrusted bytes. It runs in a child process of its own under time, memory,
 * file and network limits (`cookWorker.ts`), so a hostile shardfile can kill this process and nothing else. Everything
 * here is built-in code reading data; the only foreign code is a shard's wasm, under the sim's fuel limit.
 *
 * Gates, in order: `api-server` already refused what it could (F3 (a)); the cap of D31; the format's migration chain and
 * product validator again, because this host trusts no other host; the simulation proof (F3 (b)); then the cook. A shard with built-in
 * runtime bindings can't be proved without its native recipes, so its proof says `unmeasured` and never invents one. */
// oxlint-disable-next-line import/no-nodejs-modules -- The cook is a Node process (J28).
import {createHash} from 'node:crypto';
// oxlint-disable-next-line import/no-nodejs-modules -- The cook is a Node process (J28).
import {mkdirSync, writeFileSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- The cook is a Node process (J28).
import {dirname, join} from 'node:path';
import {prepareAssetDecoders} from '@wildshard/format/shardfileAssets';
import {validateShardfileFolder, type ValidatedShardfile} from '@wildshard/format/shardfileValidation';
import type {Shardfile} from '@wildshard/format/shardSchema';
import type {ShardfileCheckReport, ShardfileEntryProof} from '@wildshard/engine/game/shardfile/checkReport';
import {migrateShardfile, validateMigrated} from '@wildshard/format/migrate';
import {chainIdOf, FORMAT_MIGRATIONS, type FormatMigration} from '@wildshard/format/formatMigrations';
import {readTar, writeTar} from '@wildshard/format/tar';
import {COOK_DATA_PATH} from '@wildshard/format/cookData';
// D31 (J137), EG-8: the largest shardfile, stored or decoded; shard-format owns it so the API and the cook share it.
import {MAX_SHARDFILE_BYTES} from '@wildshard/format/uploadCaps';
import {cookShard, openShardfile, serverRows, type CookReport, type CookShardPhase, type OpenShardfile, type WireBytes} from './shardCook';
import type {PartEncoder} from './spawnParts';
import type {CookSidecar} from './cookSidecar';
import {classifyCookObjects, type CookObjectProvenance} from './cookObjectProvenance';
import {COPY_CAP_BYTES, IDENTITY, provenanceOf, provenanceRefusal, type ChainedCopy, type CookProvenance, type ExpectedCopy} from './cookProvenance';

/** COOK-READS-MIGRATED CM1: the API's stored copy that this cook can't take (its validator refuses it, or its bytes aren't the
 *  record's). Not a refusal of the shard: the worker cooks the raw upload instead, as before the switch. */
export class CopyRefusedError extends Error {
  override readonly name = 'CopyRefusedError';
}

/** A shardfile the cook refuses for what it is. A retry can't change it, unlike a killed child or a lost network. */
export class ShardfileRefusedError extends Error {
  override readonly name = 'ShardfileRefusedError';
  readonly report: ShardfileCheckReport | undefined;
  constructor(message: string, options?: ErrorOptions & {readonly report?: ShardfileCheckReport}) {
    super(message, options); this.report = options?.report;
  }
}

export type SimulationProof = ShardfileEntryProof;
type CookJobPhase = 'validation' | 'proof' | 'server-files' | CookShardPhase;

export interface CookJobPorts {
  /** Host-owned notice identity; reject a valid product for another shard before its simulation/cook. */
  readonly expectedSlug?: string;
  readonly shardVersion?: string;
  readonly versionedOutput?: boolean;
  /** SP19: mandatory full check, composed by the host above this layer. */
  readonly check: (shard: Shardfile, assets: ReadonlyMap<string, Uint8Array>, sections: ReadonlyMap<string, unknown>) => Promise<ShardfileCheckReport>;
  readonly wireBytes: WireBytes;
  readonly now: () => number;
  readonly maxBytes?: number;
  readonly encoder?: PartEncoder;
  readonly warn?: (line: string) => void;
  readonly onPhase?: (phase: CookJobPhase, elapsedMs: number) => void;
  /** The renderer fingerprint the worker cooks for (J262); this process's own when unset. */
  readonly renderer?: string;
  /** FE9a: the API's chain and digest for the copy it serves; a different digest under the same chain refuses by slug. */
  readonly expected?: ExpectedCopy;
  /** SP1b4: a cook preparation sidecar on this renderer, taken when the author's preparation is stale. */
  readonly sidecar?: CookSidecar;
  /** FE9d: the chain's steps; the format's registry when unset (a test runs a seeded step through the cook's own admission). */
  readonly migrations?: readonly FormatMigration[];
  /** FORMAT-PRUNE FP27c: the catalogue's armed word for this shard (the cook feed's `armed`), passed to validation. */
  readonly armed?: boolean;
  /** CM1: the bytes are the API's stored copy of this raw upload (`expected.digest`), cooked with no chain run. */
  readonly copyOf?: string;
  /** CM2: the API's copy cap (`COPY_CAP_BYTES` when unset); a test sets a small one. */
  readonly copyCapBytes?: number;
}
export interface ServerPackReport {readonly files: number; readonly bytes: number}
export interface CookJobReport {
  readonly slug: string;
  readonly hash: string;
  readonly proof: SimulationProof | 'unmeasured';
  readonly check: ShardfileCheckReport;
  readonly cook: CookReport;
  readonly header: string;
  readonly server: ServerPackReport;
  readonly seconds: number;
  /** FE9a: the original's format, the chain and the copy's digest; absent when the chain can't read the original. */
  readonly provenance?: CookProvenance;
  /** SA48: what a page's admission row needs of these bytes, from the receipt the validator just held (`cookReceipt`). */
  readonly receipt?: CookReceipt;
  readonly objects?: CookObjectProvenance;
  readonly rawShardVersion?: string;
}
/** SHARD-AUTHORING SA48: the facts a bake's `folderVerdict` stamps on a page, read here from a product the format's validator has
 *  just admitted, so a page whose build never saw the shard can admit it from the cook's index. The worker stamps its validator
 *  revision beside them (`CookIndex.verdict`), and a page believes them only under its own. */
export interface CookReceipt {readonly sourceHash: string; readonly indexHash: string; readonly residentBytes: number; readonly postCost: unknown; readonly worst?: unknown}

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
// SHARD-COMPAT CP10 (J486): a pinned or stored shard file was judged at its upload; memory policy only reports here.
// Spread, so a format before CP10 (which has no `judged` port) still types.
const STORED = {judged: 'stored'} as const;
/** The validation ports a cook admits with: a stored file (CP10), under the catalogue's armed word when the feed gave one (FP27c). */
export const admission = (armed?: boolean): {readonly hash: typeof sha256; readonly judged: 'stored'; readonly armed?: boolean} =>
  ({hash: sha256, ...STORED, ...(armed === undefined ? {} : {armed})});

/** What the cook admits: the validated product, the bytes it cooks, the chain steps that made them, and the chain's one run. */
interface Admitted {readonly product: ValidatedShardfile; readonly cooked: Uint8Array; readonly applied: readonly string[]; readonly receipt?: CookReceipt; readonly chain: () => ChainRun}

/** COOK-READS-MIGRATED CM6: the format's chain on one original, or why it can't read it. A refused raw cooks its copy and every
 *  cook records its provenance from this one run; before CM6 a refused raw ran the whole chain twice. */
interface ChainRun {readonly copy?: ChainedCopy & {readonly files: ReadonlyMap<string, Uint8Array>; readonly preparation: string}; readonly error?: unknown}
const once = <T>(make: () => T): (() => T) => { let held: {readonly value: T} | undefined; return () => (held ??= {value: make()}).value; };
function chainRun(files: ReadonlyMap<string, Uint8Array>, migrations?: readonly FormatMigration[]): () => ChainRun {
  return once(() => {
    try {
      const chained = migrateShardfile(files, {hash: sha256, ...(migrations === undefined ? {} : {migrations})});
      return {copy: {...chained, tar: once(() => writeTar(chained.files))}};
    } catch (error) { return {error}; }
  });
}

const folderOf = (files: ReadonlyMap<string, Uint8Array>): Parameters<typeof validateShardfileFolder>[0] => ({
  read: (path, maximum) => { const bytes = files.get(path); if (bytes === undefined || bytes.length > maximum) throw new Error(`No ${path} within ${maximum} bytes`); return bytes; },
  paths: () => files.keys(),
});

/** CP1: the chain's copy of an original this validator refuses, validated as the API validates a migrated copy. The chain
 *  drops the author's receipt (the header moves), so the original's own receipt, when it holds for the original, is the copy's:
 *  CM5's rule that a raw whose chain made the copy keeps its verdict. HA29: a 0.101 original naming an encounter `respawn`
 *  is refused as it is at format 0.113 and cooks only as its copy; without this its index had no verdict and v0.1.146's
 *  prefill held on proof-stranger r3. */
function chainedCopy(chain: () => ChainRun, refusal: unknown, original: ReadonlyMap<string, Uint8Array>, armed?: boolean): Admitted {
  const {copy: chained, error} = chain();
  if (chained === undefined) throw error;
  if (chained.applied.length === 0) throw refusal;
  const preparation = chained.preparation === 'author' ? {preparation: 'author' as const} : {};
  const product = validateMigrated(chained.files, {...admission(armed), ...preparation});
  const receipt = cookReceipt(chained.files) ?? cookReceipt(original);
  return {product, cooked: chained.tar(), applied: chained.applied, chain, ...(receipt === undefined ? {} : {receipt})};
}

/**
 * SHARD-COMPAT CP1 (J486): a stored shard that can migrate keeps working without a re-upload. An original this validator
 * refuses goes through the format's migration chain, as the API's migrated copies do, and the cook cooks that copy, built in
 * memory; the original's bytes are never changed or written (one zone r5 2afc6270, live on production: its `compendiums`
 * predate `journal-glyph-images`, and v0.1.65/.66 refused it). An original that validates cooks as it is, as before, so no
 * working head pays for a copy. A refusal the chain can't repair is the original's refusal.
 */
function admit(tarball: Uint8Array, cap: number, migrations?: readonly FormatMigration[], armed?: boolean): Admitted {
  if (tarball.length > cap) throw new ShardfileRefusedError(`Shardfile is ${tarball.length} bytes, past the ${cap} cap`);
  try {
    const files = readTar(tarball), chain = chainRun(files, migrations);
    let product: ValidatedShardfile;
    try {
      product = validateShardfileFolder(folderOf(files), admission(armed));
    } catch (refusal) { return chainedCopy(chain, refusal, files, armed); }
    const receipt = cookReceipt(files);
    return {product, cooked: tarball, applied: [], chain, ...(receipt === undefined ? {} : {receipt})};
  } catch (error) { throw new ShardfileRefusedError(error instanceof Error ? error.message : 'Shardfile refused', {cause: error}); }
}
/** CM1: the API's stored copy, validated as the API validated it (`validateMigrated`), its chain never run here. A copy this
 *  validator refuses, or bytes that aren't the record's, are the worker's to replace with the raw upload. */
function admitCopy(tarball: Uint8Array, cap: number, record: ExpectedCopy, armed?: boolean): Admitted {
  if (tarball.length > cap) throw new ShardfileRefusedError(`Shardfile is ${tarball.length} bytes, past the ${cap} cap`);
  if (sha256(tarball) !== record.digest) throw new CopyRefusedError(`The copy's bytes are not ${record.digest.slice(0, 12)}`);
  try {
    const files = readTar(tarball), product = validateMigrated(files, admission(armed)), receipt = cookReceipt(files);
    return {product, cooked: tarball, applied: [], chain: () => ({error: new Error('A copy cook runs no chain')}), ...(receipt === undefined ? {} : {receipt})};
  } catch (error) { throw new CopyRefusedError(`The copy is refused: ${error instanceof Error ? error.message : String(error)}`, {cause: error}); }
}

const object = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null && !Array.isArray(value);
/** The receipt's facts, held as `buildValidationReceipts` holds a build's own: its index hash is this header's, its source hash the
 *  header's, its residency and post cost present. Anything else is no receipt: the cook still runs, and a page leaves the shard out. */
export function cookReceipt(files: ReadonlyMap<string, Uint8Array>): CookReceipt | undefined {
  const receipt = files.get('validation.json'), header = files.get('shard.json');
  if (receipt === undefined || header === undefined) return undefined;
  try {
    const row: unknown = JSON.parse(new TextDecoder().decode(receipt)), index: unknown = JSON.parse(new TextDecoder().decode(header));
    const indexHash = sha256(header), build = object(index) ? index['build'] : undefined, sourceHash = object(build) ? build['sourceHash'] : undefined;
    if (!object(row) || typeof sourceHash !== 'string' || row['sourceHash'] !== sourceHash || row['indexHash'] !== indexHash) return undefined;
    const {residentBytes, postCost, worst} = row;
    if (typeof residentBytes !== 'number' || !Number.isSafeInteger(residentBytes) || residentBytes <= 0 || !object(postCost)) return undefined;
    return {sourceHash, indexHash, residentBytes, postCost, ...(worst === undefined ? {} : {worst})};
  } catch { return undefined; }
}

/** The provenance of the admission's own chain run; undefined when the chain can't read the original, as `cookProvenance`. */
function chainedProvenance(run: ChainRun, tarball: Uint8Array): CookProvenance | undefined {
  try { return run.copy === undefined ? undefined : provenanceOf(run.copy, tarball, sha256); } catch { return undefined; }
}

/** CM1: raw bytes the validator admitted and the API's record vouches for (its identity row, or a copy whose bytes are these). */
const vouched = (record: ExpectedCopy | undefined, tarball: Uint8Array, applied: readonly string[]): boolean =>
  record !== undefined && applied.length === 0 && (record.chainId === IDENTITY || record.digest === sha256(tarball));
/** CM1: the provenance of a cook that ran no chain: the cook's own chain id, so `provenanceRefusal` still refuses a chain the API
 *  ran that this engine doesn't (CM3), and the digest of the bytes it cooked, which the record names. */
function recordProvenance(migrations: readonly FormatMigration[] | undefined, tarball: Uint8Array, copy: boolean): CookProvenance {
  const chainId = chainIdOf(migrations ?? FORMAT_MIGRATIONS, sha256), digest = sha256(tarball);
  return copy ? {chainId, digest, source: 'copy'} : {chainId, digest, applied: []};
}

/** Only a complete shared check can admit new bytes. Infrastructure errors remain retryable. */
async function checked(product: ValidatedShardfile, ports: CookJobPorts): Promise<ShardfileCheckReport> {
  const report = await ports.check(product.shard, product.assets, product.sections);
  if (!new Set([product.index.identity.slug]).has(report.slug)) throw new Error('The check reported another shard');
  if (report.failures.some(row => row.code === 'check-infrastructure')) throw new Error(report.failures.map(row => row.message).join('\n'));
  if (!report.pass || report.proof === 'refused') {
    throw new ShardfileRefusedError(report.failures.map(row => row.message).join('\n') || 'Full shardfile check refused', {report});
  }
  return report;
}

function writeServerPack(shard: OpenShardfile, out: string): ServerPackReport {
  let bytes = 0;
  const paths = serverRows(shard).map(row => row.path);
  for (const path of paths) {
    const body = shard.read(path), file = join(out, path);
    mkdirSync(dirname(file), {recursive: true}); writeFileSync(file, body); bytes += body.length;
  }
  return {files: paths.length, bytes};
}

/** The whole job: `out/client` for the store, `out/server` for the room, and the header a client reads first. */
export async function runCookJob(tarball: Uint8Array, out: string, ports: CookJobPorts): Promise<CookJobReport> {
  const started = ports.now();
  const phase = (stage: CookJobPhase): void => { ports.onPhase?.(stage, Math.round(ports.now() - started)); };
  phase('validation');
  await prepareAssetDecoders();
  // COOK-READS-MIGRATED CM1, D9: the API's record stands in for the chain wherever it vouches for the bytes this job was handed.
  const record = ports.expected, cap = ports.maxBytes ?? MAX_SHARDFILE_BYTES;
  if (ports.copyOf !== undefined && record === undefined) throw new Error('A cook from a copy needs the API record of it');
  const {product, receipt, cooked, applied, chain} = ports.copyOf === undefined || record === undefined
    ? admit(tarball, cap, ports.migrations, ports.armed) : admitCopy(tarball, cap, record, ports.armed);
  if (applied.length > 0) ports.warn?.(`cooking the migrated copy (${applied.join(', ')}); the original is unchanged`);
  // Match the transport's generic identity allowlist, without shard behavior branches.
  if (ports.expectedSlug !== undefined && !new Set([ports.expectedSlug]).has(product.index.identity.slug)) {
    throw new ShardfileRefusedError(`A shardfile for ${product.index.identity.slug} under ${ports.expectedSlug}`);
  }
  const rawShardVersion = product.index.shardVersion, shardVersion = rawShardVersion ?? ports.shardVersion;
  // CM2 (D5): an original over the API's copy cap has an identity record and no copy; when today's validator refuses it, the cook
  // runs the chain itself, as before the switch, and records that no API digest stands for it.
  const uncopied = record?.chainId === IDENTITY && applied.length > 0 && tarball.length > (ports.copyCapBytes ?? COPY_CAP_BYTES);
  if (uncopied) ports.warn?.(`from raw: over the copy cap; the API keeps no copy, so the cook ran the chain`);
  const chained = ports.copyOf !== undefined || vouched(record, tarball, applied) ? undefined : chainedProvenance(chain(), tarball);
  const provenance = chained === undefined ? recordProvenance(ports.migrations, tarball, ports.copyOf !== undefined)
    : uncopied ? {...chained, overCopyCap: true as const} : chained;
  const refused = provenanceRefusal(product.index.identity.slug, provenance, ports.expected, shardVersion);
  if (refused !== undefined) throw new ShardfileRefusedError(refused);
  phase('proof');
  const check = await checked(product, ports);
  const proof = check.proof === 'refused' ? 'unmeasured' : check.proof;
  const client = join(out, 'client');
  const renderer = ports.renderer === undefined ? {} : {renderer: ports.renderer};
  const opening = {...renderer, ...(shardVersion === undefined ? {} : {shardVersion})};
  const cook = await cookShard(cooked, client, {wireBytes: ports.wireBytes, now: ports.now, onPhase: phase, ...opening, ...(ports.versionedOutput === true ? {versionedOutput: true} : {}), ...(ports.encoder === undefined ? {} : {encoder: ports.encoder}), ...(ports.warn === undefined ? {} : {warn: ports.warn}), ...(ports.sidecar === undefined ? {} : {sidecar: ports.sidecar})});
  phase('server-files');
  const shard = openShardfile(cooked, opening), header = `shardfiles/${shard.slug}/shard.json`, file = join(client, header);
  mkdirSync(dirname(file), {recursive: true});
  writeFileSync(file, shard.header);
  if (shardVersion !== undefined) writeFileSync(join(dirname(file), COOK_DATA_PATH), shard.read(COOK_DATA_PATH));
  const raw = ports.versionedOutput === true ? readTar(tarball) : undefined;
  const objects = raw === undefined ? undefined
    : classifyCookObjects(raw, out, shard.slug, cook.manifests.map(row => row.url), cook.server.index, shard.cook?.mounts ?? [], shard.read);
  return {slug: product.index.identity.slug, hash: ports.copyOf ?? sha256(tarball), proof, check, cook, header, server: writeServerPack(shard, join(out, 'server')), seconds: (ports.now() - started) / 1000,
    ...(receipt === undefined ? {} : {receipt: {...receipt, indexHash: sha256(shard.header)}}), ...(provenance === undefined ? {} : {provenance}),
    ...(objects === undefined ? {} : {objects}), ...(rawShardVersion === undefined ? {} : {rawShardVersion})};
}
