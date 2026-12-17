// ZONE-SNAPSHOTS ZS9 (J507): Driftwood's live return program (its perch body's, actors/creatures) with its guest inline, and two return
// programs the SDK compiled from made-up marsh sources on Driftwood's return contract (test/fixtures/sdk-built).
// WASM-HOST H13: the made-up two are witness-free ABI v2 projections, as sdk 0.9.19 writes them: the script names the v2
// module, no ABI 1 witness ships, and the v2 bytes ride inline. The sources are export-more-guests.mjs's.
import { ReturnProgramSchema } from '@wildshard/format/namedJsonContracts';
import { DecisionScriptsSchema } from '@wildshard/format/decisionScripts';
import { ReturnModulesSchema, type ReturnModuleRow } from '@wildshard/format/scriptContract';
import { parse, object, looseObject, optional, tupleWithRest, unknown } from 'valibot';
import { parseReturnProjectionV2 } from '@wildshard/format/returnProjectionV2';
import { ReturnProgram } from '../../src/shared/game/population/returnProgram';
import type { Scope } from '../../src/shared/engine/app/scope';
import { livePath, liveSection } from './livePin';
import { sdkBuiltJson } from './sdk-built/snapshots';
import { pinnedReturnProjection } from './sdk-built/scriptGuests';
const schema = object({...ReturnProgramSchema.entries, script: DecisionScriptsSchema.pipe[2].item});
// Driftwood r28 (`creatures` on): the return program is its perch body's (actors/creatures), as sim/returns.json held it
const driftwoodJson = parse(object({ creatures: object({ perchBodies: tupleWithRest([object({ program: unknown() })], unknown()) }) }),
  liveSection('driftwood-isle', 'actors/creatures')).creatures.perchBodies[0];
// `schema` keeps the script's own fields and drops the rest, so a witness-free pin's v2 candidate is read on its own
const driftwoodV2 = parse(object({program: looseObject({v2: optional(unknown())})}), driftwoodJson).program.v2;
const driftwood = {...parse(object({program: schema}), driftwoodJson).program, ...(driftwoodV2 === undefined ? {} : {v2: parseReturnProjectionV2(driftwoodV2)})};
const moduleBase64 = (path: string): string => Buffer.from(livePath('driftwood-isle', path)).toString('base64');
/** WASM-HOST H13: a witness-free pin (sdk 0.9.19) names its v2 module in the script and ships no ABI 1 witness. */
const witnessFree = driftwood.v2 !== undefined && driftwood.bytes === '' && driftwood.script.module === `blobs/wasm/${driftwood.v2.artifact.hash}.wasm`;
/** The program with its module inline: the v2 bytes for a witness-free pin, else the ABI 1 witness (until the re-pin). */
export const liveReturnInline = witnessFree && driftwood.v2 !== undefined
  ? {...driftwood, v2: {...driftwood.v2, bytes: moduleBase64(driftwood.script.module)}}
  : {...driftwood, bytes: moduleBase64(driftwood.script.module)};
export const liveReturnProgram = witnessFree ? driftwood : {...liveReturnInline, bytes: ''};
const MARSH = `import { Read, Do, Field, Channel, Signal } from './generated/marshReturns';
@inline export function onSignal(signal:i32,value:f64,source:i32):void {
  if(signal==Signal.schedule) Do.channel(Channel.due,Read.field(0,Field.now)+Read.field(0,Field.minimum));
  if(signal==Signal.eligible) Do.channel(Channel.eligible,Read.field(0,Field.now)>=Read.field(0,Field.due)&&Read.field(0,Field.playerX)>10?1:0);
  if(signal==Signal.place) { Do.channel(Channel.x,Read.field(0,Field.x)+2); Do.channel(Channel.z,Read.field(0,Field.z)-1); Do.channel(Channel.retry,0); }
}`;
const SALTMARSH = "import { Read, Do, Channel, Signal } from './generated/saltmarshReturns';\n@inline export function onSignal(signal:i32,value:f64,source:i32):void { const draw=Read.random(); if(signal==Signal.schedule){Do.channel(Channel.due,7+draw);return;} Do.channel(Channel.x,draw); unreachable(); }";
const registry = (names: Readonly<Record<string, string>>) => new Map(Object.values(names).sort().map((name, index) => [name, index + 1] as const));
async function madeUp(file: string, source: string) {
  const { script: declared } = parse(schema, sdkBuiltJson(file)), declaration = { ...declared, abi: '2.0', module: `blobs/wasm/${'0'.repeat(64)}.wasm` };
  const built = await pinnedReturnProjection(declaration, { fields: registry(declared.fields), channels: registry(declared.channels), signals: registry(declared.signals) },
    new Map([[declared.source, source]]), { asLineCeiling: 10 });
  const v2 = parseReturnProjectionV2(built.candidate), module = `blobs/wasm/${v2.artifact.hash}.wasm`;
  return { script: parse(schema, { script: { ...(built.script as object), module }, bytes: '' }).script, bytes: '', v2 };
}
export const madeUpMarsh = await madeUp('marsh-returns.json', MARSH);
export const madeUpSaltmarsh = await madeUp('saltmarsh-returns.json', SALTMARSH);

// The pin's own lent rows (`actors/return-scripts`): a witness-free pin lends only its v2 projection row.
const lent: readonly ReturnModuleRow[] = witnessFree ? parse(ReturnModulesSchema, liveSection('driftwood-isle', 'actors/return-scripts')) : [liveReturnProgram.script];
const assets = new Map(lent.map(row => [row.module.slice('blobs/wasm/'.length, -'.wasm'.length), livePath('driftwood-isle', row.module)] as const));
/** The module the live program runs (its v2 module once witness-free, else the ABI 1 witness), the pin's lent row for it, and
 *  whether the pin is witness-free (WASM-HOST H13). */
export const liveReturnWitnessFree = witnessFree;
export const liveReturnModule = livePath('driftwood-isle', liveReturnProgram.script.module);
const ownRow = lent.find(row => row.module === liveReturnProgram.script.module);
if (ownRow === undefined) throw new Error('Driftwood lends no row for its return module');
export const liveReturnRow: ReturnModuleRow = ownRow;
export function lendLiveReturns(owner: Scope): Scope {
  ReturnProgram.lendModules(owner, assets, lent);
  return owner;
}
