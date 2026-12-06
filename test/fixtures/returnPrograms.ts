// ZONE-SNAPSHOTS ZS9 (J507): Driftwood's live return program (sim/returns.json) with its guest inline, and two return
// programs the SDK compiled from made-up marsh sources on Driftwood's return contract (test/fixtures/sdk-built).
// WASM-HOST H13: the made-up two are witness-free ABI v2 projections, as sdk 0.9.19 writes them: the script names the v2
// module, no ABI 1 witness ships, and the v2 bytes ride inline. The sources are export-more-guests.mjs's.
import { ReturnProgramSchema } from '@wildshard/format/namedJsonContracts';
import { DecisionScriptsSchema } from '@wildshard/format/decisionScripts';
import { parse, object } from 'valibot';
import { parseReturnProjectionV2 } from '@wildshard/format/returnProjectionV2';
import { ReturnProgram } from '../../src/shared/game/population/returnProgram';
import type { Scope } from '../../src/shared/engine/app/scope';
import { liveJson, livePath } from './livePin';
import { sdkBuiltJson } from './sdk-built/snapshots';
import { pinnedReturnProjection } from './sdk-built/scriptGuests';
const schema = object({...ReturnProgramSchema.entries, script: DecisionScriptsSchema.pipe[2].item});
const driftwood = parse(object({program: schema}), liveJson('driftwood-isle', 'sim/returns.json')).program;
export const liveReturnInline = {...driftwood, bytes: Buffer.from(livePath('driftwood-isle', driftwood.script.module)).toString('base64')};
export const liveReturnProgram = {...liveReturnInline, bytes: ''};
const MARSH = `import { Read, Do, Field, Channel, Signal } from './generated/marshReturns';
@inline export function onSignal(signal:i32,value:f64,source:i32):void {
  if(signal==Signal.schedule) Do.channel(Channel.due,Read.field(0,Field.now)+Read.field(0,Field.minimum));
  if(signal==Signal.eligible) Do.channel(Channel.eligible,Read.field(0,Field.now)>=Read.field(0,Field.due)&&Read.field(0,Field.playerX)>10?1:0);
  if(signal==Signal.place) { Do.channel(Channel.x,Read.field(0,Field.x)+2); Do.channel(Channel.z,Read.field(0,Field.z)-1); Do.channel(Channel.retry,0); }
}`;
const SALTMARSH = "import { Read, Do, Channel, Signal } from './generated/saltmarshReturns';\n@inline export function onSignal(signal:i32,value:f64,source:i32):void { const draw=Read.random(); if(signal==Signal.schedule){Do.channel(Channel.due,7+draw);return;} Do.channel(Channel.x,draw); unreachable(); }";
const registry = (names: Readonly<Record<string, string>>) => new Map(Object.values(names).sort().map((name, index) => [name, index + 1] as const));
async function madeUp(file: string, source: string) {
  const { script: declared } = parse(schema, sdkBuiltJson(file)), declaration = { ...declared, module: `blobs/wasm/${'0'.repeat(64)}.wasm` };
  const built = await pinnedReturnProjection(declaration, { fields: registry(declared.fields), channels: registry(declared.channels), signals: registry(declared.signals) },
    new Map([[declared.source, source]]), { asLineCeiling: 10 });
  const v2 = parseReturnProjectionV2(built.candidate), module = `blobs/wasm/${v2.artifact.hash}.wasm`;
  return { script: parse(schema, { script: { ...(built.legacy.script as object), module }, bytes: '' }).script, bytes: '', v2 };
}
export const madeUpMarsh = await madeUp('marsh-returns.json', MARSH);
export const madeUpSaltmarsh = await madeUp('saltmarsh-returns.json', SALTMARSH);
const script = liveReturnProgram.script;
const assets = new Map([[script.module.slice('blobs/wasm/'.length, -'.wasm'.length), Uint8Array.from(Buffer.from(liveReturnInline.bytes, 'base64'))]]);
export function lendLiveReturns(owner: Scope): Scope {
  ReturnProgram.lendModules(owner, assets, [script]);
  return owner;
}
