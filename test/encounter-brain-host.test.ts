import {expect,test} from 'vitest';
import {Vector3} from 'three';
import {Rng} from '@wildshard/format/seededRng';
import {SCRIPT_V2_REVISIONS} from '@wildshard/format/scriptAdmissionV2';
import {parseReturnProjectionV2} from '@wildshard/format/returnProjectionV2';
import type {Brain} from '@wildshard/format/encounterBrain';
import {ReturnProgram} from '../src/shared/game/population/returnProgram';
import {Scope} from '../src/shared/engine/app/scope';
import type {SimHost} from '@wildshard/engine/sim';
import {brainFight} from '../src/server/engine/ai/encounterBrain';
import type {PhasedBossBody,PhasedBossPorts} from '../src/server/game/boss/bossPhase';
import {pinnedReturnProjection} from './fixtures/sdk-built/scriptGuests';

// HOST-AUDIT HA18 (format 0.113): an encounter's in-step brain. Its think steers the body in the step it is called (not
// the next, as a decision row's command would), its draws come off the host's shared stream in program order (so a
// draw after it reads the number the old law left), its memory carries between calls, and a refused call changes
// nothing: no verb, no memory, no draw.
const registry=(values:readonly string[])=>new Map(values.map((name,index)=>[name,index+1] as const));
const SIGNALS=['act','begin','clamp','guard','hit','intro','phase','reset','think','update','victory'];
const FIELDS=['bodyYaw','dt','thinks'],CHANNELS=['thinks','verb.0','verb.0.1','verb.0.2','verb.0.3'];
const signalAlias=Object.fromEntries(SIGNALS.map(name=>[name,name]));
// think: steer at a drawn yaw, speed 2 + dt, turn 3; count the thinks in memory; a second draw past 0.9 refuses the call
const source=`import {Read,Do,Field,Channel,Signal} from './generated/brainFixture';
  export function onSignal(signal:i32,value:f64,source:i32):void{
    if(signal!=Signal.think)return;
    const yaw=Read.random()*6,dt=Read.field(0,Field.dt);
    if(Read.random()>0.9)unreachable();
    Do.channel(Channel.verb0,1);Do.channel(Channel.verb01,yaw);Do.channel(Channel.verb02,2+dt);Do.channel(Channel.verb03,3);
    Do.channel(Channel.thinks,Read.field(0,Field.thinks)+1);}`;
const built=await pinnedReturnProjection({id:'brainFixture',abi:'2.0',side:'sim',module:`blobs/wasm/${'0'.repeat(64)}.wasm`,source:'behaviour/brain.as',
  binding:{shard:true},pages:1,onFail:'hold',on:['signal'],tick:null,reads:['field','random'],commands:['channel'],
  fields:{bodyYaw:'bodyYaw',dt:'dt',thinks:'thinks'},signals:signalAlias,
  channels:{thinks:'thinks',verb0:'verb.0',verb01:'verb.0.1',verb02:'verb.0.2',verb03:'verb.0.3'},stateVersion:1,state:[],params:{}},
  {fields:registry(FIELDS),signals:registry(SIGNALS),channels:registry(CHANNELS)},new Map([['behaviour/brain.as',source]]),{asLineCeiling:12});
const candidate=parseReturnProjectionV2({...(built.candidate as object),bytes:''}),hash=candidate.artifact.hash;
const program={script:{...(built.script as object),module:`blobs/wasm/${hash}.wasm`},bytes:'',v2:candidate};
const BRAIN:Brain={program:'brainFixture',think:0.1,verbs:1,memory:[{field:'thinks',initial:0}],marks:[],views:[],lines:[],strikes:[]};

function body():PhasedBossBody&{motions:number[][]}{
  const motions:number[][]=[];
  return {motions,position:new Vector3(),yaw:0,hp:100,maxHp:100,alive:true,hidden:false,mem:{},attackPhase:-1,scale:1,lookTarget:new Vector3(),lookWeight:0,
    startAttack:()=>undefined,cancelAttack:()=>undefined,setMotion:(yaw,speed,turn=0)=>{motions.push([yaw,speed,turn]);},place:()=>undefined,
    headWorld:out=>out.set(0,2,0),applyDamage:()=>true};
}
function fight(seed:number){
  const scope=new Scope('encounter-brain'),stream=new Rng(seed),king=body();
  ReturnProgram.lendModules(scope,new Map([[hash,built.binary]]),[{id:'brain.projection',module:`blobs/wasm/${hash}.wasm`,side:'sim',abi:2,lane:'project',
    pages:1,ioBytes:candidate.artifact.ioBytes,compilerRevision:SCRIPT_V2_REVISIONS.compiler,admissionRevision:SCRIPT_V2_REVISIONS.admission}]);
  const projected=ReturnProgram.native({scope,groundHeightAt:()=>0} as unknown as SimHost,program);
  const ports={arena:{floorAt:()=>0,pile:()=>undefined,clear:()=>undefined,drain:()=>undefined,inArena:()=>true,seal:()=>undefined},
    body:{spawn:()=>king,retire:()=>undefined,bind:()=>undefined,ready:()=>undefined},spawnAdd:()=>king,
    player:{position:new Vector3(3,0,4),dash:()=>undefined},hurt:()=>undefined,cut:()=>false,hazard:()=>undefined,rng:()=>stream.next(),feed:()=>undefined,
    views:{},rewardPoint:()=>new Vector3(),respawnPoint:()=>({pos:new Vector3(),yaw:0})} satisfies PhasedBossPorts<typeof king>;
  const brain=brainFight({brain:BRAIN,hazards:[],ground:0},projected,stream,ports);
  brain.restore({version:1,memory:[0],king:'king',adds:[],hazards:[],shield:false,hidden:false},()=>king);
  return {scope,stream,king,brain};
}

test('HA18 (0.113): a brain steers its body in the step it thinks, from the shared stream in order',()=>{
  const twin=new Rng(7),{scope,stream,king,brain}=fight(7);
  try {
    brain.brain.think(king,{dt:0.1,player:new Vector3()});
    // the steer landed in this call, not the next step
    const first=twin.next()*6;twin.next();
    expect(king.motions).toEqual([[first,2.1,3]]);
    // the stream stands after the brain's two draws: the next consumer reads what the old law left it
    expect(stream.next()).toBe(twin.next());
    brain.brain.think(king,{dt:0.1,player:new Vector3()});
    expect(brain.lane.memory()).toEqual([2]);
  } finally { scope.dispose(); }
});

test('HA18 (0.113): a refused brain call changes nothing: no verb, no memory, no draw',()=>{
  // find a seed whose second draw refuses the first think
  let seed=1;for(;seed<1000;seed++){const probe=new Rng(seed);probe.next();if(probe.next()>0.9)break;}
  const twin=new Rng(seed),{scope,stream,king,brain}=fight(seed);
  try {
    brain.brain.think(king,{dt:0.1,player:new Vector3()});
    expect(king.motions).toEqual([]);
    expect(brain.lane.memory()).toEqual([0]);
    expect(stream.next()).toBe(twin.next());
  } finally { scope.dispose(); }
});
