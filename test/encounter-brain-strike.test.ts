import {expect,test} from 'vitest';
import {Vector3} from 'three';
import {Rng} from '@wildshard/format/seededRng';
import {BRAIN_VERBS as V,brainFields,type Brain} from '@wildshard/format/encounterBrain';
import {brainFight,type BrainProgram,type EncounterPorts} from '../src/server/engine/ai/encounterBrain';
import type {PhasedBossBody} from '../src/server/game/boss/bossPhase';
import type {BossState} from '../src/shared/engine/ai/BossBrain';

// HOST-AUDIT HA18 (format 0.114, lane titan-3): the Titan's law lands contacts from a point (the spear where it struck,
// a rider's lane, a chain's landing), each with its toast and some with a throw from the saddle: the `strike` verb and
// the `more` after it. Its life reads the seal and the encounter's state: a brain with a threshold (`prompt`) answers
// `seal` after the host sealed, and reads `boss` (and the weather's `flash`) in every call.
const BRAIN:Brain={program:'strike',think:0.1,verbs:6,memory:[],marks:[],views:[],lines:['The Sky Spear','Chain lightning'],strikes:['spear','chain'],
  mount:true,weather:{strike:'strike',clearing:'clearing'},prompt:{labels:['tie']}};

function fight(){
  const log:string[]=[],seat={on:true},boss={state:'armed' as BossState},calls:{signal:string;boss:number|undefined;flash:number|undefined}[]=[];
  let land=true;
  // a program written in the test: the update entry strikes twice (the spear throws, the chain does not)
  const program:BrainProgram={prepare:(signal,observations)=>{
    calls.push({signal,boss:observations['boss'],flash:observations['flash']});
    const verbs=signal==='update'?[[V.strike,0,1,2,3,40],[V.more,0,1],[V.strike,1,4,5,6,18],[V.more,1,0]]:[];
    const values:Record<string,number>={};
    verbs.forEach((verb,i)=>{values[`verb.${i}`]=verb[0]??0;verb.slice(1).forEach((value,k)=>{values[`verb.${i}.${k+1}`]=value;});});
    return {values,accept:()=>undefined};
  }};
  const none=():PhasedBossBody=>{throw new Error('no body');};
  const ports:EncounterPorts<PhasedBossBody>={arena:{floorAt:()=>0,pile:()=>undefined,clear:()=>undefined,drain:()=>undefined,inArena:()=>true,seal:on=>{log.push(`seal ${on}`);}},
    body:{spawn:none,retire:()=>undefined,bind:()=>undefined,ready:()=>undefined},spawnAdd:none,
    player:{position:new Vector3(),dash:()=>undefined},hurt:()=>undefined,cut:()=>false,hazard:()=>undefined,rng:()=>0,feed:()=>undefined,
    views:{},rewardPoint:()=>new Vector3(),respawnPoint:()=>({pos:new Vector3(),yaw:0}),
    mount:{mounted:()=>seat.on,dismount:()=>{log.push('dismount');seat.on=false;},steed:()=>undefined},
    weather:{storm:()=>true,flash:()=>0.5,bolt:()=>undefined,sky:()=>undefined},
    prompt:()=>undefined,state:()=>boss.state,
    contact:(strike,from,damage,line)=>{log.push(`contact ${strike} ${from.toArray().join(',')} ${damage} ${line}`);return land;}};
  return {log,calls,boss,seat,set land(on:boolean){land=on;},encounter:brainFight({brain:BRAIN,hazards:[],ground:0},program,new Rng(1),ports)};
}

test('HA18 (0.114): a strike lands from its point with its toast, and throws from the saddle only when it lands and asks to',()=>{
  const f=fight();
  f.encounter.script.update(1/60,0,true);
  expect(f.log).toEqual(['contact spear 1,2,3 40 The Sky Spear','dismount','contact chain 4,5,6 18 Chain lightning']);
  f.log.length=0;f.seat.on=true;f.land=false;
  f.encounter.script.update(1/60,0,true);
  expect(f.log).toEqual(['contact spear 1,2,3 40 The Sky Spear','contact chain 4,5,6 18 Chain lightning']);
});

test('HA18 (0.114): a threshold brain hears the seal after the host, and reads the encounter state and the flash',()=>{
  const f=fight();
  f.boss.state='intro';
  f.encounter.script.seal(true);
  expect(f.log).toEqual(['seal true']);
  expect(f.calls).toEqual([{signal:'seal',boss:2,flash:0.5}]);
  expect(brainFields(BRAIN).slice(-3)).toEqual(['storm','flash','boss']);
  // a brain without a prompt hears no seal and reads no state
  const {prompt:_prompt,...plain}=BRAIN;
  expect(brainFields(plain)).not.toContain('boss');
});
