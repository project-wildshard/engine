import {expect,test} from 'vitest';
import {Vector3} from 'three';
import {Rng} from '@wildshard/format/seededRng';
import {SCRIPT_V2_REVISIONS} from '@wildshard/format/scriptAdmissionV2';
import {parseReturnProjectionV2} from '@wildshard/format/returnProjectionV2';
import {BRAIN_VERBS,type Brain} from '@wildshard/format/encounterBrain';
import {ReturnProgram} from '../src/shared/game/population/returnProgram';
import {Scope} from '../src/shared/engine/app/scope';
import type {SimHost} from '@wildshard/engine/sim';
import {brainFight,type EncounterPorts} from '../src/server/engine/ai/encounterBrain';
import type {PhasedBossBody} from '../src/server/game/boss/bossPhase';
import {pinnedReturnProjection} from './fixtures/sdk-built/scriptGuests';

// HOST-AUDIT HA18 (format 0.114, lane titan-2): the pieces a fight whose body is no creature needs (the Storm Titan's),
// each a generic port on the brain encounter. G3 and G4: the target's mount (its `mounted` field, `dismount`, `steed`)
// and the weather (its `storm` field, `bolt`, `sky`). A brain reads them as fields in the call and writes them as verbs,
// applied in the order written over the host's ports; a brain that names neither keeps its frame and its ports.
const registry=(values:readonly string[])=>new Map(values.map((name,index)=>[name,index+1] as const));
const SIGNALS=['act','begin','clamp','guard','hit','intro','phase','reset','think','update','victory'];
const VERB_CHANNELS=[0,1,2,3].flatMap(i=>[`verb.${i}`,`verb.${i}.1`,`verb.${i}.2`]);
const FIELDS=['mounted','seen','storm'],CHANNELS=['seen',...VERB_CHANNELS].sort();
const alias=(names:readonly string[])=>Object.fromEntries(names.map(name=>[name.replaceAll('.',''),name]));
const V=BRAIN_VERBS;
// think: remember what it read (seen = seen * 10 + mounted * 2 + storm); thrown from the saddle when mounted, else the
// mount steadied; the mount steadied by -0.25; a bolt at (5, -7); the sky cleared
const source=`import {Read,Do,Field,Channel,Signal} from './generated/brainPieces';
  export function onSignal(signal:i32,value:f64,source:i32):void{
    if(signal!=Signal.think)return;
    const m=Read.field(0,Field.mounted),st=Read.field(0,Field.storm);
    Do.channel(Channel.seen,Read.field(0,Field.seen)*10+m*2+st);
    if(m==1){Do.channel(Channel.verb0,${V.dismount});}else{Do.channel(Channel.verb0,${V.steed});Do.channel(Channel.verb01,0.5);}
    Do.channel(Channel.verb1,${V.steed});Do.channel(Channel.verb11,-0.25);
    Do.channel(Channel.verb2,${V.bolt});Do.channel(Channel.verb21,5);Do.channel(Channel.verb22,-7);
    Do.channel(Channel.verb3,${V.sky});}`;
const built=await pinnedReturnProjection({id:'brainPieces',abi:'2.0',side:'sim',module:`blobs/wasm/${'0'.repeat(64)}.wasm`,source:'behaviour/brain.as',
  binding:{shard:true},pages:1,onFail:'hold',on:['signal'],tick:null,reads:['field','random'],commands:['channel'],
  fields:alias(FIELDS),signals:Object.fromEntries(SIGNALS.map(name=>[name,name])),channels:alias(CHANNELS),stateVersion:1,state:[],params:{}},
  {fields:registry(FIELDS),signals:registry(SIGNALS),channels:registry(CHANNELS)},new Map([['behaviour/brain.as',source]]),{asLineCeiling:16});
const candidate=parseReturnProjectionV2({...(built.candidate as object),bytes:''}),hash=candidate.artifact.hash;
const program={script:{...(built.script as object),module:`blobs/wasm/${hash}.wasm`},bytes:'',v2:candidate};
const PLAIN:Brain={program:'brainPieces',think:0.1,verbs:4,memory:[{field:'seen',initial:0}],marks:[],views:[],lines:[],strikes:[]};
const BRAIN:Brain={...PLAIN,mount:true,weather:{strike:'events/lightning',clearing:'weather/clear'}};

function body():PhasedBossBody{
  return {position:new Vector3(),yaw:0,hp:100,maxHp:100,alive:true,hidden:false,mem:{},attackPhase:-1,scale:1,lookTarget:new Vector3(),lookWeight:0,
    startAttack:()=>undefined,cancelAttack:()=>undefined,setMotion:()=>undefined,place:()=>undefined,headWorld:out=>out.set(0,2,0),applyDamage:()=>true};
}
function fight(brain:Brain,lend:{mount?:boolean;weather?:boolean}={mount:true,weather:true}){
  const scope=new Scope('encounter-brain-pieces'),stream=new Rng(3),king=body(),log:string[]=[],seat={on:true},sky={storm:true};
  ReturnProgram.lendModules(scope,new Map([[hash,built.binary]]),[{id:'brain.projection',module:`blobs/wasm/${hash}.wasm`,side:'sim',abi:2,lane:'project',
    pages:1,ioBytes:candidate.artifact.ioBytes,compilerRevision:SCRIPT_V2_REVISIONS.compiler,admissionRevision:SCRIPT_V2_REVISIONS.admission}]);
  const projected=ReturnProgram.native({scope,groundHeightAt:()=>0} as unknown as SimHost,program);
  const ports:EncounterPorts<typeof king>={arena:{floorAt:()=>0,pile:()=>undefined,clear:()=>undefined,drain:()=>undefined,inArena:()=>true,seal:()=>undefined},
    body:{spawn:()=>king,retire:()=>undefined,bind:()=>undefined,ready:()=>undefined},spawnAdd:()=>king,
    player:{position:new Vector3(3,0,4),dash:()=>undefined},hurt:()=>undefined,cut:()=>false,hazard:()=>undefined,rng:()=>stream.next(),feed:()=>undefined,
    views:{},rewardPoint:()=>new Vector3(),respawnPoint:()=>({pos:new Vector3(),yaw:0}),
    ...(lend.mount===true?{mount:{mounted:()=>seat.on,dismount:()=>{log.push('dismount');seat.on=false;},steed:amount=>{log.push(`steed ${amount}`);}}}:{}),
    ...(lend.weather===true?{weather:{storm:()=>sky.storm,flash:()=>0,bolt:(x,z)=>{log.push(`bolt ${x},${z}`);},sky:()=>{log.push('sky');sky.storm=false;}}}:{})};
  const encounter=brainFight({brain,hazards:[],ground:0},projected,stream,ports);
  encounter.restore({version:1,memory:[0],king:'king',adds:[],hazards:[],shield:false,hidden:false},()=>king);
  return {scope,king,encounter,log};
}

test('HA18 (0.114): a brain reads the mount and the storm and writes its verbs in order (G3, G4)',()=>{
  const {scope,king,encounter,log}=fight(BRAIN);
  try {
    encounter.brain.think(king,{dt:0.1,player:new Vector3()});
    expect(log).toEqual(['dismount','steed -0.25','bolt 5,-7','sky']);
    // it read the seat and the storm as they stood when called: mounted (2) in a storm (1)
    expect(encounter.lane.memory()).toEqual([3]);
    log.length=0;
    encounter.brain.think(king,{dt:0.1,player:new Vector3()});
    // thrown and the sky cleared: neither field is set, so the mount is steadied instead
    expect(log).toEqual(['steed 0.5','steed -0.25','bolt 5,-7','sky']);
    expect(encounter.lane.memory()).toEqual([30]);
  } finally { scope.dispose(); }
});

test('HA18 (0.114): a mount or weather the brain names must be lent, and a brain naming neither keeps its frame',()=>{
  expect(()=>fight(BRAIN,{weather:true})).toThrow(/mount it was not lent/u);
  expect(()=>fight(BRAIN,{mount:true})).toThrow(/weather it was not lent/u);
  // lent both anyway, a plain brain is given neither field: its module (which reads them) is refused, nothing applied
  const {scope,king,encounter,log}=fight(PLAIN);
  try {
    encounter.brain.think(king,{dt:0.1,player:new Vector3()});
    expect(log).toEqual([]);
    expect(encounter.lane.memory()).toEqual([0]);
  } finally { scope.dispose(); }
});
