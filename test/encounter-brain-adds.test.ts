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

// HOST-AUDIT HA18 (format 0.114, lane titan-2) G2: adds the brain drives (the Storm Titan's riders). Their bodies are the
// host's (the patrol steers them by their memory); their law is the brain's: `track` gives it each add's x and z, the
// `addMark` verb writes an add's memory mark (what its steering reads), and a hit on an add asks the brain's `hit` entry
// with `flag` the add's handle + 1 and `arg` the hit body's scale, its `multiplier` the add's share of the damage.
const registry=(values:readonly string[])=>new Map(values.map((name,index)=>[name,index+1] as const));
const SIGNALS=['act','begin','clamp','guard','hit','intro','phase','reset','think','update','victory'];
const VERB_CHANNELS=['verb.0','verb.0.1','verb.0.2','verb.0.3','verb.0.4'];
const FIELDS=['add.1.x','add.1.z','arg','flag'],CHANNELS=[...VERB_CHANNELS].sort();
const alias=(names:readonly string[])=>Object.fromEntries(names.map(name=>[name.replaceAll('.',''),name]));
const V=BRAIN_VERBS;
// reset: two adds stood (handles 0 and 1); think: add 1's mark 0 is its x plus 10 times its z; hit: the share is
// handle * 10 + scale for an add, whole for the body
const source=`import {Read,Do,Field,Channel,Signal} from './generated/brainAdds';
  export function onSignal(signal:i32,value:f64,source:i32):void{
    if(signal==Signal.reset){Do.channel(Channel.verb0,${V.add});Do.channel(Channel.verb01,0);Do.channel(Channel.verb02,3);Do.channel(Channel.verb03,4);return;}
    if(signal==Signal.think){Do.channel(Channel.verb0,${V.addMark});Do.channel(Channel.verb01,1);Do.channel(Channel.verb02,0);
      Do.channel(Channel.verb03,Read.field(0,Field.add1x)+10*Read.field(0,Field.add1z));return;}
    if(signal==Signal.hit){const flag=Read.field(0,Field.flag);
      Do.channel(Channel.verb0,${V.multiplier});Do.channel(Channel.verb01,flag>0?(flag-1)*10+Read.field(0,Field.arg):1);}}`;
const built=await pinnedReturnProjection({id:'brainAdds',abi:'2.0',side:'sim',module:`blobs/wasm/${'0'.repeat(64)}.wasm`,source:'behaviour/brain.as',
  binding:{shard:true},pages:1,onFail:'hold',on:['signal'],tick:null,reads:['field','random'],commands:['channel'],
  fields:alias(FIELDS),signals:Object.fromEntries(SIGNALS.map(name=>[name,name])),channels:alias(CHANNELS),stateVersion:1,state:[],params:{}},
  {fields:registry(FIELDS),signals:registry(SIGNALS),channels:registry(CHANNELS)},new Map([['behaviour/brain.as',source]]),{asLineCeiling:16});
const candidate=parseReturnProjectionV2({...(built.candidate as object),bytes:''}),hash=candidate.artifact.hash;
const program={script:{...(built.script as object),module:`blobs/wasm/${hash}.wasm`},bytes:'',v2:candidate};
const BRAIN:Brain={program:'brainAdds',think:0.1,verbs:1,memory:[],marks:['tx'],views:[],lines:[],strikes:[],track:true};

function body(x:number,z:number):PhasedBossBody{
  return {position:new Vector3(x,0,z),yaw:0,hp:100,maxHp:100,alive:true,hidden:false,mem:{},attackPhase:-1,scale:1,lookTarget:new Vector3(),lookWeight:0,
    startAttack:()=>undefined,cancelAttack:()=>undefined,setMotion:()=>undefined,place:()=>undefined,headWorld:out=>out.set(0,2,0),applyDamage:()=>true};
}
function fight(){
  const scope=new Scope('encounter-brain-adds'),stream=new Rng(3),king=body(0,0),riders:PhasedBossBody[]=[];
  ReturnProgram.lendModules(scope,new Map([[hash,built.binary]]),[{id:'brain.projection',module:`blobs/wasm/${hash}.wasm`,side:'sim',abi:2,lane:'project',
    pages:1,ioBytes:candidate.artifact.ioBytes,compilerRevision:SCRIPT_V2_REVISIONS.compiler,admissionRevision:SCRIPT_V2_REVISIONS.admission}]);
  const projected=ReturnProgram.native({scope,groundHeightAt:()=>0} as unknown as SimHost,program);
  const ports:EncounterPorts<PhasedBossBody>={arena:{floorAt:()=>0,pile:()=>undefined,clear:()=>undefined,drain:()=>undefined,inArena:()=>true,seal:()=>undefined},
    body:{spawn:()=>king,retire:()=>undefined,bind:()=>undefined,ready:()=>undefined},
    spawnAdd:(_i,x,z)=>{const rider=body(x,z);riders.push(rider);return rider;},
    player:{position:new Vector3(0,0,60),dash:()=>undefined},hurt:()=>undefined,cut:()=>false,hazard:()=>undefined,rng:()=>stream.next(),feed:()=>undefined,
    views:{},rewardPoint:()=>new Vector3(),respawnPoint:()=>({pos:new Vector3(),yaw:0})};
  const encounter=brainFight({brain:BRAIN,hazards:[],ground:0},projected,stream,ports);
  encounter.restore({version:1,memory:[],king:'king',adds:[],hazards:[],shield:false,hidden:false},()=>king);
  return {scope,king,riders,encounter};
}

test('HA18 (0.114): the brain reads its adds where they are, marks their steering and weighs their hits (G2)',()=>{
  const {scope,king,riders,encounter}=fight();
  try {
    encounter.script.reset(0);encounter.script.reset(0);
    const [, second]=riders;
    if(second===undefined)throw new Error('two adds');
    second.position.set(7,0,-2);
    encounter.brain.think(king,{dt:0.1,player:new Vector3()});
    expect(second.mem).toEqual({tx:7-20});
    expect(riders[0]?.mem).toEqual({});
    expect(encounter.addShare(second,2.5,new Vector3(7,1,-2))).toBe(12.5);
    expect(encounter.addShare(riders[0] as PhasedBossBody,2.5,new Vector3())).toBe(2.5);
    expect(()=>encounter.addShare(king,1,new Vector3())).toThrow(/not one of its adds/u);
  } finally { scope.dispose(); }
});
