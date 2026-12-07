// ZONE-SNAPSHOTS ZS9 (J507): Nalati's live weather reactions, their guest and the night's parameters, from the live pin.
import { liveJson, livePath, liveSection } from './livePin';
import {ReturnModulesSchema,type ReturnModuleRow} from '@wildshard/format/scriptContract';
import { liveNight as NALATI_NIGHT } from './liveNalati';
import * as v from 'valibot';
import {WeatherReactionsSchema} from '@wildshard/format/weatherProgram';
import {DecisionScriptsSchema} from '@wildshard/format/decisionScripts';
import {ReturnProjectionV2Schema} from '@wildshard/format/returnProjectionV2';
import {sha256} from '../../src/shared/game/plugin/moduleHash';

const reactions=v.parse(v.object({reactions:v.unknown()}),liveJson('nalati-grasslands','world/weather.json')).reactions;
const parsed=v.parse(v.object({...WeatherReactionsSchema.entries,script:DecisionScriptsSchema.pipe[2].item}),reactions);
// WASM-HOST H13: the script-only parse drops the v2 candidate; a witness-free pin (sdk 0.9.19) names that v2 module in its
// script and ships no ABI 1 witness, so its module goes inline as the v2 bytes and the program stays witness-free.
const v2=v.parse(v.looseObject({v2:v.optional(ReturnProjectionV2Schema)}),reactions).v2;
const raw=v2===undefined?parsed:{...parsed,v2};
export const weatherModuleBytes=livePath('nalati-grasslands',raw.script.module);
if(raw.script.module!==`blobs/wasm/${sha256(weatherModuleBytes)}.wasm`)throw new Error('Weather witness hash mismatch');
const witnessFree=v2!==undefined&&raw.script.module===`blobs/wasm/${v2.artifact.hash}.wasm`;
const inline=Buffer.from(weatherModuleBytes).toString('base64');
export const weatherRaw=raw;
/** The weather program as a raw row (no inline bytes) and the module row a loan lends for it: the pin's v2 projection row
 *  once it is witness-free, else its ABI 1 script. */
/** The weather program alone, its module inline (the witness while the pin ships one, else the v2 bytes). */
export const weatherInline=witnessFree&&v2!==undefined?{script:raw.script,bytes:'',v2:{...v2,bytes:inline}}:{script:raw.script,bytes:inline};
export const weatherRawRow=witnessFree&&v2!==undefined?{script:raw.script,bytes:'',v2:{...v2,bytes:''}}:{script:raw.script,bytes:''};
const lentRow=v.parse(ReturnModulesSchema,liveSection('nalati-grasslands','actors/return-scripts')).find(row=>row.module===raw.script.module);
if(witnessFree&&lentRow===undefined)throw new Error('Nalati lends no weather projection row');
export const weatherLent:ReturnModuleRow=witnessFree&&lentRow!==undefined?lentRow:raw.script;
export const weatherWitness=witnessFree&&v2!==undefined?{...raw,bytes:'',v2:{...v2,bytes:inline}}:{...raw,bytes:inline};
export function withWeatherWitness<T extends {program:{script:{module:string};bytes:string;v2?:unknown}}>(row:T): T & {program:{script:{module:string};bytes:string}} {
  if(row.program.script.module!==raw.script.module)throw new Error('Night witness hash mismatch');
  return {...row,program:witnessFree&&v2!==undefined?{...row.program,bytes:'',v2:{...v2,bytes:inline}}:{...row.program,bytes:inline}};
}

export const nightParameters=v.parse(v.object({parameters:v.record(v.string(),v.number())}),
  structuredClone(NALATI_NIGHT)).parameters;
