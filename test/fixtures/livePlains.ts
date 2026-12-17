// ZONE-SNAPSHOTS ZS9 (J507): Nalati's live guest programs and population rows, read from the live pin
// (engine-lift/pins.ts) where the frozen CI21 extracts used to be. Every guest these rows name is lent from the pin's
// own return-script modules.
// oxlint-disable-next-line import/no-nodejs-modules -- the frozen r24 Titan attack program is a test fixture file.
import { readFileSync } from 'node:fs';
import * as v from 'valibot';
import { DecisionScriptsSchema } from '@wildshard/format/decisionScripts';
import { ReturnProjectionV2Schema } from '@wildshard/format/returnProjectionV2';
import { ReturnProgramSchema } from '@wildshard/format/namedJsonContracts';
import { WildlifePopulationSchema } from '@wildshard/format/wildlifePopulation';
import { StealthRowsSchema } from '@wildshard/format/stealth';
import { fightFile, liveFights } from './fightRows';
import { EncounterPatrolSchema, EncounterSlotsSchema, EncounterScheduleSchema, SlotViewSchema, PatrolViewSchema } from '@wildshard/format/encounterRows';
import { ReturnProgram } from '../../src/shared/game/population/returnProgram';
import type { Scope } from '../../src/shared/engine/app/scope';
import type { SimHost } from '../../src/server/engine/sim';
import { nalatiPin, NALATI_RIDING_PROGRAMS, admission } from './engine-lift/pins';
import { liveBytes, liveJson, liveNames, livePath, liveSection, liveSections, liveWildlifeName } from './livePin';
import { liveArmsFile } from './armsFiles';

const NALATI = 'nalati-grasslands';
// HOST-AUDIT HA18 (lane f114-pins2): a fight's file by its host row (Nalati r29 stands them from its encounter rows)
const liveFightFile = (key: string, field: string): string => fightFile(liveFights(NALATI), key, field);
const program = v.object({...ReturnProgramSchema.entries, script: DecisionScriptsSchema.pipe[2].item, v2: ReturnProjectionV2Schema});
/** Lends every Nalati return-script guest (admission, pasture, titan, riding, held) to a test's owning scope. */
export function lendLiveNalati(owner: Scope): void { nalatiPin.lend(owner); }
export const liveAdmissionProgram = admission;
export function liveAdmissionNative(host: SimHost): ReturnProgram { lendLiveNalati(host.scope); return ReturnProgram.native(host, admission); }
export function liveAdmissionPage(owner: Scope): ReturnProgram { lendLiveNalati(owner); return ReturnProgram.page(admission, owner); }
export const liveRiding = v.parse(v.object({initial: v.record(v.string(), v.number()), approach: program, breaking: program, riding: program}), NALATI_RIDING_PROGRAMS);
/** The riding guests' ABI 1 witness, or undefined once the pin ships none (sdk 0.9.19 is witness-free, WASM-HOST H13). */
export const liveRidingWitness: Uint8Array | undefined = liveNames(NALATI).includes('behaviour/riding-witness.bin') ? liveBytes(NALATI, 'behaviour/riding-witness.bin') : undefined;
const liveTitan = v.parse(v.object({programs: v.object({attack: v.optional(program), wind: program})}), liveJson(NALATI, liveFightFile('nalati.titan', 'fight'))).programs;
// lane f114: from Nalati r25 (`titan` on) the pin names no attack program (the Titan's brain runs his fight); the old
// fight's program, frozen from r24 in test/fixtures/titan-attack-r24, stands in for the tests that read it as a sample.
const FROZEN = 'test/fixtures/titan-attack-r24';
const frozenAttack = liveTitan.attack === undefined ? v.parse(program, JSON.parse(readFileSync(`${FROZEN}/attack.json`, 'utf8'))) : undefined;
const frozenModule = frozenAttack === undefined ? undefined : new Uint8Array(readFileSync(`${FROZEN}/module.wasm`));
const titan = {attack: liveTitan.attack ?? frozenAttack!, wind: liveTitan.wind};
/** The titan fight's attack and wind guests; `fire` is the pasture wind and `rules` the attack, as the fight lends them. */
export const liveTitanPrograms = {attack: titan.attack, wind: titan.wind, fire: titan.wind, rules: titan.attack};
export const liveTitanModule = frozenModule ?? livePath(NALATI, `blobs/wasm/${titan.attack.v2.artifact.hash}.wasm`);
type Guest = v.InferOutput<typeof program>;
const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
/** A guest with its ABI2 module inline, as a raw return program carries it, and its witness while the pin ships one (a
 *  witness-free program names its v2 module in its script and stays witness-free, WASM-HOST H13). */
function inline(row: Guest) {
  const v2Module = `blobs/wasm/${row.v2.artifact.hash}.wasm`, witnessFree = row.bytes === '' && row.script.module === v2Module;
  return {...row, bytes: witnessFree ? '' : base64(livePath(NALATI, row.script.module)), v2: {...row.v2, bytes: base64(livePath(NALATI, v2Module))}};
}
const attackInline = frozenModule === undefined ? inline(titan.attack)
  : {...titan.attack, bytes: titan.attack.bytes === '' ? '' : base64(frozenModule), v2: {...titan.attack.v2, bytes: base64(frozenModule)}};
export const liveTitanInline = {attack: attackInline, wind: inline(titan.wind), fire: inline(titan.wind), rules: attackInline};
export const liveWildlife = v.parse(WildlifePopulationSchema, liveJson(NALATI, liveWildlifeName(NALATI)));
const heldProgram = v.object({...program.entries, signal: v.string()});
/** The spear's held decision guest (signal `polearm`) and the player's stealth rows. HOST-AUDIT HA20 (lane f114-pins2):
 *  Nalati r27 declares `actors/senses` and ships no `player/stealth`, so its stealth rows are undefined. */
export function liveHeldMetadata() {
  const stealth = liveSections(NALATI).includes('player/stealth') ? v.parse(StealthRowsSchema, liveSection(NALATI, 'player/stealth')) : undefined;
  return {held: {programs: {polearm: v.parse(v.object({program: heldProgram}), liveJson(NALATI, liveArmsFile(NALATI, 'polearm', 'weapons/spear.json'))).program}}, stealth};
}
/** The held weapons' decision guest as the spear lends it. */
const {signal: _signal, ...heldGuest} = liveHeldMetadata().held.programs.polearm;
export const liveHeld = {program: heldGuest};
/** Nalati's live night encounter (the patrol row's `rows` file) with the audio cues its client plan declares. */
const cues = v.parse(v.object({features: v.array(v.looseObject({kind: v.string()}))}), liveSection(NALATI, 'client/plan')).features.find(row => row.kind === 'audio.cues');
if (cues === undefined) throw new Error('Nalati declares no audio cues');
const nightJson = v.parse(v.looseObject({}), liveJson(NALATI, liveFightFile('nalati.patrol', 'rows')));
/** WASM-HOST H13: the night program's v2 candidate, which the script-only parse below drops (a witness-free pin needs it). */
const nightV2 = v.parse(v.object({program: v.looseObject({v2: v.optional(ReturnProjectionV2Schema)})}), nightJson).program.v2;
const nightRows = v.parse(v.object({
  program: v.object({...ReturnProgramSchema.entries, script: DecisionScriptsSchema.pipe[2].item}), cues: v.unknown(),
  slots: EncounterSlotsSchema, view: SlotViewSchema, patrol: EncounterPatrolSchema, motion: EncounterScheduleSchema, ride: PatrolViewSchema,
  phases: v.object({slots: v.array(v.string()), patrol: v.array(v.string())}),
  parameters: v.record(v.string(), v.number()), respawn: v.number(), lightFloor: v.number(),
  tell: v.object({cone: v.number(), reach: v.number(), wind: v.number(), strike: v.number()}),
}), {...nightJson, cues: cues['rows']});
export const liveNight = nightV2 === undefined ? nightRows : {...nightRows, program: {...nightRows.program, v2: nightV2}};
const titanFight = v.parse(v.looseObject({king: v.looseObject({page: v.looseObject({cuts: v.unknown(), hazards: v.record(v.string(), v.unknown())})}),
  arenaScript: v.looseObject({contacts: v.record(v.string(), v.unknown())})}), liveJson(NALATI, liveFightFile('nalati.titan', 'fight')));
/** The Golden King as the titan fight declares him (client, portal, page, encounter, reward, tuning). */
export const liveGoldenKing = titanFight.king;
const wildlifeContacts = v.parse(v.looseObject({groups: v.looseObject({contacts: v.record(v.string(), v.unknown())})}), liveJson(NALATI, liveWildlifeName(NALATI))).groups.contacts;
const elite = v.parse(v.looseObject({rows: v.looseObject({strikes: v.array(v.looseObject({strike: v.unknown()})), fallbackStrike: v.unknown(), profiles: v.array(v.looseObject({value: v.unknown()}))})}),
  v.parse(v.object({features: v.array(v.looseObject({kind: v.string()}))}), liveSection(NALATI, 'client/plan')).features.find(row => row.kind === 'elite.construct'));
/** The elite constructs' kernel profiles, as the client plan declares them. */
export const liveEliteKernels = elite.rows.profiles.map(row => row.value);
const strike = (index: number): unknown => { const row = elite.rows.strikes[index]; if (row === undefined) throw new Error(`Missing elite strike ${index}`); return row.strike; };
// HOST-AUDIT HA15 (lane f114-pins2): Nalati r27 ships no species book (`actors/sheep.json`); the balbal's projection is its
// species row's (`actors/species`), and the strike its contact lands is the one the book's guest carried.
const balbalRow = v.parse(v.object({rows: v.looseObject({species: v.array(v.looseObject({kind: v.string(), projection: v.optional(v.looseObject({
  step: v.looseObject({operations: v.array(v.looseObject({kind: v.string(), strike: v.optional(v.unknown())}))})}))}))})}), liveSection(NALATI, 'actors/species')).rows.species.find(row => row.kind === 'balbal');
const balbalStrike = balbalRow?.projection?.step.operations.find(row => row.kind === 'contact')?.strike;
if (balbalRow?.projection === undefined || balbalStrike === undefined) throw new Error('Nalati declares no balbal projection');
const night = v.parse(v.looseObject({contact: v.looseObject({strike: v.unknown()})}), liveJson(NALATI, liveFightFile('nalati.patrol', 'rows')));
/** Every creature strike profile Nalati declares, by the names the CI21 extract gave them. */
export const liveStrikeProfiles: Readonly<Record<string, unknown>> = {
  wolf: wildlifeContacts['pack'], stallion: wildlifeContacts['herd'], balbal: balbalStrike, arrow: night.contact.strike,
  swipe: strike(0), pounce: strike(1), bite: strike(2), stoop: strike(3), captain: elite.rows.fallbackStrike,
  cuts: titanFight.king.page.cuts, sunburst: titanFight.king.page.hazards['sunburst'], beam: titanFight.king.page.hazards['beam'], sand: titanFight.king.page.hazards['sand'],
  spear: titanFight.arenaScript.contacts['spear'], whirl: titanFight.arenaScript.contacts['whirl'], wind: titanFight.arenaScript.contacts['wind'], chain: titanFight.arenaScript.contacts['chain'],
};
/** The balbal's live contact strike, as its projection's contact declares it. */
export const liveBalbalStrike = balbalStrike;
/** The balbal's live actor projection, as its species row declares it. */
export const liveBalbalProjection: unknown = balbalRow.projection;
