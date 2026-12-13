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

// HOST-AUDIT HA18 (format 0.114, lane titan-2) G1: a posed body, for a fight whose body is no creature (the Storm Titan's
// cloud). The engine stands and poses it (`pose` by channel index, `hidden`), finds its weak point for the arrows (a ray
// sphere at the body's focus, `closed` or `open` radius by the `heart` verb, none while the heart is -1) and locks on from
// the row's range; its health is the brain's: every arrow is the `hit` entry (`arg` the damage, the hit point), and the
// brain's `hp` verb publishes what is left, which `BossScript` reads.
const registry=(values:readonly string[])=>new Map(values.map((name,index)=>[name,index+1] as const));
const SIGNALS=['act','begin','clamp','guard','hit','intro','phase','reset','think','update','victory'];
const VERB_CHANNELS=[0,1,2].flatMap(i=>[`verb.${i}`,`verb.${i}.1`,`verb.${i}.2`]);
const FIELDS=['arg','headY','hitY','hp','present'],CHANNELS=[...VERB_CHANNELS].sort();
const alias=(names:readonly string[])=>Object.fromEntries(names.map(name=>[name.replaceAll('.',''),name]));
const V=BRAIN_VERBS;
// reset: shown, pose channel 1 to the focus height, the heart open; begin: the heart shut; victory: no target;
// hit: hp less the damage, doubled when the arrow struck above the focus (a weighed hit, read off the hit point)
const source=`import {Read,Do,Field,Channel,Signal} from './generated/brainPosed';
  export function onSignal(signal:i32,value:f64,source:i32):void{
    if(signal==Signal.reset){
      Do.channel(Channel.verb0,${V.hidden});Do.channel(Channel.verb01,0);
      Do.channel(Channel.verb1,${V.pose});Do.channel(Channel.verb11,1);Do.channel(Channel.verb12,Read.field(0,Field.headY));
      Do.channel(Channel.verb2,${V.heart});Do.channel(Channel.verb21,1);return;}
    if(signal==Signal.begin){Do.channel(Channel.verb0,${V.heart});Do.channel(Channel.verb01,0);return;}
    if(signal==Signal.victory){Do.channel(Channel.verb0,${V.heart});Do.channel(Channel.verb01,-1);return;}
    if(signal==Signal.hit){
      const above=Read.field(0,Field.hitY)>Read.field(0,Field.headY)?2.0:1.0;
      Do.channel(Channel.verb0,${V.hp});Do.channel(Channel.verb01,Read.field(0,Field.hp)-Read.field(0,Field.arg)*above);}}`;
const built=await pinnedReturnProjection({id:'brainPosed',abi:'2.0',side:'sim',module:`blobs/wasm/${'0'.repeat(64)}.wasm`,source:'behaviour/brain.as',
  binding:{shard:true},pages:1,onFail:'hold',on:['signal'],tick:null,reads:['field','random'],commands:['channel'],
  fields:alias(FIELDS),signals:Object.fromEntries(SIGNALS.map(name=>[name,name])),channels:alias(CHANNELS),stateVersion:1,state:[],params:{}},
  {fields:registry(FIELDS),signals:registry(SIGNALS),channels:registry(CHANNELS)},new Map([['behaviour/brain.as',source]]),{asLineCeiling:24});
const candidate=parseReturnProjectionV2({...(built.candidate as object),bytes:''}),hash=candidate.artifact.hash;
const program={script:{...(built.script as object),module:`blobs/wasm/${hash}.wasm`},bytes:'',v2:candidate};
const BRAIN:Brain={program:'brainPosed',think:0.1,verbs:3,memory:[],marks:[],views:[],lines:[],strikes:[],
  body:{kind:'posed',specimen:'models/cloud-specimen.json',pose:['bend','lift'],hp:400,closed:2,open:5,lock:120}};

function fight(){
  const scope=new Scope('encounter-brain-posed'),stream=new Rng(3),log:string[]=[],focus=new Vector3(0,30,0);
  ReturnProgram.lendModules(scope,new Map([[hash,built.binary]]),[{id:'brain.projection',module:`blobs/wasm/${hash}.wasm`,side:'sim',abi:2,lane:'project',
    pages:1,ioBytes:candidate.artifact.ioBytes,compilerRevision:SCRIPT_V2_REVISIONS.compiler,admissionRevision:SCRIPT_V2_REVISIONS.admission}]);
  const projected=ReturnProgram.native({scope,groundHeightAt:()=>0} as unknown as SimHost,program);
  const none=():PhasedBossBody=>{ throw new Error('a posed fight spawns no creature'); };
  const ports:EncounterPorts<PhasedBossBody>={arena:{floorAt:()=>0,pile:()=>undefined,clear:()=>undefined,drain:()=>undefined,inArena:()=>true,seal:()=>undefined},
    body:{spawn:none,retire:()=>undefined,bind:()=>undefined,ready:()=>undefined},spawnAdd:none,
    player:{position:new Vector3(0,0,60),dash:()=>undefined},hurt:()=>undefined,cut:()=>false,hazard:()=>undefined,rng:()=>stream.next(),feed:()=>undefined,
    views:{},rewardPoint:()=>new Vector3(),respawnPoint:()=>({pos:new Vector3(),yaw:0}),
    posed:{show:on=>{log.push(`show ${on}`);},pose:(channel,value)=>{log.push(`pose ${channel} ${value}`);},focus:out=>out.copy(focus)}};
  return {scope,log,focus,encounter:brainFight({brain:BRAIN,hazards:[],ground:0},projected,stream,ports)};
}
const eye=new Vector3(0,30,60),at=(y:number)=>new Vector3(0,y,0).sub(eye).normalize();

test('HA18 (0.114): a posed body stands, poses and opens its heart by the brain\'s verbs; the arrows find the heart (G1)',()=>{
  const {scope,log,encounter}=fight();
  try {
    expect(encounter.heart.target(eye,at(30),400)).toBeNull();
    encounter.script.reset(0);
    expect(log).toEqual(['show true','pose lift 30']);
    // open: radius 5, so an arrow aimed 4 m above the focus finds it, a headshot
    const open=encounter.heart.target(eye,at(34),400);
    expect(open).toMatchObject({open:true});
    expect(open?.distance).toBeGreaterThan(55);expect(open?.distance).toBeLessThan(58);
    expect(encounter.heart.lock()).toMatchObject({range:120});
    encounter.script.begin(0);
    // shut: radius 2, the same arrow misses; one at the focus lands (from below the centre, so not doubled)
    expect(encounter.heart.target(eye,at(34),400)).toBeNull();
    const shut=encounter.heart.target(eye,at(29.5),400);
    expect(shut).toMatchObject({open:false});
    expect(encounter.script.hpFrac).toBe(1);
    if(shut===null)throw new Error('missed');
    expect(encounter.heart.strike(40,shut.point)).toBe(false);
    expect(encounter.script.hpFrac).toBe(0.9);
    expect(encounter.heart.strike(360,new Vector3(0,30.5,0))).toBe(true);
    expect(encounter.script.dead).toBe(true);
    // no target at all once the brain says so
    encounter.script.victory();
    expect(encounter.heart.target(eye,at(30),400)).toBeNull();
    expect(encounter.heart.lock()).toBeNull();
  } finally { scope.dispose(); }
});

test('HA18 (0.114): a posed body\'s health and heart ride the continuation',()=>{
  const a=fight();
  try {
    a.encounter.script.reset(0);a.encounter.heart.strike(100,new Vector3(0,29,0));
    const saved=JSON.parse(JSON.stringify(a.encounter.continuation(()=>'none')));
    const b=fight();
    try {
      b.encounter.restore(saved,()=>null);
      expect(b.encounter.script.hpFrac).toBe(0.75);
      expect(b.encounter.heart.target(eye,at(34),400)).toMatchObject({open:true});
    } finally { b.scope.dispose(); }
  } finally { a.scope.dispose(); }
});
