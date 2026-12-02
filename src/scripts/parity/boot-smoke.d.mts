import type { FloorGridPlan, FloorGridWitness } from '../frame-floor-grid.mjs';
import type { Browser, BrowserContext, Page } from 'playwright';
import type { BootFrameSample } from './black-frame.mjs';

/** Require both actual warm owners before the native title capture clock starts. */
export function titleCaptureReady(observation:{appState:string;titlePreparation:unknown},catalogueOnly?:boolean):boolean;
/** Wait through the owned preparation-title handoff without querying an ambiguous locator. */
export function titleViewVisible():boolean;

/** Preserve a static-preview error transport's original payload for CI diagnosis, including nonfatal lifecycle diagnostics. */
export function bootErrorReport(url: string, method: string, body: string | null): unknown;
/** Only nonfatal boot-after-hide/nav-navigate diagnostics following observed grid navigation are acknowledged. */
export function bootLifecycleDiagnostic(report: unknown, observedGridNavigation: boolean): boolean;
export function bootSlowDiagnostic(report: unknown): boolean;
/** Read the installed catalogue in the actual built title document. */
export function bootCatalogue(): { slug: string; status: string; legacy: boolean; shardSelect: boolean }[];
/** Public-policy admission observes a hydrated title, an unwaived public mode and a locked experimental card. */
export function publicPolicyAdmission(observation: { shard:string; appState:string; entered?:boolean; playerValid:boolean; fatal:string[]; frame:number; renderFrame:number }): { admitted:boolean; developer:boolean; locked:boolean; frame:number; renderFrame:number };
/** Complete selectable public, Developer and grid cases; frozen copies and explicit grid-only rows are excluded. */
export function bootCases(catalogue: readonly { slug: string; status: string; legacy: boolean; shardSelect?: boolean }[], group?: 'all' | 'public' | 'developer' | 'grid'): readonly (readonly ['standalone' | 'grid' | 'public-policy', string, boolean])[];

/** A page read that a navigation cut short, not a boot failure. */
export function navigationCut(error: unknown): boolean;
/** CHUNK-PARAM CP16 (J522): select a zone's card on Shard select by its title row's name; no address names it. */
export function pickZoneCard(page: Page, slug: string): Promise<void>;
/** A grid page standing in the zone's cell with play ready. */
export function gridStandsIn(grid: unknown, slug: string): boolean;

/** Plan the required real Signal road crossing from the running grid catalogue. */
export function bootSignalRoadPlan(state: unknown): FloorGridPlan;
/** Refuse missing Signal transitions, live residency or actual road frames. */
export function verifyBootSignalRoad(witness: FloorGridWitness): void;

/** Actual Brasscap border entry and checkpoint-backed departure, sharing Signal's original 90-second budget. */
export function bootCellRoadPlans(state: unknown): {entry: FloorGridPlan; exit: FloorGridPlan};
/** Read durable storage only; a retryable save-service fallback cannot satisfy this proof. */
export function bootCellCheckpoint(instance: string, raw?: string | null): {instance:string; mode:'exact'|'logical'; revision:number; integrity:number; snapshotCharacters:number; storageCharacters:number};
/** A world's document where this page keeps it: IndexedDB for a server's saves, localStorage for a page's. */
export function bootStoredSave(instance: string): Promise<string | null>;
/** Both real frame commits and the matching durable Brasscap namespace must be present. */
export function verifyBootCellRoad(result: {entry:FloorGridWitness;exit:FloorGridWitness;checkpoint:ReturnType<typeof bootCellCheckpoint>}):void;

/** Each case's own slot browser; the grid gets a fresh one after that slot's prior contexts are closed, preserving every case law. */
export function bootCaseBrowser<T>(pool: {browser:(slot:number)=>Promise<T>;release:(slot:number)=>Promise<void>}, mode:'standalone'|'grid'|'public-policy', slot?:number):Promise<T>;

/** BB2: how many boot cases run at once (`--jobs`, 1..8; 1 when absent). */
export function bootJobs(value: string|undefined): number;

/** Discover actual built-title rows through its normal document. */
export function discoverCatalogue(browser: Browser, base: string): Promise<{slug:string;status:string;legacy:boolean;shardSelect:boolean}[]>;

/** Failure-only small travel telemetry and observer ownership, without a full residency census. */
export function bootRoadCompletionState(): unknown;
/** Preserve the original error as cause and bound a failed-page diagnostic to 1000 ms. */
export function bootRoadFailure(read:()=>Promise<unknown>, primary:unknown):Promise<Error>;

/** Time a separate gameplay proof without spending the boot capture allowance. */
export function gameplayProbeTime(probe:()=>Promise<void>, now?:()=>number):Promise<number>;

export interface GameplayEvidence {
  allowSlowBootReport?: boolean;
  onEnter?: (page: Page) => Promise<void>;
  capture?: (page: Page, label: string, frames: BootFrameSample[]) => Promise<void>;
}

/** Run an actual built title through gameplay; reused by the cooked-store proof.
 * afterGameplay observes ten live frames before the independent native capture. */
export const LIVE_FRAME_GUARD_MS: 60000;
export function frameStall(guardMs:number):(frame:number,now:number)=>boolean;
export function untilLiveFrames(page:Page,faults:string[],from:number,count:number,label:string,guardMs?:number):Promise<void>;
export function bootCase(browser:Browser,base:string,mode:"standalone"|"grid"|"public-policy"|"arrival"|"alone",out:string,shard?:string,developer?:boolean,afterGameplay?:((page:Page)=>Promise<void>)|null,configureContext?:((context:BrowserContext)=>Promise<void>)|null,gameplayEvidence?:GameplayEvidence|null):Promise<{elapsedMs:number;frame:number;gameplayFrames?:{initial:number|null;final:number|null};faults:string[];fatal:string[]}>;

export function gameplayRenderer():{renderer:string;vendor:string;unmaskedRenderer:string|null;unmaskedVendor:string|null;version:string;lost:boolean};
/** What the boot cases read each poll: fatal text, gameplay readiness, the grid reveal and the app state. */
export function bootObservation(): {fatal: string[]; ready: boolean; revealing?: boolean; appState: string; entered?: boolean; playerValid: boolean; frame: number; renderFrame: number; shard: string; titlePreparation: unknown};
