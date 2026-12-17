// oxlint-disable-next-line import/no-nodejs-modules -- Select the published server slice in Ring 1.
import { existsSync, readFileSync } from 'node:fs';
import * as v from 'valibot';
import { ReturnModulesSchema } from '@wildshard/format/scriptContract';
import { WeatherReactionsSchema } from '@wildshard/format/weatherProgram';
import { ReturnProgramSchema } from '@wildshard/format/namedJsonContracts';
import { ReturnProjectionV2Schema } from '@wildshard/format/returnProjectionV2';
import { loadHeadlessFolder } from '../../../src/server/host/headlessFolder';
import { ReturnProgram } from '../../../src/shared/game/population/returnProgram';
import type { Scope } from '../../../src/shared/engine/app/scope';
import type { SimHost } from '../../../src/server/engine/sim';
import { builtFolder } from './folder';
import { productRidingSession } from '../ridingSession';
import { fightFile } from '../fightRows';

async function pin(slug: string) {
  const slice = `out/.slices/${slug}`;
  const product = await loadHeadlessFolder(process.env['WILDSHARD_RING'] === '1' && existsSync(`${slice}/shard.json`) ? slice : builtFolder(slug));
  const modules = v.parse(ReturnModulesSchema, product.section('actors/return-scripts'));
  const assets = new Map<string, Uint8Array>();
  await ReturnProgram.prepareModules(product, assets, modules);
  return { product, assets, lend: (scope: Scope): void => { ReturnProgram.lendModules(scope, assets, modules); } };
}
export const nalatiPin = await pin('nalati-grasslands');
export const pinePin = await pin('pine-hollow');
export const NALATI_RIDING = v.parse(v.object({ programs: v.object({ approach: ReturnProgramSchema, breaking: ReturnProgramSchema, riding: ReturnProgramSchema, initial: v.record(v.string(), v.number()), reins: v.unknown() }), taming: v.unknown() }), await productRidingSession(nalatiPin.product));
export const NALATI_RIDING_PROGRAMS = NALATI_RIDING.programs;
// HOST-AUDIT HA15/HA17 (lane f114-pins2): the senses' admission program, as the engine reads it: the wildlife file's where it
// ships one, else the boot rows' (`bootOf(at).admission`, Nalati r27 ships no `actors/wildlife.json`)
async function admissionRows(product: typeof nalatiPin.product): Promise<unknown> {
  if (product.hasFile('actors/wildlife.json')) return product.json<unknown>('actors/wildlife.json');
  const boot = (product.section('server/world') as { readonly boot?: { readonly file?: string } }).boot?.file;
  if (boot === undefined) throw new Error('The pin names neither its wildlife file nor its boot rows');
  return product.json<unknown>(boot);
}
export const admission = v.parse(v.object({ admission: ReturnProgramSchema }), await admissionRows(nalatiPin.product)).admission;
export function lendNalatiAdmission(scope: Scope): void { nalatiPin.lend(scope); }
export function lendNalatiPasture(scope: Scope): void { nalatiPin.lend(scope); }
export function lendNalatiRiding(scope: Scope): void { nalatiPin.lend(scope); }
export function admissionNative(host: SimHost): ReturnProgram { nalatiPin.lend(host.scope); return ReturnProgram.native(host, admission); }
const weatherJson = await nalatiPin.product.json('world/weather.json');
const weatherRows = v.parse(v.object({ reactions: WeatherReactionsSchema }), weatherJson).reactions;
// WASM-HOST H13: the reactions parse drops the v2 candidate; a witness-free pin (sdk 0.9.19) needs it, its module inline
const weatherV2 = v.parse(v.object({ reactions: v.looseObject({ v2: v.optional(ReturnProjectionV2Schema) }) }), weatherJson).reactions.v2;
export const weatherWitness = weatherV2 === undefined ? weatherRows
  : { ...weatherRows, v2: { ...weatherV2, bytes: Buffer.from(nalatiPin.assets.get(weatherV2.artifact.hash) ?? []).toString('base64') } };
const titan = v.parse(v.object({ programs: v.object({ attack: v.optional(ReturnProgramSchema), wind: ReturnProgramSchema }) }), await nalatiPin.product.json(fightFile(nalatiPin.product, 'nalati.titan', 'fight')));
// lane f114: from Nalati r25 (`titan` on) the pin names no attack program; the Titan's brain runs his fight. The old fight's
// program, frozen from r24 (test/fixtures/titan-attack-r24), stands in where a test still reads it as a sample program.
// Its module joins the pin's asset map and loan (r24's own return-scripts row), so tests that lend the pin can run it.
function frozenTitanAttack() {
  const dir = 'test/fixtures/titan-attack-r24', row = JSON.parse(readFileSync(`${dir}/attack.json`, 'utf8')) as { script: { module: string } };
  const hash = row.script.module.slice('blobs/wasm/'.length, -'.wasm'.length), moduleRow = v.parse(ReturnModulesSchema, [JSON.parse(readFileSync(`${dir}/module-row.json`, 'utf8'))]);
  Map.prototype.set.call(nalatiPin.assets, hash, new Uint8Array(readFileSync(`${dir}/module.wasm`)));
  const lendPin = nalatiPin.lend;
  nalatiPin.lend = (scope: Scope): void => { lendPin(scope); ReturnProgram.lendModules(scope, nalatiPin.assets, moduleRow); };
  return inlineProgram(row, nalatiPin.assets);
}
const titanAttack = titan.programs.attack === undefined ? frozenTitanAttack() : inlineProgram(titan.programs.attack, nalatiPin.assets);
export const titanPrograms = { attack: titanAttack, wind: inlineProgram(titan.programs.wind, nalatiPin.assets), rules: titanAttack };
export const NALATI_PASTURE = titanPrograms.wind;
function inlineProgram(input: unknown, assets: ReadonlyMap<string, Uint8Array>) {
  const row = v.parse(ReturnProgramSchema, input), script = v.parse(v.looseObject({ module: v.string() }), row.script), hash = script.module.slice('blobs/wasm/'.length, -'.wasm'.length);
  // WASM-HOST H13: a witness-free program (sdk 0.9.19) names its v2 module in its script and ships no ABI 1 witness, so it
  // stays witness-free here; an older pin's program inlines its witness (until the re-pin).
  const witnessFree = row.v2 !== undefined && row.bytes === '' && hash === row.v2.artifact.hash;
  const witness = witnessFree ? new Uint8Array(0) : assets.get(hash); if (witness === undefined) throw new Error('Missing pinned return witness');
  return { ...row, bytes: Buffer.from(witness).toString('base64'), ...(row.v2 === undefined ? {} : { v2: { ...row.v2, bytes: Buffer.from(assets.get(row.v2.artifact.hash) ?? []).toString('base64') } }) };
}
// HOST-AUDIT HA15 (Pine r39, `creatures` on): Pine ships no roster file (its camps stand its creatures), so no roster
// population is read here any more. HA18 (`elites` on): its elite rows are the shard's elites home (the encounters'
// `elite` pieces), read as the engine reads them (productEliteRows), not `actors/elites.json`.
import { parseEliteFeature } from '@wildshard/format/eliteFeature';
import { productEliteRows } from '../../../src/server/game/quest/eliteFeature';
const eliteRows = parseEliteFeature(await productEliteRows(pinePin.product, undefined));
export const pineElites = { ...eliteRows, fights: eliteRows.fights.map(fight => ({ ...fight, program: parseSpawnScript(fight.program) })) };
export const pineNight = parseSpawnScript(v.parse(v.array(v.looseObject({ step: v.string() })), pinePin.product.section('actors/spawn-scripts')).find(row => row.step === 'pine.night'));
import { outputDescriptor } from '../../../src/shared/game/shardfile/outputDescriptor';
for (const file of outputDescriptor(pinePin.product.shardfile)?.index.files ?? []) {
  if (file.kind === 'wasm' && file.name !== undefined && !pinePin.assets.has(file.hash)) pinePin.assets.set(file.hash, await pinePin.product.file(file.name));
}
function required<T>(value: T | undefined): T { if (value === undefined) throw new Error('Missing pinned module'); return value; }
export const pineNightBytes = required(pinePin.assets.get(pineNight.script.module.slice('blobs/wasm/'.length, -'.wasm'.length)));

import { parseSpawnScript } from '@wildshard/format/spawnScripts';
const chargeRow = nalatiPin.product.section('actors/spawn-scripts');
export const charge = parseSpawnScript(v.parse(v.array(v.unknown()), chargeRow).find(row => typeof row === 'object' && row !== null && 'step' in row && String(row.step).includes('charge')));
const chargeHash = charge.script.module.slice('blobs/wasm/'.length, -'.wasm'.length);
const chargeFile = outputDescriptor(nalatiPin.product.shardfile)?.index.files.find(file => file.hash === chargeHash);
if (chargeFile?.name === undefined) throw new Error('Missing pinned charge module');
export const chargeModule = await nalatiPin.product.file(chargeFile.name);
