// ZONE-SNAPSHOTS ZS9 (J507): Driftwood's live return program (sim/returns.json) with its guest inline, and two return
// programs the SDK compiled from made-up marsh sources on Driftwood's return contract (test/fixtures/sdk-built).
// WASM-HOST H13: the made-up two are witness-free ABI v2 projections, as sdk 0.9.19 writes them: the script names the v2
// module, no ABI 1 witness ships, and the v2 bytes ride inline. The sources are export-more-guests.mjs's.
import { ReturnProgramSchema } from '@wildshard/format/namedJsonContracts';
import { DecisionScriptsSchema } from '@wildshard/format/decisionScripts';
import { ReturnModulesSchema, type ReturnModuleRow } from '@wildshard/format/scriptContract';
import { parse, object, looseObject, optional, unknown } from 'valibot';
import { parseReturnProjectionV2 } from '@wildshard/format/returnProjectionV2';
import { ReturnProgram } from '../../src/shared/game/population/returnProgram';
import type { Scope } from '../../src/shared/engine/app/scope';
import { liveJson, livePath, liveSection } from './livePin';
import { sdkBuiltJson } from './sdk-built/snapshots';
import { pinnedReturnProjection } from './sdk-built/scriptGuests';
const schema = object({...ReturnProgramSchema.entries, script: DecisionScriptsSchema.pipe[2].item});
const driftwoodJson = liveJson('driftwood-isle', 'sim/returns.json');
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

/** HOST-AUDIT Wave 2: a made-up herd shelter on the old herd shelter host's contract (`population/shelter.ts`: its four
 *  signals, and the fields and channels it reads and writes). No pinned zone ships a herd shelter since Pine r25 moved
 *  onto camps; the host stays until HA15's delete, and its tests run this. It scores a site by distance less height and
 *  cover, stands a body the tree's radius and clearance off the trunk on the home side, holds the shelter through the wet
 *  and a while after, and sends the herd to the spot in the wet and home in the dry. */
const MARSH_SHELTER = `import { Read, Do, Field, Channel, Signal } from './generated/marshShelter';
@inline function get(field:i32):f64 { return Read.field(0,field); }
function score():void { let best:f64=0,index:i32=-1; const count=i32(get(Field.candidates)),hb=get(Field.heightBias),cb=get(Field.coverBias);
  for(let i:i32=0;i<count;i++){ const s=-(Read.field(i+1,Field.distance)-hb*Read.field(i+1,Field.height)-cb*Read.field(i+1,Field.cover)); if(!isFinite(s))unreachable(); if(index<0||s>best){best=s;index=i;} }
  Do.channel(Channel.index,index); Do.channel(Channel.score,best); }
function place():void { const d=get(Field.distance),r=get(Field.radius)+get(Field.clear);
  Do.channel(Channel.x,get(Field.x)+(get(Field.homeX)-get(Field.x))/d*r); Do.channel(Channel.z,get(Field.z)+(get(Field.homeZ)-get(Field.z))/d*r); }
function step():void { const present=get(Field.present)!=0,rain=get(Field.rain),wet=rain>get(Field.wet); let hold=get(Field.hold),keep=present;
  if(wet){hold=get(Field.homeHold);keep=true;} else if(present&&rain<get(Field.dry)){hold-=get(Field.dt);keep=hold>0;}
  Do.channel(Channel.create,wet&&!present?1:0); Do.channel(Channel.keep,keep?1:0); Do.channel(Channel.apply,wet?1:0); Do.channel(Channel.hold,Math.max(0,hold)); }
function goal():void { if(get(Field.present)==0){Do.channel(Channel.accept,0);return;}
  const wet=get(Field.rain)>get(Field.wet); if(wet&&get(Field.spot)==0){Do.channel(Channel.accept,0);return;}
  Do.channel(Channel.x,get(wet?Field.spotX:Field.homeX)); Do.channel(Channel.z,get(wet?Field.spotZ:Field.homeZ)); Do.channel(Channel.r,get(wet?Field.spotR:Field.homeR)); Do.channel(Channel.accept,1); }
export function onSignal(signal:i32,value:f64,source:i32):void {
  if(signal==Signal.shelterScore)score(); else if(signal==Signal.shelterPlace)place(); else if(signal==Signal.shelterStep)step(); else if(signal==Signal.shelterGoal)goal();
}`;
const names = (list: readonly string[]): Record<string, string> => Object.fromEntries(list.map(name => [name, name]));
const MARSH_SHELTER_SCRIPT = { ...parse(schema, sdkBuiltJson('marsh-returns.json')).script, id: 'marsh.shelter', source: 'behaviour/marshShelter.as',
  reads: ['field'], params: {},
  signals: names(['shelterScore', 'shelterPlace', 'shelterStep', 'shelterGoal']),
  fields: names(['candidates', 'heightBias', 'coverBias', 'distance', 'height', 'cover', 'radius', 'clear', 'x', 'z', 'homeX', 'homeZ', 'present',
    'rain', 'wet', 'hold', 'homeHold', 'dry', 'dt', 'spot', 'spotX', 'spotZ', 'spotR', 'homeR']),
  channels: names(['index', 'score', 'x', 'z', 'create', 'keep', 'apply', 'hold', 'accept', 'r']) };
const shelterBuilt = await pinnedReturnProjection({ ...MARSH_SHELTER_SCRIPT, abi: '2.0', module: `blobs/wasm/${'0'.repeat(64)}.wasm` },
  { fields: registry(MARSH_SHELTER_SCRIPT.fields), channels: registry(MARSH_SHELTER_SCRIPT.channels), signals: registry(MARSH_SHELTER_SCRIPT.signals) },
  new Map([[MARSH_SHELTER_SCRIPT.source, MARSH_SHELTER]]), { asLineCeiling: 40 });
const shelterV2 = parseReturnProjectionV2(shelterBuilt.candidate);
/** The made-up shelter program with its v2 module inline (witness-free), as `inlineProgram` inlines a pin's. */
export const madeUpShelter = parse(ReturnProgramSchema, { script: { ...(shelterBuilt.script as object), module: `blobs/wasm/${shelterV2.artifact.hash}.wasm` },
  bytes: '', v2: { ...shelterV2, bytes: Buffer.from(shelterBuilt.binary).toString('base64') } });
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
