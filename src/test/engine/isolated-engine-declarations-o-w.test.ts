// One process for the layer's consumer-program proofs (VITEST-BENCH VB10): each original file is a describe
// block, each test body is unchanged, and every consumer program now reuses one parse of the shared sources.
// Split from isolated-engine-declarations.test.ts (lane int-polish, 0.118): its describes object-field to world-uniform.
// oxlint-disable-next-line import/no-nodejs-modules -- Inspect defining declarations without generated products.
import {readFileSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Resolve an unwritten schema consumer.
import {resolve} from 'node:path';
import ts from '@typescript/typescript6';
import {describe,expect,test} from 'vitest';
import {consumerDiagnostics} from './declarationConsumer';

describe('isolated-engine-object-field-declarations',()=>{
for(const name of ["client/entities/farHerd","client/explore/FreeCam","client/explore/fatLines","client/fx/LightPool","shared/physics/ropeChain","client/physics/ropeDeck","client/player/WeaponPickup","client/player/heldHandParts","client/world/Boundary","client/world/Grass","client/world/Terrain","client/world/backdropLayer","client/world/pond","client/world/skyRig","client/render/calibrationGpu","shared/physics/mover","client/quest/view"])test(`${name} emits isolated declarations`,()=>{
 const emitted=ts.transpileDeclaration(readFileSync(`src/${name.replace(/^(client|shared|server|cook)\/(?!game\/)/u, '$1/engine/')}.ts`,'utf8'),{fileName:`${name}.ts`,reportDiagnostics:true,compilerOptions:{isolatedDeclarations:true,strict:true,exactOptionalPropertyTypes:true}});
 expect(emitted.diagnostics).toEqual([]);
 expect(emitted.outputText.length).toBeLessThan(100_000);
});

test('object fields retain their borrowed types and mutability',()=>{
 const consumer=resolve('src/test/engine/t4-engine-object-field-consumer.ts');
 let source="import type {Group,Vector3} from 'three';\nimport type {Grass} from '../../client/engine/world/Grass';\nimport type {SkyRig} from '../../client/engine/world/skyRig';\nimport type {KinematicMover} from '../../shared/engine/physics/mover';\nimport type {Physics} from '../../shared/engine/physics/Physics';\nimport type {CalibrationGpu} from '../../client/engine/render/calibrationGpu';\ndeclare const grass:Grass;\ndeclare const group:Group;\ndeclare const sky:SkyRig;\ndeclare const mover:KinematicMover;\ndeclare const calibration:CalibrationGpu;\ngrass.group=group;\nexport const radius:number=grass.radius;\nexport const direction:Vector3=sky.sunDir;\nexport const body:ReturnType<Physics['world']['getRigidBody']>=mover.body;\nexport const pixelRatio:number=calibration.renderer.getPixelRatio();\n";
 const options:ts.CompilerOptions={strict:true,exactOptionalPropertyTypes:true,noUncheckedIndexedAccess:true,
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  types:[],skipLibCheck:true,noEmit:true};
 const diagnostics=():readonly ts.Diagnostic[]=>consumerDiagnostics(consumer,source,options);
 expect(diagnostics()).toEqual([]);
 source+="mover.body=mover.body;\ngrass.radius=4;\nexport const wrongDirection:number=sky.sunDir;\nexport const wrongGroup:string=grass.group;\nexport const wrongRenderer:number=calibration.renderer;\nexport const missing=mover.body.undeclared;\n";
 const refused=diagnostics().map(diagnostic=>diagnostic.code);
 expect(refused.filter(code=>code===2540)).toHaveLength(2);
 expect(refused.filter(code=>code===2322)).toHaveLength(3);
 expect(refused).toContain(2339);
 expect(refused).toHaveLength(6);
});
});

describe('isolated-engine-owner-default-declarations',()=>{
for(const name of ["client/app/sceneOwnership","client/boot/lastEnd","client/core/deflate","client/physics/navmeshLoad","client/render/precompile","server/script/inputInboxV2","client/world/geometryKit","client/ui/ownership","client/audio/AmbienceBeds","client/audio/Audio","client/audio/Stems","client/core/worldDepth","client/input/InputService","client/render/graph/glslMaterial"])test(`${name} emits isolated declarations`,()=>{
 const emitted=ts.transpileDeclaration(readFileSync(`src/${name.replace(/^(client|shared|server|cook)\/(?!game\/)/u, '$1/engine/')}.ts`,'utf8'),{fileName:`${name}.ts`,reportDiagnostics:true,compilerOptions:{isolatedDeclarations:true,strict:true,exactOptionalPropertyTypes:true}});
 expect(emitted.diagnostics).toEqual([]);
 expect(emitted.outputText.length).toBeLessThan(100_000);
});

test('owner defaults retain DOM, promise and unshared output laws',()=>{
 const consumer=resolve('src/test/engine/t4-engine-owner-default-consumer.ts');
 let source="import {unshuffleLanes} from '../../client/engine/core/deflate';\nimport {boundedLinkWait} from '../../client/engine/render/precompile';\nimport {uiScope,mountUi} from '../../client/engine/ui/ownership';\nimport type {Scope} from '../../shared/engine/app/scope';\ndeclare const owner:Scope;\ndeclare const lanes:Uint8Array;\nexport const restored:Uint8Array=unshuffleLanes(lanes);\nexport const explicit:Uint8Array=unshuffleLanes(lanes,new Uint8Array(16),0,4);\nexport const linked:Promise<boolean>=boundedLinkWait(()=>true,async()=>{});\nexport const timed:Promise<boolean>=boundedLinkWait(()=>true,async()=>{},100);\nexport const since:Promise<boolean>=boundedLinkWait(()=>true,async()=>{},100,()=>0);\nexport const child:Scope=uiScope('child',owner);\nexport const implicit:Scope=uiScope('child');\nexport const element:HTMLElement=document.createElement('div');\nmountUi(element,child);\nmountUi(element,child,document.body);\n";
 const options:ts.CompilerOptions={strict:true,exactOptionalPropertyTypes:true,noUncheckedIndexedAccess:true,
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  types:[],skipLibCheck:true,noEmit:true};
 const diagnostics=():readonly ts.Diagnostic[]=>consumerDiagnostics(consumer,source,options);
 expect(diagnostics()).toEqual([]);
 source+="unshuffleLanes(lanes,new Uint8Array(new SharedArrayBuffer(16)));\nboundedLinkWait(()=>true,async()=>{},'time');\nboundedLinkWait(()=>true,async()=>{},100,0);\nuiScope('child',0);\nmountUi(element,child,'parent');\nexport const wrong:number=boundedLinkWait(()=>true,async()=>{});\nexport const missing=child.undeclared;\n";
 const refused=diagnostics().map(diagnostic=>diagnostic.code);
 expect(refused.filter(code=>code===2345)).toHaveLength(5);
 expect(refused.filter(code=>code===2322)).toHaveLength(1);
 expect(refused).toContain(2339);
 expect(refused).toHaveLength(7);
});
});

describe('isolated-engine-pack-cable-declarations',()=>{
for(const name of ["server/game/elites/eliteRoster","shared/ai/stalker","shared/sim/cableTraversal"])test(`${name} emits isolated declarations`,()=>{
 const emitted=ts.transpileDeclaration(readFileSync(`src/${name.replace(/^(client|shared|server|cook)\/(?!game\/)/u, '$1/engine/')}.ts`,'utf8'),{fileName:`${name}.ts`,reportDiagnostics:true,compilerOptions:{isolatedDeclarations:true,strict:true,exactOptionalPropertyTypes:true}});
 expect(emitted.diagnostics).toEqual([]);
 expect(emitted.outputText.length).toBeLessThan(100_000);
});

test('elite, pack and cable saves retain complete scalar and tuple laws',()=>{
 const consumer=resolve('src/test/engine/t4-isolated-engine-pack-cable-declarations-consumer.ts');
 let source="import type {NativeEliteProjection,NativeEliteRosterRows} from '../../server/game/elites/eliteRoster';\nimport type {HowlerSpec,PouncerSpec} from '../../shared/engine/ai/stalker';\nimport type {CableLayout,ZiplineDriver} from '../../shared/engine/sim/cableTraversal';\nimport type {Vector3} from 'three';\ndeclare const projection:NativeEliteProjection; const saved=projection.snapshot();\nexport const from:[number,number,number]=saved.laneFrom; export const elapsed:number=saved.elapsed;\ndeclare const rows:NativeEliteRosterRows; export const version:number=rows.version;\ndeclare const howler:HowlerSpec; export const speed:number=howler.speeds.hunt;\ndeclare const pouncer:PouncerSpec; export const field:string=pouncer.fields.leap;\ndeclare const layout:CableLayout; export const point:Vector3=layout.a; point.set(0,1,0);\ndeclare const driver:ZiplineDriver; const riding=driver.snapshot(); export const velocity:number=riding.v;\n";
 const options:ts.CompilerOptions={strict:true,exactOptionalPropertyTypes:true,noUncheckedIndexedAccess:true,
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  types:[],skipLibCheck:true,noEmit:true};
 const diagnostics=():readonly ts.Diagnostic[]=>consumerDiagnostics(consumer,source,options);
 expect(diagnostics()).toEqual([]);
 source+="howler.speeds.hunt='speed';\npouncer.fields.leap=0;\nsaved.laneFrom=[0,0];\nsaved.elapsed='time';\nriding.v='velocity';\nlayout.a=point;\nexport const missing=saved.undeclared;\n";
 const refused=diagnostics().map(diagnostic=>diagnostic.code);
 expect(refused.filter(code=>code===2322)).toHaveLength(5);
 expect(refused.filter(code=>code===2339)).toHaveLength(1);
 expect(refused.filter(code=>code===2540)).toHaveLength(1);
 expect(refused).toHaveLength(7);
});
});

describe('isolated-engine-parameter-declarations',()=>{
for(const name of ["shared/ai/ambientFlight","shared/ai/director","client/audio/declaredBank","client/audio/synth","client/audio/util","client/boot/bytes","client/boot/prefetch","client/boot/titleArrival","client/core/KeepAlive","shared/core/workSlice","client/explore/setView","client/explore/viewPoint","client/fx/groundFx","client/models/interact","client/telemetry/health","shared/world/dayCycle"])test(`${name} emits isolated declarations`,()=>{
 const emitted=ts.transpileDeclaration(readFileSync(`src/${name.replace(/^(client|shared|server|cook)\/(?!game\/)/u, '$1/engine/')}.ts`,'utf8'),{fileName:`${name}.ts`,reportDiagnostics:true,compilerOptions:{isolatedDeclarations:true,strict:true,exactOptionalPropertyTypes:true}});
 expect(emitted.diagnostics).toEqual([]);
 expect(emitted.outputText.length).toBeLessThan(100_000);
});

test('default parameters retain omission and typed input laws',()=>{
 const consumer=resolve('src/test/engine/t4-engine-default-parameter-consumer.ts');
 let source="import {freshPageArrival} from '../../client/engine/boot/titleArrival';\nimport {panFromYaw} from '../../client/engine/audio/util';\nimport {buildYield} from '../../shared/engine/core/workSlice';\nimport {KeepAlive} from '../../client/engine/core/KeepAlive';\nimport type {Scope} from '../../shared/engine/app/scope';\nexport const fresh:boolean=freshPageArrival(0);\nexport const clocked:boolean=freshPageArrival(0,100,0);\nexport const pan:number=panFromYaw(0,0,0);\nexport const distance:number=panFromYaw(0,0,0,0.8,10);\ndeclare const owner:Scope;\nexport const paused:Promise<void>=buildYield(owner);\nexport const budgeted:Promise<void>=buildYield(owner,4);\nexport const defaultOwner:KeepAlive=new KeepAlive();\nexport const explicitOwner:KeepAlive=new KeepAlive(owner);\n";
 const options:ts.CompilerOptions={strict:true,exactOptionalPropertyTypes:true,noUncheckedIndexedAccess:true,
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  types:[],skipLibCheck:true,noEmit:true};
 const diagnostics=():readonly ts.Diagnostic[]=>consumerDiagnostics(consumer,source,options);
 expect(diagnostics()).toEqual([]);
 source+="freshPageArrival(0,'now');\npanFromYaw(0,0,0,0.8,'far');\nbuildYield(owner,'budget');\nnew KeepAlive('owner');\nexport const wrong:number=freshPageArrival(0);\nexport const missing=defaultOwner.undeclared;\n";
 const refused=diagnostics().map(diagnostic=>diagnostic.code);
 expect(refused.filter(code=>code===2345)).toHaveLength(4);
 expect(refused.filter(code=>code===2322)).toHaveLength(1);
 expect(refused).toContain(2339);
 expect(refused).toHaveLength(6);
});
});

describe('isolated-engine-saved-declarations',()=>{
for(const name of ["server/game/elites/eliteKernels","server/ai/grazer","server/ai/moves","server/ai/platform","server/ai/scriptBrain","client/audio/credits","client/boot/stuck","shared/combat/projectileContact","shared/core/frameCost","shared/core/memoryAttribution","client/core/tier","client/models/trainingDummy","client/models/weld","shared/physics/CharacterMotor","client/player/TouchControls","client/player/viewmodelTextures"])test(`${name} emits isolated declarations`,()=>{
 const emitted=ts.transpileDeclaration(readFileSync(`src/${name.replace(/^(client|shared|server|cook)\/(?!game\/)/u, '$1/engine/')}.ts`,'utf8'),{fileName:`${name}.ts`,reportDiagnostics:true,compilerOptions:{isolatedDeclarations:true,strict:true,exactOptionalPropertyTypes:true}});
 expect(emitted.diagnostics).toEqual([]);
 expect(emitted.outputText.length).toBeLessThan(100_000);
});

test('engine constants retain borrowed owner and literal contracts',()=>{
 const consumer=resolve('src/test/engine/t4-engine-constant-consumer.ts');
 let source="import {BRAIN_FIELD} from '../../server/engine/ai/scriptBrain';\nimport {PLAYER_BODY} from '../../shared/engine/physics/CharacterMotor';\nimport {sstep} from '../../client/engine/player/viewmodelTextures';\nimport type {NativeEliteKernelRow} from '../../server/game/elites/eliteKernels';\nimport type {ActorMoveRunner} from '../../server/engine/ai/moves';\nimport type {StoppedProjectileSaved} from '../../shared/engine/combat/projectileContact';\nexport const speed:2=BRAIN_FIELD.speed;\nexport const weight:80=PLAYER_BODY.weight;\nexport const easing:(a:number,b:number,value:number)=>number=sstep;\nexport const move:ReturnType<ActorMoveRunner['snapshot']>={version:1,contract:'move',elapsed:0,angle:0,complete:false};\nexport const stopped:StoppedProjectileSaved={version:1,frame:0,stuck:[]};\ndeclare const elite:NativeEliteKernelRow;\nexport const pattern:'pouncer'|'howler'=elite.profile.pattern;\nexport const moveRecord:Record<string,unknown>=move;\nexport const stoppedRecord:Record<string,unknown>=stopped;\nexport const eliteRecord:Record<string,unknown>=elite;\nexport const stoppedValues=Object.values(stopped);\ntype StoppedAny=0 extends (1 & typeof stoppedValues[number])?true:false;\nexport const typedStopped:StoppedAny=false;\n";
 const options:ts.CompilerOptions={strict:true,exactOptionalPropertyTypes:true,noUncheckedIndexedAccess:true,
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  types:[],skipLibCheck:true,noEmit:true};
 const diagnostics=():readonly ts.Diagnostic[]=>consumerDiagnostics(consumer,source,options);
 expect(diagnostics()).toEqual([]);
 source+="BRAIN_FIELD.speed=2;\nPLAYER_BODY.weight=80;\nexport const wrongMove:typeof move['version']=2;\nexport const wrongStopped:StoppedProjectileSaved['version']=2;\nexport const wrongPattern:NativeEliteKernelRow['profile']['pattern']='other';\nexport const missing=move.undeclared;\n";
 const refused=diagnostics().map(diagnostic=>diagnostic.code);
 expect(refused.filter(code=>code===2540)).toHaveLength(2);
 expect(refused.filter(code=>code===2322)).toHaveLength(3);
 expect(refused).toContain(2339);
 expect(refused).toHaveLength(6);
});
});

describe('isolated-engine-shared-value-declarations',()=>{
for(const name of ["shared/ai/huntPattern","shared/boot/steps","client/combat/view/ranged","client/entities/species/loft","shared/entities/species/rigs","client/models/hoverboard","client/models/place","client/models/swimHands","client/render/programRetention","shared/saves/runtime","client/script/client","shared/sim/dayClock","shared/sim/snapshot","client/ui/haptics","client/ui/hudSlots","client/ui/review"])test(`${name} emits isolated declarations`,()=>{
 const emitted=ts.transpileDeclaration(readFileSync(`src/${name.replace(/^(client|shared|server|cook)\/(?!game\/)/u, '$1/engine/')}.ts`,'utf8'),{fileName:`${name}.ts`,reportDiagnostics:true,compilerOptions:{isolatedDeclarations:true,strict:true,exactOptionalPropertyTypes:true}});
 expect(emitted.diagnostics).toEqual([]);
 expect(emitted.outputText.length).toBeLessThan(100_000);
});

test('shared values retain model, phase and literal contracts',()=>{
 const consumer=resolve('src/test/engine/t4-engine-shared-value-consumer.ts');
 let source="import {MathUtils} from 'three';\nimport {clamp} from '../../shared/engine/entities/species/rigs';\nimport {DAY_CLOCK_PHASES} from '../../shared/engine/sim/dayClock';\nimport {HAPTIC} from '../../client/engine/ui/haptics';\nimport {CLIENT_SCRIPT_OP,CLIENT_SCRIPT_LIMITS} from '../../client/engine/script/client';\nimport {INBOX_URL} from '../../client/engine/ui/review';\nimport {hoverboard} from '../../client/engine/models/hoverboard';\nimport {swimHands,type SwimHandsParams} from '../../client/engine/models/swimHands';\nimport type {ModelDef} from '../../client/engine/models/model';\nimport type {BootStep} from '../../shared/engine/boot/steps';\nexport const board:ModelDef<object>=hoverboard;\nexport const hands:ModelDef<SwimHandsParams>=swimHands;\nexport const phase:'dawn'=DAY_CLOCK_PHASES[0];\nexport const duration:22=HAPTIC.kill[0];\nexport const offset:101=CLIENT_SCRIPT_OP.offset;\nexport const fields:24=CLIENT_SCRIPT_LIMITS.fields;\nexport const step:BootStep='renderer';\nexport const math:typeof MathUtils.clamp=clamp;\nexport const wideInbox:typeof INBOX_URL='another endpoint';\n";
 const options:ts.CompilerOptions={strict:true,exactOptionalPropertyTypes:true,noUncheckedIndexedAccess:true,
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  types:[],skipLibCheck:true,noEmit:true};
 const diagnostics=():readonly ts.Diagnostic[]=>consumerDiagnostics(consumer,source,options);
 expect(diagnostics()).toEqual([]);
 source+="DAY_CLOCK_PHASES[0]='dawn';\nHAPTIC.hit=14;\nCLIENT_SCRIPT_OP.offset=101;\nexport const wrongPhase:typeof DAY_CLOCK_PHASES[0]='day';\nexport const wrongStep:BootStep='not-a-step';\nexport const missing=hoverboard.undeclared;\n";
 const refused=diagnostics().map(diagnostic=>diagnostic.code);
 expect(refused.filter(code=>code===2540)).toHaveLength(3);
 expect(refused.filter(code=>code===2322)).toHaveLength(2);
 expect(refused).toContain(2339);
 expect(refused).toHaveLength(6);
});
});

describe('isolated-engine-simulation-owner-declarations',()=>{
for(const name of ["client/app/app","client/core/Game","shared/entities/AnimalSim","shared/entities/animalPose","server/sim","client/world/interact/Interactables"])test(`${name} emits isolated declarations`,()=>{
 const emitted=ts.transpileDeclaration(readFileSync(`src/${name.replace(/^(client|shared|server|cook)\/(?!game\/)/u, '$1/engine/')}.ts`,'utf8'),{fileName:`${name}.ts`,reportDiagnostics:true,compilerOptions:{isolatedDeclarations:true,strict:true,exactOptionalPropertyTypes:true}});
 expect(emitted.diagnostics).toEqual([]);
 expect(emitted.outputText.length).toBeLessThan(100_000);
});

test('simulation resources retain mutable storage and readonly owners',()=>{
 const consumer=resolve('src/test/engine/t4-isolated-engine-simulation-owner-declarations-consumer.ts');
 let source="import type {App} from '../../client/engine/app/app';\nimport type {Game} from '../../client/engine/core/Game';\nimport type {AnimalSim} from '../../shared/engine/entities/AnimalSim';\nimport type {AnimalPoseLaw} from '../../shared/engine/entities/animalPose';\nimport type {SimHost} from '../../server/engine/sim';\nimport type {Live} from '../../client/engine/world/interact/Interactables';\nimport type {Vector3,Scene} from 'three';\ndeclare const app:App; app.params=new URLSearchParams(); app.params.set('key','value');\ndeclare const game:Game; export const root:Scene=game.rootScene; game.levelScope.child('unit');\ndeclare const animal:AnimalSim; declare const point:Vector3; animal.position=point; animal.lookWeight=0.5;\ndeclare const pose:AnimalPoseLaw; export const buffer:Float32Array<ArrayBuffer>=pose.pose; buffer[0]=1;\ndeclare const sim:SimHost; sim.entities.set('actor',animal);\ndeclare const live:Live; export const position:Vector3=live.position; position.set(0,1,0);\n";
 const options:ts.CompilerOptions={strict:true,exactOptionalPropertyTypes:true,noUncheckedIndexedAccess:true,
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  types:[],skipLibCheck:true,noEmit:true};
 const diagnostics=():readonly ts.Diagnostic[]=>consumerDiagnostics(consumer,source,options);
 expect(diagnostics()).toEqual([]);
 source+="app.clock=app.clock;\ngame.rootScene=root;\npose.pose=new Float32Array(4);\nsim.entities=new Map();\nsim.entities.set(0,animal);\nanimal.position='point';\npose.pose[0]='weight';\nexport const missing=live.undeclared;\n";
 const refused=diagnostics().map(diagnostic=>diagnostic.code);
 expect(refused.filter(code=>code===2322)).toHaveLength(2);
 expect(refused.filter(code=>code===2339)).toHaveLength(1);
 expect(refused.filter(code=>code===2345)).toHaveLength(1);
 expect(refused.filter(code=>code===2540)).toHaveLength(4);
 expect(refused).toHaveLength(8);
});
});

describe('isolated-engine-ui-owner-declarations',()=>{
for(const name of ["client/ui/BossBar","client/ui/Combat","client/ui/DeathFade","client/ui/EliteBar","client/ui/HUD","client/ui/HurtArc","client/ui/Loading","client/ui/LockOn","client/ui/Map","client/ui/Menu","client/ui/Minimap","client/ui/Perf","client/ui/SpeedLines","client/ui/ToastStack","client/ui/WeaponStrip","client/ui/WindupWarn","client/ui/perfHud"])test(`${name} emits isolated declarations`,()=>{
 const emitted=ts.transpileDeclaration(readFileSync(`src/${name.replace(/^(client|shared|server|cook)\/(?!game\/)/u, '$1/engine/')}.ts`,'utf8'),{fileName:`${name}.ts`,reportDiagnostics:true,compilerOptions:{isolatedDeclarations:true,strict:true,exactOptionalPropertyTypes:true}});
 expect(emitted.diagnostics).toEqual([]);
 expect(emitted.outputText.length).toBeLessThan(100_000);
});

test('UI scope owners retain readonly lifetime contracts',()=>{
 const consumer=resolve('src/test/engine/t4-engine-ui-owner-consumer.ts');
 let source="import type {Scope} from '../../shared/engine/app/scope';\nimport type {BossBar} from '../../client/engine/ui/BossBar';\nimport type {HUD} from '../../client/engine/ui/HUD';\nimport type {Loading} from '../../client/engine/ui/Loading';\nimport type {Perf} from '../../client/engine/ui/Perf';\nimport type {GameMenu} from '../../client/engine/ui/Menu';\nimport type {PerfHud} from '../../client/engine/ui/perfHud';\ndeclare const boss:BossBar;\ndeclare const hud:HUD;\ndeclare const loading:Loading;\ndeclare const perf:Perf;\ndeclare const menu:GameMenu;\ndeclare const perfHud:PerfHud;\nexport const owners:Scope[]=[boss.scope,hud.scope,loading.scope,perf.scope,menu.scope,perfHud.scope];\nexport const retired:boolean=boss.scope.disposed;\nexport const scope:Scope=loading.scope;\n";
 const options:ts.CompilerOptions={strict:true,exactOptionalPropertyTypes:true,noUncheckedIndexedAccess:true,
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  types:[],skipLibCheck:true,noEmit:true};
 const diagnostics=():readonly ts.Diagnostic[]=>consumerDiagnostics(consumer,source,options);
 expect(diagnostics()).toEqual([]);
 source+="boss.scope=hud.scope;\nloading.scope=perf.scope;\nmenu.scope.disposed=false;\nexport const wrongOwner:number=perf.scope;\nexport const wrongRetired:number=boss.scope.disposed;\nexport const missing=perfHud.scope.undeclared;\n";
 const refused=diagnostics().map(diagnostic=>diagnostic.code);
 expect(refused.filter(code=>code===2540)).toHaveLength(3);
 expect(refused.filter(code=>code===2322)).toHaveLength(2);
 expect(refused).toContain(2339);
 expect(refused).toHaveLength(6);
});
});

describe('isolated-engine-world-uniform-declarations',()=>{
for(const name of ["server/ai/hunt","shared/core/config","shared/world/BakedTerrain","client/world/wind","shared/world/waves","shared/physics/groups","client/player/LockOnTarget","client/ui/saveStrings","client/world/Atmosphere","client/world/Horizon","client/world/TreeFactory","client/world/painterly","client/world/skyBackdrop","shared/world/worldWind","client/world/trees/Forest","client/audio/gen"])test(`${name} emits isolated declarations`,()=>{
 const emitted=ts.transpileDeclaration(readFileSync(`src/${name.replace(/^(client|shared|server|cook)\/(?!game\/)/u, '$1/engine/')}.ts`,'utf8'),{fileName:`${name}.ts`,reportDiagnostics:true,compilerOptions:{isolatedDeclarations:true,strict:true,exactOptionalPropertyTypes:true}});
 expect(emitted.diagnostics).toEqual([]);
 expect(emitted.outputText.length).toBeLessThan(100_000);
});

test('world constants keep literal keys and borrowed mutable uniforms',()=>{
 const consumer=resolve('src/test/engine/t4-isolated-engine-world-uniform-declarations-consumer.ts');
 let source="import {GROUP} from '../../shared/engine/physics/groups';\nimport {LOCK} from '../../client/engine/player/LockOnTarget';\nimport {SAVE_STRINGS} from '../../client/engine/ui/saveStrings';\nimport {FOREST_BANDS} from '../../client/engine/world/trees/Forest';\nimport {windUniforms} from '../../client/engine/world/TreeFactory';\nimport {fogUniforms} from '../../client/engine/world/Atmosphere';\nimport {CHUNK_SIZE} from '../../shared/engine/core/config';\nimport {CHUNK_SIZE as CONTENT_SIZE} from '@wildshard/format/contentBounds';\nimport type {Color} from 'three';\nexport const group:number=GROUP.WORLD; export const cone:number=LOCK.CONE;\nexport const title:string=SAVE_STRINGS.title; export const count:string=SAVE_STRINGS.imported(2);\nexport const distance:number=FOREST_BANDS.hi; windUniforms.uTime.value=1;\nexport const size:typeof CONTENT_SIZE=CHUNK_SIZE; fogUniforms.fogSunColor.value.set(0);\n";
 const options:ts.CompilerOptions={strict:true,exactOptionalPropertyTypes:true,noUncheckedIndexedAccess:true,
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.Bundler,
  types:[],skipLibCheck:true,noEmit:true};
 const diagnostics=():readonly ts.Diagnostic[]=>consumerDiagnostics(consumer,source,options);
 expect(diagnostics()).toEqual([]);
 source+="GROUP.WORLD=2;\nLOCK.CONE=0;\nSAVE_STRINGS.title='title';\nFOREST_BANDS.hi=2;\nwindUniforms.uTime.value='time';\nSAVE_STRINGS.imported('count');\nexport const missing=fogUniforms.undeclared;\n";
 const refused=diagnostics().map(diagnostic=>diagnostic.code);
 expect(refused.filter(code=>code===2322)).toHaveLength(1);
 expect(refused.filter(code=>code===2339)).toHaveLength(1);
 expect(refused.filter(code=>code===2345)).toHaveLength(1);
 expect(refused.filter(code=>code===2540)).toHaveLength(4);
 expect(refused).toHaveLength(7);
});
});
