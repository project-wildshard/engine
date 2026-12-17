// ZONE-SNAPSHOTS ZS9 (J507): Nalati's live Kokpar quest (quests/carried.json), its carried prop and its decision guest,
// read from the live pin; the Kokpar oval is a hand-written oracle, never computed from the runtime pose graph.
import { parseDecisionScripts } from '@wildshard/format/decisionScripts';
import { parseCarriedQuest } from '@wildshard/format/questSteps';
import { ReturnProgram } from '../../src/shared/game/population/returnProgram';
import type { Scope } from '../../src/shared/engine/app/scope';
import { ReturnModulesSchema, type ReturnModuleRow } from '@wildshard/format/scriptContract';
import { parse } from 'valibot';
import { liveBytes, liveJson, liveNames, livePath, liveSection } from './livePin';
import { tablePagePart } from '../../src/shared/game/quest/tablePageParts';
const NALATI = 'nalati-grasslands';
// HOST-AUDIT HA19 (lane f114-pins2): the carried quest as the engine reads it (tablePageParts.ts chapterViewParts): its
// file where the pin ships one, else the quest table's carried row its first chapter view names (Nalati r27)
function liveCarried(): unknown {
  if (liveNames(NALATI).includes('quests/carried.json')) return liveJson(NALATI, 'quests/carried.json');
  const table = liveSection(NALATI, 'quests/quests'), id = (table as { readonly quests?: { readonly chapterViews?: readonly { readonly id: string }[] } }).quests?.chapterViews?.[0]?.id;
  if (id === undefined) throw new Error('The pin stands no chapter view');
  const { view } = tablePagePart(table, 'chapterViews', id) as { readonly view: { readonly carried: string } };
  return tablePagePart(table, 'carriedProps', view.carried);
}
export const carriedQuestRows = parseCarriedQuest(liveCarried());
export const carriedPropFiles = new Map([['models/specimens/quest-prop.bin', liveBytes(NALATI, 'models/specimens/quest-prop.bin')]]);
const script = parseDecisionScripts([carriedQuestRows.program.script])[0];
if (script === undefined) throw new Error('Missing live carried quest script');
const modules = new Map([[script.module.slice('blobs/wasm/'.length, -'.wasm'.length), livePath(NALATI, script.module)]]);
// WASM-HOST H13: the pin's own lent row for the module: its v2 projection row once the pin is witness-free (sdk 0.9.19),
// else the ABI 1 script row
const lentRow = parse(ReturnModulesSchema, liveSection(NALATI, 'actors/return-scripts')).find(row => row.module === script.module && row.abi === 2);
const lent: readonly ReturnModuleRow[] = lentRow === undefined ? parseDecisionScripts([carriedQuestRows.program.script]) : [lentRow];
export function lendLiveKokpar(owner: Scope): void {
  ReturnProgram.lendModules(owner, modules, lent);
}
/** Nalati's Kokpar oval as authored (centre, radii and turn), written down by hand as the test's independent oracle. */
export const KOKPAR = { x: -61, z: 36, rx: 34, rz: 22, rot: 0.25 } as const;
export function kokparOval(t: number, k: number): {x:number;z:number} {
  const c=Math.cos(KOKPAR.rot),s=Math.sin(KOKPAR.rot),lx=Math.cos(t)*KOKPAR.rx*k,lz=Math.sin(t)*KOKPAR.rz*k;
  return {x:KOKPAR.x+lx*c+lz*s,z:KOKPAR.z-lx*s+lz*c};
}
