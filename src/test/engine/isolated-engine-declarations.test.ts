// One process for the layer's consumer-program proofs (VITEST-BENCH VB10): each original file is a describe
// block, each test body is unchanged, and every consumer program now reuses one parse of the shared sources.
// Split in two (lane int-polish, 0.118): one file ran 10 s locally, over the J295 line (x5 on CI); each half still
// shares one parse across its own describes. The other half: isolated-engine-declarations-o-w.test.ts.
// oxlint-disable-next-line import/no-nodejs-modules -- Verify source-owned export capture order without a browser.
import {runInNewContext} from 'node:vm';
// oxlint-disable-next-line import/no-nodejs-modules -- Inspect defining declarations without generated products.
import {readFileSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Resolve an unwritten schema consumer.
import {resolve} from 'node:path';
import ts from '@typescript/typescript6';
import {describe,expect,test} from 'vitest';
import {consumerDiagnostics} from './declarationConsumer';

describe('isolated-engine-boot-trace-declarations',()=>{
for(const name of ["client/boot/bootTrace"])test(`${name} emits isolated declarations`,()=>{
 const emitted=ts.transpileDeclaration(readFileSync(`src/${name.replace(/^(client|shared|server|cook)\/(?!game\/)/u, '$1/engine/')}.ts`,'utf8'),{fileName:`${name}.ts`,reportDiagnostics:true,compilerOptions:{isolatedDeclarations:true,strict:true,exactOptionalPropertyTypes:true}});
 expect(emitted.diagnostics).toEqual([]);
 expect(emitted.outputText.length).toBeLessThan(100_000);
});

test('trace aliases retain complete existing callable signatures',()=>{
 const consumer=resolve('src/test/engine/t4-isolated-engine-boot-trace-declarations-consumer.ts');
 let source="import {bootTraceActive,previousBootLevel,flushBootReports,recordBootCheckpoint,startBoot,recordGpuRecovery} from '../../client/engine/boot/bootTrace';\nexport const active:boolean=bootTraceActive(); export const level:string=previousBootLevel();\nexport const flushed:Promise<void>=flushBootReports();\nrecordBootCheckpoint('unit',{count:1,ready:true,name:'unit'});\nrecordBootCheckpoint('unit'); startBoot({id:'unit',name:'unit'}); recordGpuRecovery('unit');\n";
 const options:ts.CompilerOptions={strict:true,exactOptionalPropertyTypes:true,noUncheckedIndexedAccess:true,
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  types:[],skipLibCheck:true,noEmit:true};
 const diagnostics=():readonly ts.Diagnostic[]=>consumerDiagnostics(consumer,source,options);
 expect(diagnostics()).toEqual([]);
 source+="recordBootCheckpoint(0);\nrecordBootCheckpoint('unit',{count:[]});\nstartBoot({id:0,name:'unit'});\nrecordGpuRecovery(false);\nexport const wrong:number=previousBootLevel();\nexport const missing=bootTraceActive.undeclared;\n";
 const refused=diagnostics().map(diagnostic=>diagnostic.code);
 expect(refused.filter(code=>code===2322)).toHaveLength(3);
 expect(refused.filter(code=>code===2339)).toHaveLength(1);
 expect(refused.filter(code=>code===2345)).toHaveLength(2);
 expect(refused).toHaveLength(6);
});

test('page aliases capture each original function once in order',()=>{
 const names=["bootTraceActive","previousBootLevel","flushBootReports","inspectPreviousBoot","previousBootLine","bootDiagnostic","bootDiagnosticJson","recordBootProgress","recordBootCheckpoint","bootMemorySamples","startBoot","markBootPlanned","markBootHandledError","markBootContextLost","beginExploreEntry","endExploreEntry","exploreEntryPending","recordExploreFrame","recordGpuRecovery"];
 const path='src/client/engine/boot/bootTrace.ts',source=ts.createSourceFile(path,readFileSync(path,'utf8'),ts.ScriptTarget.Latest,true);
 const readsPage=(node:ts.Node):boolean=>
  (ts.isIdentifier(node)&&node.text==='page')||(ts.forEachChild(node,readsPage)??false);
 const rows=source.statements.filter(ts.isVariableStatement).filter(node=>
  node.modifiers?.some(modifier=>modifier.kind===ts.SyntaxKind.ExportKeyword)&&readsPage(node.declarationList));
 expect(rows.flatMap(node=>node.declarationList.declarations.map(row=>row.name.getText(source)))).toEqual(names);
 const printer=ts.createPrinter(),scripts:string[]=[];
 for(const row of rows){
  expect(row.declarationList.declarations).toHaveLength(1);
  const declaration=row.declarationList.declarations[0];
  if(declaration===undefined)throw new Error('Missing trace binding');
  expect(declaration.initializer?.getText(source)).toBe(`page.${declaration.name.getText(source)}`);
  scripts.push(printer.printNode(ts.EmitHint.Unspecified,row,source));
 }
 const page:Record<string,unknown>={},reads:string[]=[],values=new Map<string,()=>string>();
 for(const name of names){const value=():string=>name;values.set(name,value);Object.defineProperty(page,name,{get(this:object){expect(this).toBe(page);reads.push(name);return value;}});}
 const emitted=ts.transpileModule(scripts.join('\n'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText.replaceAll('export ','');
 const raw:unknown=runInNewContext(`${emitted}\n[${names.join(',')}]`,{page});
 if(!Array.isArray(raw))throw new Error('Trace bindings did not return an array');
 const captured:readonly unknown[]=raw;
 expect(reads).toEqual(names); expect(captured).toHaveLength(names.length);
 for(const[index,name]of names.entries()){expect(typeof captured[index]).toBe('function');expect(captured[index]).toBe(values.get(name));}
});
});

describe('isolated-engine-constant-declarations',()=>{
for(const name of ["shared/app/resources", "client/app/runtime", "client/blocks", "shared/core/fixedStep", "client/core/crossroads", "server/script/queries", "shared/script/state", "shared/script/host", "shared/script/effects", "client/saves/slots", "client/render/desktopReference", "client/practice/dummyMetadata", "shared/sim/snapshotPhysics", "client/ui/authoredDebugRows"])test(`${name} emits isolated declarations`,()=>{
 const emitted=ts.transpileDeclaration(readFileSync(`src/${name.replace(/^(client|shared|server|cook)\/(?!game\/)/u, '$1/engine/')}.ts`,'utf8'),{fileName:`${name}.ts`,reportDiagnostics:true,compilerOptions:{isolatedDeclarations:true,strict:true,exactOptionalPropertyTypes:true}});
 expect(emitted.diagnostics).toEqual([]);
 expect(emitted.outputText.length).toBeLessThan(100_000);
});

test('engine constants retain borrowed owner and literal contracts',()=>{
 const consumer=resolve('src/test/engine/t4-engine-constant-consumer.ts');
 let source="import * as v from 'valibot';\nimport type {Scope} from '../../shared/engine/app/scope';\nimport type {App} from '../../client/engine/app/app';\nimport {pageScope} from '../../shared/engine/app/resources';\nimport {app} from '../../client/engine/app/runtime';\nimport {blocks} from '../../client/engine/blocks';\nimport {melee} from '../../shared/engine/combat/blocks/melee';\nimport {FIXED_STEP} from '../../shared/engine/core/fixedStep';\nimport {CROSSROADS_CONFIG} from '../../client/engine/core/crossroads';\nimport {SCRIPT_QUERY} from '../../server/engine/script/queries';\nimport {SCRIPT_STATE_OP} from '../../shared/engine/script/state';\nimport {SCRIPT_LIMITS} from '../../shared/engine/script/host';\nimport {jsonRecord,type Json} from '../../client/engine/saves/slots';\nimport {DESKTOP_REFERENCE} from '../../client/engine/render/desktopReference';\nimport {TRAINING_DUMMY_SCALE} from '../../client/engine/practice/dummyMetadata';\nimport {MAX_REFERENCE_BYTES} from '../../shared/engine/sim/snapshotPhysics';\nimport {authoredRows} from '../../client/engine/ui/authoredDebugRows';\nimport type {DebugRow} from '../../client/engine/ui/debugOptions';\nexport const owner:Scope=pageScope;\nexport const page:App=app;\nexport const block:typeof melee=blocks.melee;\nexport const step:number=FIXED_STEP;\nexport const n0:29=CROSSROADS_CONFIG.n0;\nexport const ray:1=SCRIPT_QUERY.raycast;\nexport const shared:5=SCRIPT_STATE_OP.shared;\nexport const limits=SCRIPT_LIMITS;\ndeclare const input:unknown;\nexport const saved:Record<string,Json>=v.parse(jsonRecord,input);\nexport const reference:number=DESKTOP_REFERENCE.k3060;\nexport const scale:number=TRAINING_DUMMY_SCALE;\nexport const bytes:number=MAX_REFERENCE_BYTES;\nexport const rows:Set<DebugRow>=authoredRows;\n";
 const options:ts.CompilerOptions={strict:true,exactOptionalPropertyTypes:true,noUncheckedIndexedAccess:true,
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  types:[],skipLibCheck:true,noEmit:true};
 const diagnostics=():readonly ts.Diagnostic[]=>consumerDiagnostics(consumer,source,options);
 expect(diagnostics()).toEqual([]);
 source+="blocks.melee=blocks.melee;\nSCRIPT_QUERY.raycast=2;\nSCRIPT_STATE_OP.shared=6;\nCROSSROADS_CONFIG.n0=30;\nexport const wrong:typeof SCRIPT_QUERY.raycast=5;\nexport const badJson:v.InferOutput<typeof jsonRecord>={bad:()=>1};\nexport const missing=blocks.undeclared;\n";
 const refused=diagnostics().map(diagnostic=>diagnostic.code);
 expect(refused.filter(code=>code===2540)).toHaveLength(4);
 expect(refused.filter(code=>code===2322)).toHaveLength(2);
 expect(refused).toContain(2339);
 expect(refused).toHaveLength(7);
});
});

describe('isolated-engine-lifetime-field-declarations',()=>{
for(const name of ["client/ui/perfLap","client/ui/Feedback","client/ui/layers","client/ui/loadProgress","client/player/WaterLine","client/practice/TrainingArena","client/practice/playground/hud","shared/boot/timeline","client/app/ui","shared/ai/GroupBrain","client/game/elites/eliteEntry","shared/combat/Firearm","server/combat/contactWeapon","client/game/weapons/bow/Bow","client/combat/view/SweptMelee","client/combat/view/projectile"])test(`${name} emits isolated declarations`,()=>{
 const emitted=ts.transpileDeclaration(readFileSync(`src/${name.replace(/^(client|shared|server|cook)\/(?!game\/)/u, '$1/engine/')}.ts`,'utf8'),{fileName:`${name}.ts`,reportDiagnostics:true,compilerOptions:{isolatedDeclarations:true,strict:true,exactOptionalPropertyTypes:true}});
 expect(emitted.diagnostics).toEqual([]);
 expect(emitted.outputText.length).toBeLessThan(100_000);
});

test('shared fields retain readonly owners and unknown blackboards',()=>{
 const consumer=resolve('src/test/engine/t4-engine-lifetime-field-consumer.ts');
 let source="import type {GroupBrain} from '../../shared/engine/ai/GroupBrain';\nimport type {LoadProgress} from '../../client/engine/ui/loadProgress';\nimport type {UiLayers} from '../../client/engine/ui/layers';\nimport type {AppUi} from '../../client/engine/app/ui';\nimport type {HudSlots} from '../../client/engine/ui/hudSlots';\nimport type {Bow} from '../../client/game/weapons/bow/Bow';\nimport {RangedAction} from '../../shared/engine/combat/Firearm';\nimport type {Group,Vector3} from 'three';\ndeclare const brain:GroupBrain<{alive:boolean}>;\ndeclare const progress:LoadProgress;\ndeclare const layers:UiLayers;\ndeclare const ui:AppUi;\ndeclare const bow:Bow;\nbrain.blackboard.set('value',{alive:true});\nbrain.members.push({alive:true});\nexport const observed:unknown=brain.blackboard.get('value');\nexport const element:HTMLDivElement=progress.element;\nlayers.closedAt=0;\nexport const slots:HudSlots=ui.hud;\nexport const model:Group=bow.model;\nexport const velocity:Vector3=bow.carrierVelocity;\ndeclare const cycle:InstanceType<typeof RangedAction.Cycle>;\nexport const phase:'idle'|'beat'|'cycle'|'reload'=cycle.phase;\nexport const rounds:number=cycle.rounds;\n";
 const options:ts.CompilerOptions={strict:true,exactOptionalPropertyTypes:true,noUncheckedIndexedAccess:true,
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  types:[],skipLibCheck:true,noEmit:true};
 const diagnostics=():readonly ts.Diagnostic[]=>consumerDiagnostics(consumer,source,options);
 expect(diagnostics()).toEqual([]);
 source+="brain.blackboard=new Map<string,unknown>();\nprogress.element=document.createElement('div');\nui.hud=slots;\nexport const untrustedNumber:number=brain.blackboard.get('value');\nlayers.closedAt='time';\nexport const missing=bow.model.undeclared;\n";
 const refused=diagnostics().map(diagnostic=>diagnostic.code);
 expect(refused.filter(code=>code===2540)).toHaveLength(3);
 expect(refused.filter(code=>code===2322)).toHaveLength(2);
 expect(refused).toContain(2339);
 expect(refused).toHaveLength(6);
});
});

describe('isolated-engine-motion-default-declarations',()=>{
for(const name of ["shared/ai/ambientForager","client/audio/SetScore","client/audio/ambience","client/combat/view/slashTrail","client/core/assets","client/core/ktx2","shared/physics/navmesh","shared/physics/terrain","client/player/Hands","client/player/Player","client/practice/DummyMotion","client/quest/view/ui","client/render/allocationBytes","client/render/viewmodelFeel"])test(`${name} emits isolated declarations`,()=>{
 const emitted=ts.transpileDeclaration(readFileSync(`src/${name.replace(/^(client|shared|server|cook)\/(?!game\/)/u, '$1/engine/')}.ts`,'utf8'),{fileName:`${name}.ts`,reportDiagnostics:true,compilerOptions:{isolatedDeclarations:true,strict:true,exactOptionalPropertyTypes:true}});
 expect(emitted.diagnostics).toEqual([]);
 expect(emitted.outputText.length).toBeLessThan(100_000);
});

test('audio and motion defaults retain mutable values and omitted arguments',()=>{
 const consumer=resolve('src/test/engine/t4-engine-motion-default-consumer.ts');
 let source="import {foragerState,type ForagerPopulation} from '../../shared/engine/ai/ambientForager';\nimport {allocationImageBytes} from '../../client/engine/render/allocationBytes';\nimport type {Navmesh} from '../../shared/engine/physics/navmesh';\nimport type {Player} from '../../client/engine/player/Player';\nimport type {Hands} from '../../client/engine/player/Hands';\nimport type {DialogueBox} from '../../client/engine/quest/view/ui';\nimport type {Vector3,Group} from 'three';\nexport const implicit=foragerState(0,0,0);\nexport const explicit=foragerState(0,0,0,2,3);\nexport const bytes:number=allocationImageBytes(1,2,3);\nexport const specified:number=allocationImageBytes(1,2,3,4,5,6);\ndeclare const foragers:ForagerPopulation;\nexport const due:Uint8Array<ArrayBuffer>=foragers.due; due[0]=1;\ndeclare const nav:Navmesh; declare const point:Vector3;\nexport const closest:Vector3|null=nav.closestWalkable(point);\nexport const random:Vector3|null=nav.randomPointNear(point,4);\ndeclare const player:Player; player.keys.add('forward'); player.position.copy(point);\ndeclare const hands:Hands; export const group:Group=hands.group;\ndeclare const dialogue:DialogueBox; export const root:HTMLDivElement=dialogue.root;\n";
 const options:ts.CompilerOptions={strict:true,exactOptionalPropertyTypes:true,noUncheckedIndexedAccess:true,
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  types:[],skipLibCheck:true,noEmit:true};
 const diagnostics=():readonly ts.Diagnostic[]=>consumerDiagnostics(consumer,source,options);
 expect(diagnostics()).toEqual([]);
 source+="foragerState(0,0,0,'home');\nallocationImageBytes(1,2,3,'depth');\nnav.closestWalkable(point,'radius');\nplayer.keys.add(0);\nplayer.position=point;\nforagers.due=new Uint8Array(4);\nhands.group=group;\nexport const wrong:string=nav.closestWalkable(point);\nexport const missing=dialogue.undeclared;\n";
 const refused=diagnostics().map(diagnostic=>diagnostic.code);
 expect(refused.filter(code=>code===2345)).toHaveLength(4);
 expect(refused.filter(code=>code===2540)).toHaveLength(3);
 expect(refused.filter(code=>code===2322)).toHaveLength(1);
 expect(refused).toContain(2339);
 expect(refused).toHaveLength(9);
});
});

describe('isolated-engine-music-wire-declarations',()=>{
for(const name of ["shared/player/swim","client/audio/Music","shared/script/groupStepV2","client/ui/icons"])test(`${name} emits isolated declarations`,()=>{
 const emitted=ts.transpileDeclaration(readFileSync(`src/${name.replace(/^(client|shared|server|cook)\/(?!game\/)/u, '$1/engine/')}.ts`,'utf8'),{fileName:`${name}.ts`,reportDiagnostics:true,compilerOptions:{isolatedDeclarations:true,strict:true,exactOptionalPropertyTypes:true}});
 expect(emitted.diagnostics).toEqual([]);
 expect(emitted.outputText.length).toBeLessThan(100_000);
});

test('music, swimming and wire consumers retain their original signatures',()=>{
 const consumer=resolve('src/test/engine/t4-isolated-engine-music-wire-declarations-consumer.ts');
 let source="import {SWIM_IN,SWIM_OUT,FLOAT_DEPTH,SWIM_SPEED} from '../../shared/engine/player/swim';\nimport {iconParts} from '../../client/engine/ui/icons';\nimport type {GroupStepV2} from '../../shared/engine/script/groupStepV2';\nimport type {Music} from '../../client/engine/audio/Music';\nexport const depth:number=SWIM_IN+SWIM_OUT+FLOAT_DEPTH+SWIM_SPEED;\nexport const svg:string=iconParts.svg(''); export const legs:string=iconParts.legs([1,2],3,4);\nexport const stroke:string=iconParts.stroke;\ndeclare const step:GroupStepV2; export const bytes:number=step.layout.bytes;\ndeclare const music:Music; export const mode:'menu'|'calm'|'alert'|'combat'=music.state.mode;\n";
 const options:ts.CompilerOptions={strict:true,exactOptionalPropertyTypes:true,noUncheckedIndexedAccess:true,
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  types:[],skipLibCheck:true,noEmit:true};
 const diagnostics=():readonly ts.Diagnostic[]=>consumerDiagnostics(consumer,source,options);
 expect(diagnostics()).toEqual([]);
 source+="export const wrong:string=SWIM_SPEED;\niconParts.legs(1,2,3);\niconParts.stroke='stroke';\nstep.layout=step.layout;\nmusic.state.mode='invalid';\nexport const missing=step.layout.undeclared;\n";
 const refused=diagnostics().map(diagnostic=>diagnostic.code);
 expect(refused.filter(code=>code===2322)).toHaveLength(2);
 expect(refused.filter(code=>code===2339)).toHaveLength(1);
 expect(refused.filter(code=>code===2345)).toHaveLength(1);
 expect(refused.filter(code=>code===2540)).toHaveLength(2);
 expect(refused).toHaveLength(6);
});
});

describe('isolated-engine-native-constant-declarations',()=>{
for(const name of ["client/ui/debugOptions","shared/world/interact/types","client/world/interact/kit","client/world/HorizonMatte","shared/physics/bodies","client/world/blenderArea","shared/world/interact/barrel"])test(`${name} emits isolated declarations`,()=>{
 const emitted=ts.transpileDeclaration(readFileSync(`src/${name.replace(/^(client|shared|server|cook)\/(?!game\/)/u, '$1/engine/')}.ts`,'utf8'),{fileName:`${name}.ts`,reportDiagnostics:true,compilerOptions:{isolatedDeclarations:true,strict:true,exactOptionalPropertyTypes:true}});
 expect(emitted.diagnostics).toEqual([]);
 expect(emitted.outputText.length).toBeLessThan(100_000);
});

test('native constants retain literals and ownership',()=>{
 const consumer=resolve('src/test/engine/t4-engine-native-constant-consumer.ts');
 let source="import {TITLE_SKIPPERS} from '../../client/engine/ui/debugOptions';\nimport {TRANSIENT_PREFIXES} from '@wildshard/format/interactTable';\nimport {interactParts} from '../../client/engine/world/interact/kit';\nimport {lit} from '../../client/engine/models/interact';\nimport {HORIZON_RADIUS,type PaintedHorizon} from '../../client/engine/world/HorizonMatte';\nimport {DROP_BODY,type Bodies} from '../../shared/engine/physics/bodies';\nimport {BARREL_BODY} from '../../shared/engine/world/interact/barrel';\nimport {CELL,STEP} from '../../client/engine/world/blenderArea';\nimport type {Vector2} from 'three';\nTITLE_SKIPPERS.push('test'); TRANSIENT_PREFIXES.push('test:');\nexport const radius:2300=HORIZON_RADIUS;\nexport const part:typeof lit=interactParts.lit;\ndeclare const painted:PaintedHorizon;\nexport const veil:Vector2=painted.veil.value; painted.veil.value.set(0,1);\nexport const material:'wood'=DROP_BODY.material;\nexport const cylinder:0.38=BARREL_BODY.shape.cylinder.radius;\nexport const spacing:number=CELL+STEP;\ndeclare const bodies:Bodies; bodies.pre(); bodies.pre(0.016);\n";
 const options:ts.CompilerOptions={strict:true,exactOptionalPropertyTypes:true,noUncheckedIndexedAccess:true,
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  types:[],skipLibCheck:true,noEmit:true};
 const diagnostics=():readonly ts.Diagnostic[]=>consumerDiagnostics(consumer,source,options);
 expect(diagnostics()).toEqual([]);
 source+="TITLE_SKIPPERS.push(0);\npainted.veil={value:veil};\nBARREL_BODY.shape.cylinder.radius=0.4;\nexport const wrongMaterial:'metal'=DROP_BODY.material;\nexport const wrongRadius:4=HORIZON_RADIUS;\nexport const missing=interactParts.undeclared;\n";
 const refused=diagnostics().map(diagnostic=>diagnostic.code);
 expect(refused.filter(code=>code===2345)).toHaveLength(1);
 expect(refused.filter(code=>code===2540)).toHaveLength(2);
 expect(refused.filter(code=>code===2322)).toHaveLength(2);
 expect(refused).toContain(2339);
 expect(refused).toHaveLength(6);
});
});

describe('isolated-engine-native-save-declarations',()=>{
for(const name of ["shared/ai/diver","client/models/nativeGeometry","shared/quest/dialogueClock","shared/sim/moverLifecycle","shared/world/weather","shared/world/weatherContinuation"])test(`${name} emits isolated declarations`,()=>{
 const emitted=ts.transpileDeclaration(readFileSync(`src/${name.replace(/^(client|shared|server|cook)\/(?!game\/)/u, '$1/engine/')}.ts`,'utf8'),{fileName:`${name}.ts`,reportDiagnostics:true,compilerOptions:{isolatedDeclarations:true,strict:true,exactOptionalPropertyTypes:true}});
 expect(emitted.diagnostics).toEqual([]);
 expect(emitted.outputText.length).toBeLessThan(100_000);
});

test('native save contracts retain closed fields and typed records',()=>{
 const consumer=resolve('src/test/engine/t4-engine-native-save-consumer.ts');
 let source="import * as v from 'valibot';\nimport {NativeAttributeSchema,NativeAttributesSchema} from '@wildshard/format/nativeGeometryChannels';\nimport type {WindDiverSpec} from '../../shared/engine/ai/diver';\nimport type {DialogueSaved} from '../../shared/engine/quest/dialogueClock';\nimport type {MoverLifecycleState} from '../../shared/engine/sim/moverLifecycle';\nimport type {GustContinuation} from '../../shared/engine/world/weatherContinuation';\nexport const attribute:v.InferOutput<typeof NativeAttributeSchema>={semantic:'POSITION',storage:'Float32Array',normalized:false,itemSize:3};\nexport const attributes:v.InferOutput<typeof NativeAttributesSchema>={position:attribute};\nexport const dialogue:DialogueSaved={version:1,lines:[],index:0,shown:0,open:false};\nexport const gust:ReturnType<GustContinuation['snapshot']>={version:1,time:0,gust:0};\nexport const movers:MoverLifecycleState={contract:'movers',ends:[],pending:[]};\ndeclare const wind:WindDiverSpec;\nexport const speed:number=wind.stoop.speed;\nexport const altitude:string=wind.fields.altitude;\nexport const gustRecord:Record<string,unknown>=gust;\nexport const dialogueRecord:Record<string,unknown>=dialogue;\nexport const attributeRows=Object.values(attributes);\ntype AttributeAny=0 extends (1 & typeof attributeRows[number])?true:false;\nexport const typedAttribute:AttributeAny=false;\n";
 const options:ts.CompilerOptions={strict:true,exactOptionalPropertyTypes:true,noUncheckedIndexedAccess:true,
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  types:[],skipLibCheck:true,noEmit:true};
 const diagnostics=():readonly ts.Diagnostic[]=>consumerDiagnostics(consumer,source,options);
 expect(diagnostics()).toEqual([]);
 source+="export const badStorage:typeof attribute['storage']='Float64Array';\nexport const badDialogue:DialogueSaved['version']=2;\nexport const badGust:typeof gust['version']=2;\nexport const badEnd:MoverLifecycleState['ends'][number]['atEnd']='true';\nexport const badAltitude:number=wind.fields.altitude;\nexport const missing=attribute.undeclared;\n";
 const refused=diagnostics().map(diagnostic=>diagnostic.code);
 expect(refused.filter(code=>code===2322)).toHaveLength(4);
 expect(refused.filter(code=>code===2820)).toHaveLength(1);
 expect(refused).toContain(2339);
 expect(refused).toHaveLength(6);
});
});
