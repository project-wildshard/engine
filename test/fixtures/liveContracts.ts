// ZONE-SNAPSHOTS ZS9 (J507): Pine Hollow's live contract catalogue with its guest inline. Since Pine r39 (`quests` on,
// HOST-AUDIT HA19) the catalogue is the quest table's one `contracts` row, which the native composition reads as is.
import { parseContractCatalogue } from '@wildshard/format/contracts';
import { parseDecisionScripts } from '@wildshard/format/decisionScripts';
import { ReturnModulesSchema } from '@wildshard/format/scriptContract';
import { object, parse, tuple, unknown } from 'valibot';
import { livePath, liveSection } from './livePin';
const rows = parseContractCatalogue(parse(object({ quests: object({ contracts: tuple([unknown()]) }) }), liveSection('pine-hollow', 'quests/quests')).quests.contracts[0]);
const script = parseDecisionScripts([rows.program?.script])[0];
if (rows.program === undefined || script === undefined) throw new Error('Pine declares no contract guest');
const inline = Buffer.from(livePath('pine-hollow', script.module)).toString('base64'), {program} = rows;
// WASM-HOST H13: a witness-free pin (sdk 0.9.19) names its v2 module in the script and ships no witness: its v2 bytes go
// inline. An older pin inlines its ABI 1 witness (until the re-pin).
const witnessFree = program.v2 !== undefined && program.bytes === '' && script.module === `blobs/wasm/${program.v2.artifact.hash}.wasm`;
export const liveContracts = {...rows, program: witnessFree && program.v2 !== undefined ? {...program, v2: {...program.v2, bytes: inline}} : {...program, bytes: inline}};
/** The catalogue as its file carries it (no bytes inline), and the pin's own loan for it: its module and the lent row
 *  naming that module in `actors/return-scripts` (the ABI 1 row, or the witness-free v2 projection row). */
export const liveContractsRaw = {...rows, program: witnessFree && program.v2 !== undefined ? {...program, bytes: '', v2: {...program.v2, bytes: ''}} : {script, bytes: ''}};
const lentRow = parse(ReturnModulesSchema, liveSection('pine-hollow', 'actors/return-scripts')).find(row => row.module === script.module);
if (lentRow === undefined) throw new Error('Pine lends no contract module');
export const liveContractsLoan = {hash: script.module.slice('blobs/wasm/'.length, -'.wasm'.length), bytes: livePath('pine-hollow', script.module), row: lentRow};
