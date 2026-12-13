import type {GroupGuestBindingsV2} from '@wildshard/engine/ai/GroupBrain';
import { ReturnProgramSchema } from '@wildshard/format/namedJsonContracts';
import { SCRIPT_LIMITS } from '@wildshard/format/scriptLimits';
import { decisionScriptContract, parseDecisionScripts, SCRIPT_REFERENCE_KINDS, type DecisionScriptRow } from '@wildshard/format/decisionScripts';
import type {V2ActionBinding} from '@wildshard/format/scriptActionsV2';
import type { Rng } from '@wildshard/format/seededRng';
import { emitFault } from '@wildshard/engine/core/faults';
import { SCRIPT_STRIKES, ScriptFaultError } from '@wildshard/engine/script/scriptFault';
import type { GroupStepV2 } from '@wildshard/engine/script/groupStepV2';
import type { PreparedScriptMemory } from '@wildshard/engine/script/moduleV2';
import type { Scope } from '@wildshard/engine/app/scope';
import type { SimHost } from '@wildshard/engine/sim';
import { terrainHeight } from '@wildshard/engine/world/terrainHeight';
import * as v from 'valibot';
import { ReturnModulesSchema, type ReturnModuleRow, admitScriptContract } from '@wildshard/format/scriptContract';
import { loanedSha256, sha256 } from '../shard/moduleHash';
import { isJsonData } from '@wildshard/format/json';
import { checkReturnProjectionV2Rows } from '@wildshard/format/returnProjectionV2';
import { ReturnProjectionV2,type PreparedProjectionV2,type ProjectionRequestV2 } from './returnProjectionV2';
import type {ShardFolder} from '../shardfile/shardFolder';
import { outputDescriptor } from '../shardfile/outputDescriptor';

type RawReturnRow = ReturnModuleRow;
interface ReturnOwnerBook {
  /** `open`: stood by a frame alone (`framed`), so the first full declaration of the same frame claims it. */
  readonly instances: Map<string,{declaration:string;program:ReturnProgram;open?:true}>;
  readonly memories: Map<string,{declaration:string;memory:PreparedScriptMemory}>;
  readonly preflights: Map<string,string>;
  loan?: {readonly assets:ReadonlyMap<string,Uint8Array>;readonly rows:ReadonlyMap<string,RawReturnRow>};
}
// One book, including loans and instances, retired by its original scope.
const scoped = new Map<Scope,ReturnOwnerBook>();
function ownerBook(owner:Scope):ReturnOwnerBook {
  if(owner.disposed||owner.disposing)throw new Error('Return owner disposed');
  const previous=scoped.get(owner);if(previous!==undefined)return previous;
  const book:ReturnOwnerBook={instances:new Map(),memories:new Map(),preflights:new Map()};scoped.set(owner,book);
  owner.onDispose(()=>{book.instances.clear();book.memories.clear();book.preflights.clear();delete book.loan;scoped.delete(owner);});
  return book;
}
function rawModule(owner:Scope|undefined,row:ReturnType<typeof readProgram>):Uint8Array|undefined {
  const artifact=row.v2?.artifact;
  if(row.v2?.bytes!==''||artifact===undefined)return undefined;
  if(owner===undefined||owner.disposed||owner.disposing)throw new Error('Raw return module requires a living owner');
  let lender:Scope|undefined,book:ReturnOwnerBook|undefined;
  for(const [scope,candidate]of scoped)if(candidate.loan!==undefined&&owner.belongsTo(scope)
    &&!scope.disposed&&!scope.disposing&&(lender===undefined||scope.belongsTo(lender))){lender=scope;book=candidate;}
  const loan=book?.loan,contract=loan?.rows.get(artifact.hash);
  if(loan===undefined||contract===undefined)throw new Error('Missing admitted raw return module loan');
  if(contract.abi!==2||contract.pages!==artifact.pages||contract.ioBytes!==artifact.ioBytes)throw new Error('Raw return module contract mismatch');
  const bytes:unknown=Map.prototype.get.call(loan.assets,artifact.hash);
  // T10: the loan's immutable bytes are verified once per byte source (loanedSha256), not again in every admission path
  if(!(bytes instanceof Uint8Array)||loanedSha256(bytes)!==artifact.hash)throw new Error('Raw return module hash mismatch');
  return bytes;
}

/** admitted programs by their frozen declaration (T10: every herd and pack of an entry to one zone admitted the same declaration
 *  again, ~10 ms a group at phone 4x, before its owner's instance memo returned the shared program). A frozen input cannot
 *  change, so its admission is reused; anything else is admitted on every call. */
const admittedPrograms = new WeakMap<object, ReturnType<typeof admitProgram>>();
/** Detach the closed descriptor before consulting a scope's admitted modules.
 * A declared v2 projection never falls back to legacy bytes on refusal. */
function readProgram(input: unknown): ReturnType<typeof admitProgram> {
  if (typeof input !== 'object' || input === null || !Object.isFrozen(input)) return admitProgram(input);
  const known = admittedPrograms.get(input); if (known !== undefined) return known;
  const row = admitProgram(input); admittedPrograms.set(input, row); return row;
}
function admitProgram(input: unknown): Omit<v.InferOutput<typeof ReturnProgramSchema>,'script'> & { script: DecisionScriptRow } {
  if (!isJsonData(input)) throw new Error('Return program requires JSON data');
  const row = v.parse(ReturnProgramSchema,input),script = parseDecisionScripts([row.script])[0];
  if (script === undefined) throw new Error('Missing return script');
  if (row.v2 !== undefined) {
    const v2 = row.v2;
    checkReturnProjectionV2Rows(v2);
    // A v2 candidate carries its row's params as literals (sharddev compileReturnProjectionV2), so params stay the
    // declaration's and never reach the project frame.
    if (script.reads.some(read => read !== 'field' && read !== 'random' && read !== 'radial' && !(read === 'groundHeight' && v2.queries !== undefined))
      || (['fields','signals','channels'] as const).some(kind => JSON.stringify([...Object.values(script[kind]).sort(),...(v2.additional?.[kind]??[])]) !== JSON.stringify(v2[kind]))) throw new Error('Mismatched return projection declaration');
  }
  return {...row,script};
}

function admitReturn(row: ReturnType<typeof readProgram>, owner?: Scope): void {
  if (row.script.state.length > 0 || row.script.tick !== null
    || row.script.timers.length > 0 || row.script.on.length !== 1 || row.script.on[0] !== 'signal'
    || row.script.commands.some(command => command !== 'channel')
    || row.script.reads.some(read => !['field', 'random', 'groundHeight', 'radial'].includes(read))) throw new Error('Invalid return projection');
  // WASM-HOST H13 (W5): ABI 1 was deleted. A program runs its v2 candidate; its v1 `bytes` are never admitted or run.
  if (row.v2 === undefined) throw new Error(`Return program ${row.script.id} has no v2 candidate: ABI 1 return programs were deleted`);
  // a witness-free program's script (sdk 0.9.19) names its v2 module; a 2.0 script that names another is refused
  if (row.script.abi === '2.0' && row.script.module !== `blobs/wasm/${row.v2.artifact.hash}.wasm`) throw new Error('A 2.0 return script must name its v2 module and carry no witness');
  if (owner?.disposed === true || owner?.disposing === true) throw new Error('Return owner disposed');
}
/** A declaration's frame: its module and v2 names, all a projection instance is made of. */
const frameOf = (declaration: string): string => JSON.stringify((JSON.parse(declaration) as { readonly v2?: unknown }).v2);
/** HA18: the declaration a scope holds for a module. An instance a frame alone stood is claimed by the first full
 *  declaration of the same frame. */
function heldDeclaration(book: ReturnOwnerBook, key: string, declaration: string): string | undefined {
  const instance = book.instances.get(key);
  if (instance?.open === true && frameOf(instance.declaration) === frameOf(declaration)) { instance.declaration = declaration; delete instance.open; }
  return book.preflights.get(key) ?? instance?.declaration ?? book.memories.get(key)?.declaration;
}
function returnIdentity(row: ReturnType<typeof readProgram>) {
  const script = row.script;
  // Alias identity follows sorted names; property order is immaterial.
  const named = Object.fromEntries([...SCRIPT_REFERENCE_KINDS, 'params' as const].map(key =>
    [key, Object.fromEntries(Object.entries(script[key] ?? {}).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))]));
  return {key: row.v2 === undefined ? `1:${script.module}` : `2:${row.v2.artifact.hash}`,
    declaration: JSON.stringify({script: decisionScriptContract({...script, ...named}), bytes: row.bytes, ...(row.v2 === undefined ? {} : {v2: row.v2})})};
}

/** Event-only, stateless projections; only explicit v2 rows select ws_project.
 * The caller retains its queue, phase and
 * continuation; the guest can read numeric observations and publish channels.
 * There is no scheduler, actor mutation, timer or private persistent state. */
/** module bytes already hashed and admitted for their declaration row, keyed by the byte array itself (G639: one zone's
 *  entry lent the same modules to its entry scope and then its level, hashing and admitting each twice in one 183 ms
 *  frame); a replaced array is verified again, and every program hashes and admits its bytes again when it is built */
const lentBytes = new WeakMap<Uint8Array, string>();
function rawAdmission(row:ReturnModuleRow) {
  if(row.abi!==2)throw new Error('ABI 1 return modules were deleted');
  return {abi:2 as const,lane:row.lane,pages:row.pages,ioBytes:row.ioBytes,compilerRevision:row.compilerRevision,admissionRevision:row.admissionRevision};
}
/** WASM-HOST H13: an ABI 1 return module row is a v1 witness the engine no longer admits or lends. */
const modern=(row:ReturnModuleRow):boolean=>row.abi===2;
/** Row ids and projection bindings belong to consumers. The loan covers byte admission. */
function incompatibleRawField(previous:ReturnModuleRow,row:ReturnModuleRow):string|undefined {
  const expected:Readonly<Record<string,string|number>>={side:row.side,...rawAdmission(row)};
  return Object.entries({side:previous.side,...rawAdmission(previous)})
    .find(([field,value])=>expected[field]!==value)?.[0];
}
/** Hash and contract-admit one raw module's bytes for its declaration, once per bytes and declaration. */
function admitRawModule(bytes:Uint8Array,hash:string,row:ReturnModuleRow):void {
  const contract=rawAdmission(row),declared=`${hash}:${JSON.stringify(contract)}`;
  if(lentBytes.get(bytes)===declared)return;
  if(sha256(bytes)!==hash)throw new Error('Raw return module hash mismatch');
  admitScriptContract(bytes,contract);lentBytes.set(bytes,declared);
}
export class ReturnProgram {
  /** The same frozen admitted rows, for a native binding over this owner. */
  readonly declaration:ReturnType<typeof readProgram>;
  private readonly signalNames:readonly string[];
  readonly prepareWorld: (signal:string,observations:Readonly<Record<string,number>>,bindings:ReadonlyMap<number,V2ActionBinding>,candidates?:readonly Readonly<Record<string,number>>[],random?:Rng)=>PreparedProjectionV2;
  readonly prepare: NonNullable<NumericProjection['prepare']>;
  /** The same immutable admitted descriptor used by this selected instance. */
  readonly groupBindings?:GroupGuestBindingsV2;
  readonly prepareGroup?:NonNullable<NumericProjection['prepareGroup']>;
  /** H13 (R1-17): independent requests answered in one call per declared batch, beside prepareGroup; a row without a batch
   * has none, and its callers project one request at a time. */
  readonly prepareBatch?:(requests:readonly ProjectionRequestV2[])=>Readonly<Record<string,number>>[];
  private readonly owner: Scope | undefined;
  /** H24 (M10): this module's content address, and its refusals: three disable it, and a disabled one is refused without its guest. */
  readonly identity: string;
  private failures = 0;
  private refusal: unknown;
  private readonly projection: ReturnProjectionV2;
  private constructor(row: ReturnType<typeof readProgram>, floor: (x: number, z: number) => number,owner?: Scope,raw?:Uint8Array,prepared?:PreparedScriptMemory) {
    this.owner = owner;this.identity = returnIdentity(row).key;
    const freeze=(value:unknown):void=>{if(typeof value!=='object'||value===null||Object.isFrozen(value))return;for(const child of Object.values(value))freeze(child);Object.freeze(value);};
    freeze(row);this.declaration=row;
    admitReturn(row, owner);
    const v2 = row.v2; if (v2 === undefined) throw new Error('Missing return v2 candidate');
    this.signalNames=v2.signals;
    const projection = this.projection = new ReturnProjectionV2(v2,owner,raw,prepared,floor);
    this.prepare = (signal,observations,random,candidates)=>this.guard(()=>projection.prepare(signal,observations,random,candidates??[]));
    if(projection.groupBindings!==undefined)this.groupBindings=projection.groupBindings;
    if(v2.groups!==undefined&&owner!==undefined)this.prepareGroup=input=>this.guard(()=>projection.prepareGroup(input));
    if(v2.batch!==undefined)this.prepareBatch=requests=>this.guard(()=>projection.batch(requests));
    this.prepareWorld=(signal,observations,bindings,candidates,random)=>this.guard(()=>projection.prepare(signal,observations,random,candidates??[],bindings));
  }
  /** `byFrame`: the caller's row is its frame alone (`framed`), so a declaration of the same frame is the same. */
  private static owned(owner: Scope, input: unknown, floor: (x: number, z: number) => number, byFrame = false): ReturnProgram {
    if (owner.disposed || owner.disposing) throw new Error('Return owner disposed');
    const row = readProgram(input);
    const {key, declaration} = returnIdentity(row), book = ownerBook(owner), modules = book.instances;
    const same = (held: string): boolean => held === declaration || byFrame && frameOf(held) === frameOf(declaration);
    if (!byFrame) heldDeclaration(book, key, declaration);
    const checked = book.preflights.get(key);
    if (checked !== undefined && !same(checked)) throw new Error('Shared return declaration changed');
    const raw=rawModule(owner,row);
    const previous = modules.get(key);
    if (previous !== undefined) {
      if (!same(previous.declaration)) throw new Error('Shared return declaration changed');
      if (byFrame) admitReturn(row, owner);
      return previous.program;
    }
    const prepared = book.memories.get(key);
    if (prepared !== undefined && !same(prepared.declaration)) throw new Error('Shared return declaration changed');
    book.memories.delete(key);
    // Admission already detached and checked this descriptor. Each new owner still
    // receives its own frozen snapshot; admitting that snapshot a second time
    // repeated the JSON/schema walks for every first pack and herd.
    const program = owner.run(() => new ReturnProgram(structuredClone(row), floor,owner,raw,prepared?.memory));
    // a frame alone leaves the module open to a full declaration of it, unless a preflight or memory already declared it
    const held = checked ?? prepared?.declaration;
    modules.set(key, byFrame ? held === undefined ? { declaration, program, open: true } : { declaration: held, program } : { declaration, program });
    return program;
  }
  /** Prepare only a declared consumer, in its actual scope. The original
   * cache consumes this fresh memory once when that consumer constructs. */
  static prepareMemory(input: unknown, owner: Scope): boolean {
    const row = readProgram(input), book = ownerBook(owner), {key, declaration} = returnIdentity(row);
    heldDeclaration(book, key, declaration);
    const checked = book.preflights.get(key);
    if (checked !== undefined && checked !== declaration) throw new Error('Shared return declaration changed');
    admitReturn(row, owner);
    if (row.v2 === undefined) return false;
    const raw = rawModule(owner, row);
    const previous = book.instances.get(key) ?? book.memories.get(key);
    if (previous !== undefined) {
      if (previous.declaration !== declaration) throw new Error('Shared return declaration changed');
      return false;
    }
    const memory = ReturnProjectionV2.prepareMemory(row.v2, owner, raw);
    book.memories.set(key, {declaration, memory});
    return true;
  }
  /** Admit the real module and shared declaration without executing a request.
   * Temporary callers dispose their scope; no game/body phase or RNG is lent. */
  static preflight(input: unknown, owner: Scope): void {
    const row = readProgram(input), book = ownerBook(owner), {key, declaration} = returnIdentity(row);
    const previous = heldDeclaration(book, key, declaration);
    if (previous !== undefined && previous !== declaration) throw new Error('Shared return declaration changed');
    const keys = new Set([...book.preflights.keys(), ...book.instances.keys(), ...book.memories.keys(), key]);
    if (keys.size > SCRIPT_LIMITS.instances) throw new Error('Return preflight exceeds the native instance limit');
    admitReturn(row, owner);
    const raw = rawModule(owner, row);
    if (row.v2 !== undefined && previous === undefined) {
      const memory = ReturnProjectionV2.prepareMemory(row.v2, owner, raw);
      book.memories.set(key, {declaration, memory});
    }
    book.preflights.set(key, declaration);
  }
  /** Read selected modules and their direct declared dependencies into the
   * original asset map. Witness sidecars are data, never executable admissions. */
  static async prepareModules(product:ShardFolder,assets:ReadonlyMap<string,Uint8Array>,rows:readonly ReturnModuleRow[]):Promise<void> {
    if(!(assets instanceof Map))throw new Error('Return modules require the original asset map');
    const files=outputDescriptor(product.shardfile)?.index.files;
    for(const row of rows){
      const hash=row.module.slice('blobs/wasm/'.length,-'.wasm'.length);
      const root=files?.find(file=>file.kind==='wasm'&&file.hash===hash);
      if(!modern(row))continue;
      if(root?.name===undefined)throw new Error('Return module needs its admitted logical file');
      for(const key of [hash,...root.dependencies]){
        if(Map.prototype.has.call(assets,key))continue;
        const file=files?.find(candidate=>candidate.hash===key);
        if(file?.name===undefined)throw new Error('Return dependency needs its admitted logical file');
        Map.prototype.set.call(assets,key,await product.file(file.name));
      }
    }
  }
  /** Admit each declared module's bytes (hash and script contract) a `pause` apart, so a later `lendModules` finds them
   *  admitted: in one task they were ~106 ms of a cold crossing's world step into one zone at phone 4x. */
  static async admitModules(assets:ReadonlyMap<string,Uint8Array>,input:readonly ReturnModuleRow[],pause:()=>Promise<void>):Promise<void> {
    for(const row of v.parse(ReturnModulesSchema,input)){
      if(!modern(row))continue;
      const hash=row.module.slice('blobs/wasm/'.length,-'.wasm'.length),bytes:unknown=Map.prototype.get.call(assets,hash);
      if(!(bytes instanceof Uint8Array))continue;
      admitRawModule(bytes,hash,row);await pause();
    }
  }
  /** Lend the original admitted asset map to its actual runtime scope. Child
   * scopes borrow it; unrelated scopes cannot. Compatible module loans share
   * one inventory per scope. Each consumer still admits its own declaration. */
  static lendModules(owner:Scope,assets:ReadonlyMap<string,Uint8Array>,input:readonly ReturnModuleRow[]):void {
    if(!(assets instanceof Map))throw new Error('Return modules require the original asset map');
    const rows=v.parse(ReturnModulesSchema,input),loan=scoped.get(owner)?.loan;
    if(loan!==undefined&&loan.assets!==assets)throw new Error('Raw return module loan changed asset maps in the same scope');
    const selected=new Map(loan?.rows);
    for(const row of rows){
      if(!modern(row))continue;
      const hash=row.module.slice('blobs/wasm/'.length,-'.wasm'.length),previous=selected.get(hash);
      if(previous!==undefined){
        const field=incompatibleRawField(previous,row);
        if(field!==undefined)throw new Error(`Conflicting raw return module contracts for ${row.module}: rows ${previous.id} and ${row.id} disagree on ${field}`);
      }
      const bytes:unknown=Map.prototype.get.call(assets,hash);
      if(!(bytes instanceof Uint8Array))throw new Error('Raw return module hash mismatch');
      admitRawModule(bytes,hash,row);
      if(previous===undefined)selected.set(hash,row);
    }
    if(selected.size>SCRIPT_LIMITS.instances)throw new Error('Raw return module loan exceeds the native instance limit');
    ownerBook(owner).loan={assets,rows:selected};
  }
  /** Detached declared names for resource preflight before allocating a module. */
  static projectionBindings(input:unknown):{readonly script:Pick<DecisionScriptRow,'fields'|'signals'|'channels'>} { const row=readProgram(input);return {script:row.v2===undefined?row.script:{fields:Object.fromEntries(row.v2.fields.map(name=>[name,name])),signals:Object.fromEntries(row.v2.signals.map(name=>[name,name])),channels:Object.fromEntries(row.v2.channels.map(name=>[name,name]))}}; }
  /** Built-in terrain owners share one admitted instance per module and scope. */
  static native(host: SimHost, input: unknown): ReturnProgram { return ReturnProgram.owned(host.scope, input, (x, z) => host.groundHeightAt(x, z)); }
  /** HA18: a program row stood from its frame alone (a brain's, `brainProgramRow`): it joins the module's one instance in
   *  this scope when that instance's frame (module and v2 names) is the same, whatever its id, aliases or params, and
   *  stands it when none is there; a different frame is refused. */
  static framed(host: SimHost, input: unknown): ReturnProgram { return ReturnProgram.owned(host.scope, input, (x, z) => host.groundHeightAt(x, z), true); }
  static page(input: unknown, owner?: Scope): ReturnProgram { return owner === undefined ? new ReturnProgram(readProgram(input), terrainHeight) : ReturnProgram.owned(owner, input, terrainHeight); }

  private validateOwner():void {
    if(this.owner?.disposed===true||this.owner?.disposing===true)throw new Error('Return owner disposed');
  }

  /** Resolve only the admitted signal table for a same-call native barrier. */
  signalName(id:number):string{const name=Number.isInteger(id)?this.signalNames[id-1]:undefined;if(name===undefined)throw new Error('Unknown return signal');return name;}

  /** H24: refusals so far, and whether three have disabled this module. */
  get strikes(): number { return this.failures; }
  get disabled(): boolean { return this.failures >= SCRIPT_STRIKES; }
  /** H24 (W2): the memory this module runs in. */
  get memory(): WebAssembly.Memory { const memory = this.projection.memory;if (memory === undefined) throw new Error('Missing return transport');return memory; }
  /** H24 (M10): one request of this module, its refusal counted as a strike and thrown as the module's (`ScriptFaultError`), so
   *  the host that asked can skip it and play on; a disabled module is refused before anything runs. */
  private guard<T>(run: () => T): T {
    if (this.failures >= SCRIPT_STRIKES) throw new ScriptFaultError(this.identity, this.failures, false, this.refusal);
    try { return run(); } catch (error) {
      this.validateOwner();
      this.refusal = error; this.failures++;
      throw new ScriptFaultError(this.identity, this.failures, this.failures === SCRIPT_STRIKES, error);
    }
  }
  /** H24b: a channel this caller cannot go on without. One the module never wrote is its refusal, a strike like any other
   *  (`ScriptFaultError`), so a caller never throws a plain error over what its module left out; a disabled module is refused. */
  need(values: Readonly<Record<string, number>>, channel: string): number {
    const value = values[channel];
    if (value !== undefined && Number.isFinite(value)) return value;
    return this.guard(() => { throw new Error(`Missing return channel ${channel}`); });
  }
  /** A request is atomic with its borrowed stream. Refusals publish no channel
   * and restore the stream, including traps after one or more terrain retries. */
  project(signal: string, observations: Readonly<Record<string, number>>, random?: Rng, candidates: readonly Readonly<Record<string, number>>[] = []): Readonly<Record<string, number>> {
    this.validateOwner();
    const result = this.prepare(signal,observations,random,candidates);this.guard(() => { result.accept(); });return result.values;
  }

}

/** Ten-Hz motion observation with a reused frame. The guest owns velocity caps
 * and smoothing; renderer frames borrow the last projected scalar. */
export class ProjectedMotionSample {
  private initialized = false;
  private readonly frame = { dt: 0, x: 0, z: 0, px: 0, pz: 0, speed: 0 };
  private readonly program: ReturnProgram;
  private readonly signal: string;
  constructor(program: ReturnProgram, signal: string) { this.program = program; this.signal = signal; }
  update(dt: number, x: number, z: number): number {
    const frame = this.frame;
    if (!this.initialized) { frame.px = x; frame.pz = z; this.initialized = true; }
    frame.dt += dt; frame.x = x; frame.z = z;
    if (frame.dt + 1e-9 >= .1) {
      frame.speed = this.program.project(this.signal, frame)['speed'] ?? frame.speed;
      frame.px = x; frame.pz = z; frame.dt = 0;
    }
    return frame.speed;
  }
}


/** Numeric projections retain the existing caller's decision slots. A v2
 * transport prepares its RNG candidate until retained columns also validate. */
export interface NumericProjection {
  readonly prepareGroup?:(input:Parameters<GroupStepV2['prepare']>[0])=>ReturnType<GroupStepV2['prepare']>;
  readonly project:(signal:string,observations:Readonly<Record<string,number>>,random?:Rng,candidates?:readonly Readonly<Record<string,number>>[])=>Readonly<Record<string,number>>;
  readonly prepareWorld?: (signal:string,observations:Readonly<Record<string,number>>,bindings:ReadonlyMap<number,V2ActionBinding>,candidates?:readonly Readonly<Record<string,number>>[],random?:Rng)=>PreparedProjectionV2;
  readonly prepare?:(signal:string,observations:Readonly<Record<string,number>>,random?:Rng,candidates?:readonly Readonly<Record<string,number>>[])=>{
    readonly values:Readonly<Record<string,number>>;readonly accept:()=>void;
  };
}

/** HA18 (lane titan-11): the law of a projected state nobody asks: a page that follows a server's fight, or a brain's
 *  fight whose module carries no projections (its fight names no attack program). Its state is set from what the page
 *  hears or the brain decides; asking it is a bug. */
export const UNASKED_PROJECTION: NumericProjection = {
  project: signal => { throw new Error(`No law answers ${signal}: this projection follows, it decides nothing`); },
};

/** Native continuation for admitted numeric projections. The guest owns rules;
 * rows name retained channels and event aliases. Both live arena clocks and
 * practice courses use the same state owner and optional ten-Hz sampling. */
interface ProjectedStateRows<S extends Record<string,number>> {
  readonly initial:S; readonly parameters?:Readonly<Record<string,number>>;
  readonly retain?:Readonly<Record<string,string>>; readonly outputs?:readonly string[];
  readonly signals?:Readonly<Record<string,string>>; readonly signal?:string;
  /** Required numeric outputs retained only at their original event slot. */
  readonly retainEvents?:Readonly<Record<string,Readonly<Record<string,string>>>>;
  /** Complete required bank for one event, checked before RNG or state accepts. */
  readonly outputsEvents?:Readonly<Record<string,readonly string[]>>;
}
/** A projected state's continuation as data: every retained slot and the step clock (CI12 native checkpoints). */
export interface ProjectedSnapshot { readonly state: Readonly<Record<string,number>>; readonly elapsed: number }
export class ProjectedState<S extends Record<string,number> = Record<string,number>> {
  readonly state:S;
  private elapsed=0;
  private reportedStep=false;
  private readonly retain:Readonly<Record<string,string>>;
  /** Call with the declared program before module allocation when admitting a
   * resource owner. Construction repeats the structural checks for direct use. */
  static preflight(row:ProjectedStateRows<Record<string,number>>,program?:{readonly script:Pick<DecisionScriptRow,'signals'|'channels'>}):void {
    const retain=row.retain??Object.fromEntries(Object.keys(row.initial).map(key=>[key,key]));
    const channels=program===undefined?null:new Set(Object.values(program.script.channels));
    const signals=program===undefined?null:new Set(Object.values(program.script.signals));
    if(signals!==null&&[...Object.values(row.signals??{}),...(row.signal===undefined?[]:[row.signals===undefined?row.signal:row.signals[row.signal]])].some(signal=>signal===undefined||!signals.has(signal)))throw new Error('Missing projection event');
    if(channels!==null&&row.outputs?.some(channel=>!channels.has(channel))===true)throw new Error('Missing projection channel');
    for(const [event,outputs]of Object.entries(row.outputsEvents??{})){
      const signal=row.signals===undefined?event:row.signals[event];
      if(signal===undefined||signals!==null&&!signals.has(signal))throw new Error('Missing projection event');
      if(channels!==null&&outputs.some(channel=>!channels.has(channel)))throw new Error('Missing projection channel');
    }
    for(const [event,map]of Object.entries(row.retainEvents??{})){
      const signal=row.signals===undefined?event:row.signals[event];
      if(signal===undefined||signals!==null&&!signals.has(signal))throw new Error('Missing projection event');
      const merged={...retain,...map},targets=Object.values(merged);
      if(Object.entries(map).some(([channel,slot])=>Object.hasOwn(retain,channel)&&retain[channel]!==slot)
        ||new Set(targets).size!==targets.length)throw new Error('Conflicting projection retention');
    }
    for(const map of [retain,...Object.values(row.retainEvents??{})])for(const [channel,slot]of Object.entries(map)){
      if(!Object.hasOwn(row.initial,slot))throw new Error('Missing projection state slot');
      if(channels!==null&&!channels.has(channel))throw new Error('Missing projection channel');
    }
    if(Object.values(row.initial).some(value=>!Number.isFinite(value)))throw new Error('Invalid projection state');
  }
  private readonly row:ProjectedStateRows<S>;
  private readonly program:NumericProjection;
  constructor(row:ProjectedStateRows<S>,program:NumericProjection) {
    this.row=row;this.program=program;
    ProjectedState.preflight(row);this.state={...row.initial};this.retain=row.retain??Object.fromEntries(Object.keys(row.initial).map(key=>[key,key]));
  }
  value(key:string):number {const value=this.state[key];if(value===undefined)throw new Error('Unknown projection state slot');return value;}
  /** CI12: the whole continuation as data (its state and its step clock), for a native checkpoint */
  snapshot():ProjectedSnapshot {return {state:{...this.state},elapsed:this.elapsed};}
  /** Continue from `saved` (a snapshot of a state of this row): the same state and step clock. */
  restore(saved:ProjectedSnapshot):void {
    if(!Number.isFinite(saved.elapsed)||saved.elapsed<0||Object.keys(saved.state).length!==Object.keys(this.row.initial).length)throw new Error('Invalid projection snapshot');
    this.set(saved.state);this.elapsed=saved.elapsed;
  }
  set(values:Readonly<Record<string,number>>):void {
    if(Object.entries(values).some(([key,value])=>!Object.hasOwn(this.row.initial,key)||!Number.isFinite(value)))throw new Error('Invalid projection state');
    Object.assign(this.state,values);
  }
  reset(values:Readonly<Record<string,number>>={}):void {this.elapsed=0;Object.assign(this.state,this.row.initial);this.set(values);}
  /** Reset retained slots, then let the guest interpret reset observations. */
  restart(frame:Readonly<Record<string,number>>={}):Readonly<Record<string,number>> {this.reset();return this.event('reset',frame);}
  event(event:string,frame:Readonly<Record<string,number>>={},random?:Rng,candidates:readonly Readonly<Record<string,number>>[]=[]):Readonly<Record<string,number>> {
    const signal=this.row.signals===undefined?event:this.row.signals[event];if(signal===undefined)throw new Error('Missing projection event');
    const input={...this.row.parameters,...this.state,...frame},prepared=this.program.prepare?.(signal,input,random,candidates);
    const out=prepared?.values??this.program.project(signal,input,random,candidates),next:Record<string,number>={...this.state},eventRetain=this.row.retainEvents?.[event];
    if(this.row.outputs?.some(key=>!Number.isFinite(out[key]))===true
      ||this.row.outputsEvents?.[event]?.some(key=>!Number.isFinite(out[key]))===true
      ||Object.keys(eventRetain??{}).some(key=>!Number.isFinite(out[key])))throw new Error('Missing required projection output');
    for(const [channel,slot]of Object.entries({...this.retain,...eventRetain})){const value=out[channel];if(value!==undefined)next[slot]=value;}
    if(Object.entries(next).some(([key,value])=>!Object.hasOwn(this.row.initial,key)||!Number.isFinite(value)))throw new Error('Invalid projection state');
    prepared?.accept();this.set(next);return out;
  }
  project(frame:Readonly<Record<string,number>>,random?:Rng,candidates:readonly Readonly<Record<string,number>>[]=[]):Readonly<Record<string,number>> {
    if(this.row.signal===undefined)throw new Error('Missing projection signal');return this.event(this.row.signal,frame,random,candidates);
  }
  private skipStep(error:unknown):{dt:number;values:Readonly<Record<string,number>>} {
    if(!this.reportedStep){this.reportedStep=true;emitFault({system:'projection.step',error,verdict:'retry'});}
    return {dt:0,values:{}};
  }
  /** At most one decision each 100 ms; rejected samples retain their clock,
   * state and random continuation, skip this entity and retry on a later frame. */
  step(dt:number,frame:Readonly<Record<string,number>>,random?:Rng):{dt:number;values:Readonly<Record<string,number>>} {
    if(!Number.isFinite(dt)||dt<0||!Number.isFinite(this.elapsed+dt))return this.skipStep(new RangeError('Invalid projection frame delta'));
    this.elapsed+=dt;if(this.elapsed+1e-9<.1)return {dt:0,values:{}};
    const step=this.elapsed,before=random?.snapshot();
    try {const values=this.event('step',{...frame,dt:step},random);this.elapsed=0;return {dt:step,values};}
    catch(error){if(before!==undefined)random?.restore(before);return this.skipStep(error);}
  }
}
