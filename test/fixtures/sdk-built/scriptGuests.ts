import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { sha256 } from '../../../src/shared/game/plugin/moduleHash';
import { parseDecisionScripts } from '@wildshard/format/decisionScripts';
import { parse, object, string, unknown, optional, array } from 'valibot';

const entrySchema = object({file: optional(string()), sha256: optional(string()), text: optional(string()),
  rows: optional(unknown()), blobs: optional(array(object({bytes: string()}))),
  legacy: optional(object({script: unknown(), bytes: string()})), candidate: optional(unknown()), binary: optional(string()), witness: optional(string())});
function entry(method: string, args: readonly unknown[]) {
  const wire = JSON.stringify([method, args], (_key, value: unknown) => value instanceof Map ? {map: [...value]} : value);
  const key = sha256(new TextEncoder().encode(wire));
  return parse(entrySchema, JSON.parse(readFileSync(resolve('test/fixtures/sdk-built/script-guests', `${key}.json`), 'utf8')));
}
function bytes(method: string, args: readonly unknown[]): Uint8Array<ArrayBuffer> {
  const pin = entry(method, args);
  if (pin.file === undefined || !/^[a-f0-9]{64}\.wasm$/u.test(pin.file) || pin.sha256 === undefined) throw new Error('Missing frozen script guest');
  const value = new Uint8Array(readFileSync(resolve('test/fixtures/sdk-built/script-guests', pin.file)));
  if (sha256(value) !== pin.sha256) throw new Error('Frozen script guest differs');
  return value;
}
/** These are source-keyed snapshot readers; no compiler or SDK is loaded by a test. */
export async function frozenLegacyGuest(source: string, options: Readonly<Record<string, unknown>>): Promise<Uint8Array<ArrayBuffer>> {
  return bytes('compileScript', [source, options]);
}
/** WASM-HOST H13: a hand-written ABI v2 decision guest (decisionHarness.ts `guestSourceV2`). */
export async function frozenDecisionGuestV2(source: string, options: Readonly<Record<string, unknown>>): Promise<Uint8Array<ArrayBuffer>> {
  return bytes('compileDecisionGuestV2', [source, options]);
}
export async function frozenV2Guest(source: string, options: Readonly<Record<string, unknown>>): Promise<Uint8Array<ArrayBuffer>> {
  return bytes('compileScriptV2', [source, options]);
}
export async function frozenSimGuest(source: string, options: Readonly<Record<string, unknown>>): Promise<Uint8Array<ArrayBuffer>> {
  return bytes('compileSimV2', [source, options]);
}
export async function frozenDecisionGuest(...args: readonly unknown[]) {
  const pin = entry('compileDecisionScripts', args);
  if (pin.blobs === undefined) throw new Error('Missing frozen decision guest');
  const rows = parseDecisionScripts(pin.rows), blobs = pin.blobs.map(blob => ({bytes: Uint8Array.from(Buffer.from(blob.bytes, 'base64'))}));
  const hashes = new Set(blobs.map(blob => `blobs/wasm/${sha256(blob.bytes)}.wasm`));
  if (rows.some(row => !hashes.has(row.module))) throw new Error('Frozen decision guest module differs');
  return {rows, blobs};
}
/** WASM-HOST H13: a whole pinned decision compile (rows under abi '1.0' or '2.0'); pins it first under WS_FREEZE_GUESTS=1
 * with sharddev's real compiler (freeze-script-guest.mjs). */
export async function pinnedDecisionRows(...args: readonly unknown[]): ReturnType<typeof frozenDecisionGuest> {
  try { return await frozenDecisionGuest(...args); } catch (error) {
    if (process.env['WS_FREEZE_GUESTS'] !== '1') throw error;
    const wire = JSON.stringify(['compileDecisionScripts', args], (_key, value: unknown) => value instanceof Map ? {map: [...value]} : value);
    execFileSync(process.execPath, ['--import', './src/scripts/format-hook.mjs', 'src/scripts/freeze-script-guest.mjs'], {input: wire, stdio: ['pipe', 'pipe', 'inherit']});
    return frozenDecisionGuest(...args);
  }
}
/** WASM-HOST H13: a return projection's dual compile (its v1 row and witness, its v2 candidate and module); pins it first
 * under WS_FREEZE_GUESTS=1 with sharddev's real compiler. */
export async function pinnedReturnProjection(...args: readonly unknown[]): Promise<{legacy: {script: unknown; bytes: string}; candidate: unknown; binary: Uint8Array; witness: Uint8Array}> {
  const read = () => {
    const pin = entry('compileReturnProjectionV2', args);
    if (pin.legacy === undefined || pin.candidate === undefined || pin.binary === undefined || pin.witness === undefined) throw new Error('Missing frozen return projection');
    return {legacy: pin.legacy, candidate: pin.candidate, binary: Uint8Array.from(Buffer.from(pin.binary, 'base64')), witness: Uint8Array.from(Buffer.from(pin.witness, 'base64'))};
  };
  try { return read(); } catch (error) {
    if (process.env['WS_FREEZE_GUESTS'] !== '1') throw error;
    const wire = JSON.stringify(['compileReturnProjectionV2', args], (_key, value: unknown) => value instanceof Map ? {map: [...value]} : value);
    execFileSync(process.execPath, ['--import', './src/scripts/format-hook.mjs', 'src/scripts/freeze-script-guest.mjs'], {input: wire, stdio: ['pipe', 'pipe', 'inherit']});
    return read();
  }
}
function text(method: string, args: readonly number[]): string {
  const value = entry(method, args).text;
  if (value === undefined) throw new Error('Missing frozen SDK source');
  return value;
}
export const frozenV2CoreSource = (io: number): string => text('v2CoreSource', [io]);
export const frozenGroupBankSource = (io: number, width: number): string => text('groupBankSourceV2', [io, width]);
/** WASM-HOST H13: a numeric script (script lane, item hook, director) compiled for ABI v2 from AssemblyScript `sources`
 * whose `entry` exports onTick; pins it first under WS_FREEZE_GUESTS=1 with sharddev's real compiler. */
export async function numericGuest(entry: string, sources: Readonly<Record<string, string>>, options: Readonly<Record<string, unknown>> = {}): Promise<Uint8Array<ArrayBuffer>> {
  const args = [entry, sources, options];
  try { return bytes('compileNumericScriptV2', args); } catch (error) {
    if (process.env['WS_FREEZE_GUESTS'] !== '1') throw error;
    execFileSync(process.execPath, ['--import', './src/scripts/format-hook.mjs', 'src/scripts/freeze-script-guest.mjs'], {input: JSON.stringify(['compileNumericScriptV2', args]), stdio: ['pipe', 'pipe', 'inherit']});
    return bytes('compileNumericScriptV2', args);
  }
}
