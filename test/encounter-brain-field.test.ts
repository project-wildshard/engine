import {expect,test} from 'vitest';
import {Vector3} from 'three';
import {Rng} from '@wildshard/format/seededRng';
import {SCRIPT_V2_REVISIONS} from '@wildshard/format/scriptAdmissionV2';
import {parseReturnProjectionV2} from '@wildshard/format/returnProjectionV2';
import {BRAIN_ENTRIES,BRAIN_VERBS,type Brain} from '@wildshard/format/encounterBrain';
import {ReturnProgram} from '../src/shared/game/population/returnProgram';
import {Scope} from '../src/shared/engine/app/scope';
import type {SimHost} from '@wildshard/engine/sim';
import {brainFight,type EncounterPorts} from '../src/server/engine/ai/encounterBrain';
import type {PhasedBossBody} from '../src/server/game/boss/bossPhase';
import {pinnedReturnProjection} from './fixtures/sdk-built/scriptGuests';

// HOST-AUDIT HA18 (format 0.114, lane titan-2) G5, G6, G7: the pieces the Storm Titan's law sequences but the engine
// runs. A cell field (the grass fire: lit, spread, sensed, put out, cleared), lawful movers (the whirlwinds: shown at an
// ease, stepped), and the encounter's prompt, hold, record and toasts. Each is a host port; the brain only says when, in
// its order, so a law moved into the brain keeps the old fight's order of effects (and of draws, where the field draws).
const registry=(values:readonly string[])=>new Map(values.map((name,index)=>[name,index+1] as const));
const SIGNALS=['act','begin','clamp','guard','hit','intro','phase','reset','think','tie','update','victory'];
const VERB_CHANNELS=[0,1,2,3].flatMap(i=>[`verb.${i}`,`verb.${i}.1`,`verb.${i}.2`,`verb.${i}.3`]);
const FIELDS=['arg','flag'],CHANNELS=[...VERB_CHANNELS].sort();
const alias=(names:readonly string[])=>Object.fromEntries(names.map(name=>[name.replaceAll('.',''),name]));
const V=BRAIN_VERBS;
const verb=(i:number,id:number,...args:number[])=>`Do.channel(Channel.verb${i},${id});${args.map((n,k)=>`Do.channel(Channel.verb${i}${k+1},${n});`).join('')}`;
// reset: the field lit at (2, 3), spread and sensed, put out, cleared; begin: mover 1 shown at ease 0.5, mover 0 hidden,
// the movers stepped; phase: the prompt at 6 m labelled 1, the target held at (4, 5), the record kept, line 0 toasted;
// tie: line arg toasted, by the presser's seat
const source=`import {Read,Do,Field,Channel,Signal} from './generated/brainField';
  export function onSignal(signal:i32,value:f64,source:i32):void{
    if(signal==Signal.reset){${verb(0,V.ignite,2,3)}${verb(1,V.fieldStep,1,0.1)}${verb(2,V.fieldOut)}${verb(3,V.fieldClear)}return;}
    if(signal==Signal.begin){${verb(0,V.mover,1,1,0.5)}${verb(1,V.mover,0,0,0)}${verb(2,V.moversStep,1,0.1)}return;}
    if(signal==Signal.phase){${verb(0,V.prompt,6,1)}${verb(1,V.hold,4,5)}${verb(2,V.record)}${verb(3,V.toast,0)}return;}
    if(signal==Signal.tie){Do.channel(Channel.verb0,${V.toast});Do.channel(Channel.verb01,Read.field(0,Field.arg));}}`;
const built=await pinnedReturnProjection({id:'brainField',abi:'2.0',side:'sim',module:`blobs/wasm/${'0'.repeat(64)}.wasm`,source:'behaviour/brain.as',
  binding:{shard:true},pages:1,onFail:'hold',on:['signal'],tick:null,reads:['field','random'],commands:['channel'],
  fields:alias(FIELDS),signals:Object.fromEntries(SIGNALS.map(name=>[name,name])),channels:alias(CHANNELS),stateVersion:1,state:[],params:{}},
  {fields:registry(FIELDS),signals:registry(SIGNALS),channels:registry(CHANNELS)},new Map([['behaviour/brain.as',source]]),{asLineCeiling:24});
const candidate=parseReturnProjectionV2({...(built.candidate as object),bytes:''}),hash=candidate.artifact.hash;
const program={script:{...(built.script as object),module:`blobs/wasm/${hash}.wasm`},bytes:'',v2:candidate};
const BRAIN:Brain={program:'brainField',think:0.1,verbs:4,memory:[],marks:[],views:[],lines:['the grass burns','the cairn is tied'],strikes:[],
  field:{rows:'combat/fire.json',program:'fire.wind'},movers:{rows:'combat/whirls.json',program:'fire.wind',count:2},prompt:{labels:['Tie','Untie']}};

function fight(brain:Brain=BRAIN){
  const scope=new Scope('encounter-brain-field'),stream=new Rng(3),log:string[]=[];
  ReturnProgram.lendModules(scope,new Map([[hash,built.binary]]),[{id:'brain.projection',module:`blobs/wasm/${hash}.wasm`,side:'sim',abi:2,lane:'project',
    pages:1,ioBytes:candidate.artifact.ioBytes,compilerRevision:SCRIPT_V2_REVISIONS.compiler,admissionRevision:SCRIPT_V2_REVISIONS.admission}]);
  const projected=ReturnProgram.native({scope,groundHeightAt:()=>0} as unknown as SimHost,program);
  const king:PhasedBossBody={position:new Vector3(),yaw:0,hp:100,maxHp:100,alive:true,hidden:false,mem:{},attackPhase:-1,scale:1,lookTarget:new Vector3(),lookWeight:0,
    startAttack:()=>undefined,cancelAttack:()=>undefined,setMotion:()=>undefined,place:()=>undefined,headWorld:out=>out.set(0,2,0),applyDamage:()=>true};
  const ports:EncounterPorts<PhasedBossBody>={arena:{floorAt:()=>0,pile:()=>undefined,clear:()=>undefined,drain:()=>undefined,inArena:()=>true,seal:()=>undefined},
    body:{spawn:()=>king,retire:()=>undefined,bind:()=>undefined,ready:()=>undefined},spawnAdd:()=>king,
    player:{position:new Vector3(0,0,60),dash:()=>undefined},hurt:()=>undefined,cut:()=>false,hazard:()=>undefined,rng:()=>stream.next(),feed:()=>undefined,
    views:{},rewardPoint:()=>new Vector3(),respawnPoint:()=>({pos:new Vector3(),yaw:0}),
    field:{ignite:(x,z)=>{log.push(`ignite ${x},${z}`);},spread:dt=>{log.push(`spread ${dt}`);},sense:dt=>{log.push(`sense ${dt}`);},
      out:()=>{log.push('out');},clear:()=>{log.push('clear');}},
    movers:{show:(i,shown,k)=>{log.push(`mover ${i} ${shown} ${k}`);},step:(dt,think)=>{log.push(`movers ${dt} ${think}`);}},
    prompt:(radius,label)=>{log.push(`prompt ${radius} ${label}`);},hold:(x,z)=>{log.push(`hold ${x},${z}`);},record:()=>{log.push('record');},
    toast:line=>{log.push(`toast ${line}`);},state:()=>'fight'};
  const encounter=brainFight({brain,hazards:[],ground:0},projected,stream,ports);
  encounter.restore({version:1,memory:[],king:'king',adds:[],hazards:[],shield:false,hidden:false},()=>king);
  return {scope,log,encounter};
}

test('HA18 (0.114): the brain lights, spreads, senses, puts out and clears its field (G5)',()=>{
  const {scope,log,encounter}=fight();
  try {
    // the step's own dt spreads; the verb's second number is the decision dt it senses on
    encounter.script.update(1/60,0,true);log.length=0;
    encounter.script.reset(0);
    expect(log).toEqual(['ignite 2,3','spread 0','sense 0.1','out','clear']);
  } finally { scope.dispose(); }
});

test('HA18 (0.114): the brain shows and steps its movers (G6)',()=>{
  const {scope,log,encounter}=fight();
  try {
    encounter.script.begin(0);
    expect(log).toEqual(['mover 1 true 0.5','mover 0 false 0','movers 0 0.1']);
  } finally { scope.dispose(); }
});

test('HA18 (0.114): the brain sizes its prompt, holds the target, keeps its record and toasts; a press is its tie (G7)',()=>{
  const {scope,log,encounter}=fight();
  try {
    encounter.script.enterPhase(1);
    expect(log).toEqual(['prompt 6 Untie','hold 4,5','record','toast the grass burns']);
    log.length=0;
    encounter.tie(1);
    expect(log).toEqual(['toast the cairn is tied']);
    expect(BRAIN_ENTRIES.tie).toBe(12);
  } finally { scope.dispose(); }
});
