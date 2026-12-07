/** Meta WASM-HOST H19 (v0.1.127's prefill, 12-07): a re-cook of a held index keeps that index's spawn part encodings.
 *  A part is named by its decoded body, but its q11 Brotli bytes depend on the Brotli that Node bundles: the box cooked
 *  driftwood-isle on Node 24 (Brotli 1.1.0), the MacBook re-judged it on Node 26 (Brotli 1.2.1), one part's encoding came
 *  out 36 bytes longer, the whole manifests' wireBytes moved with it, and the key refused the re-judge with "Cook output
 *  differs". The part encoder reads a kept encoding before it encodes (`createPartEncoder`), so the cook puts the held
 *  index's own encodings there first, and any host's re-cook of the same bodies writes the bytes the key already holds. */
// oxlint-disable-next-line import/no-nodejs-modules -- The cook names kept encodings by their body's sha256.
import {createHash, randomBytes} from 'node:crypto';
// oxlint-disable-next-line import/no-nodejs-modules -- Kept encodings live in the cook's part folder.
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Kept encodings live in the cook's part folder.
import {join} from 'node:path';
// oxlint-disable-next-line import/no-nodejs-modules -- A held encoding is kept only once it decodes to its body.
import {brotliDecompressSync} from 'node:zlib';
import type {PackStore} from './packStore';

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
/** Past any part (spawn parts are at most 12 MB raw), so a stored object that inflates further is refused. */
const MAX_BODY = 64 * 1024 * 1024;
const STORED = /([a-f0-9]{64})\.pack\.br$/u, BODY = /^[a-f0-9]{64}$/u;

/** Every `{url, hash}` naming a `.pack.br` in a manifest, whatever its shape (entry, whole and server-pack manifests). */
function partsIn(value: unknown, into: Map<string, string>): void {
  if (Array.isArray(value)) { for (const item of value) partsIn(item, into); return; }
  if (value === null || typeof value !== 'object') return;
  const row = value as Record<string, unknown>, {url, hash} = row;
  const path = typeof url === 'string' ? url.replace(/^\//u, '').split('?')[0] ?? '' : '';
  if (path.endsWith('.pack.br') && typeof hash === 'string' && BODY.test(hash)) into.set(path, hash);
  for (const item of Object.values(row)) partsIn(item, into);
}

/** Put each held part's stored encoding in `folder` as `<body sha256>.br`, where the part encoder looks first, unless the
 *  same bytes are kept there already. A stored object that isn't the bytes its key names, or doesn't decode to its body,
 *  is left out (the cook then encodes that part itself, as before). Returns how many encodings it put. */
export async function keepHeldEncodings(store: Pick<PackStore, 'get'>, index: {readonly objects: Readonly<Record<string, string>>},
  folder: string): Promise<number> {
  const bodies = new Map<string, string>();
  for (const [path, key] of Object.entries(index.objects)) {
    if (!path.startsWith('assets/spawn/') || !path.endsWith('.json')) continue;
    const bytes = await store.get(key);
    if (bytes === undefined) continue;
    try { partsIn(JSON.parse(new TextDecoder().decode(bytes)), bodies); } catch { /* not a manifest */ }
  }
  let kept = 0;
  for (const [path, body] of bodies) {
    const key = index.objects[path], stored = key === undefined ? undefined : STORED.exec(key)?.[1];
    if (key === undefined || stored === undefined) continue;
    const at = join(folder, `${body}.br`);
    if (existsSync(at) && sha256(readFileSync(at)) === stored) continue;
    const bytes = await store.get(key);
    if (bytes === undefined || sha256(bytes) !== stored) continue;
    try { if (sha256(brotliDecompressSync(bytes, {maxOutputLength: MAX_BODY})) !== body) continue; } catch { continue; }
    mkdirSync(folder, {recursive: true});
    const temporary = `${at}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`;
    try { writeFileSync(temporary, bytes, {flag: 'wx'}); renameSync(temporary, at); kept++; } finally { rmSync(temporary, {force: true}); }
  }
  return kept;
}
