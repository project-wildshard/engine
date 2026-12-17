// oxlint-disable-next-line import/no-unassigned-import -- The sim's Math goes in before any module body runs.
import '../../../src/shared/engine/core/portableMathFirst';
// oxlint-disable-next-line import/no-nodejs-modules -- Assert real movement and fresh native replay.
import assert from 'node:assert/strict';
// oxlint-disable-next-line import/no-nodejs-modules -- Use the admitted repository physics bytes.
import {readFileSync} from 'node:fs';
import * as v from 'valibot';
import {loadRapier} from '../../../src/shared/engine/physics/rapier';
import {snapshotSimHost,serializeSimSnapshot} from '../../../src/shared/engine/sim/snapshot';
import {runNativeHeadlessTape} from '../../../src/shared/host/headlessTape';
import type {HeadlessCommand} from '../../../src/shared/host/tickProtocol';
import {createNativeProofResident} from '../../../src/test/game/headlessNative';
import {prepareHeadlessRuntime,StealthObservationSchema as State} from '../plains-stealth-native';
import {beginFolderSession} from './folderSession';
import { leadPlayer } from '@wildshard/engine/sim/leadPlayer';

// HOST-AUDIT HA20 (lane f114-pins2): Nalati r27 hides on `actors/senses`. A real walk into the tall grass, the real crouch
// input and the walk out decide hidden or seen on the senses host; fresh inputs and an earned hidden checkpoint replay it.
const session=await beginFolderSession('nalati-grasslands','nalati-stealth'),{product,assets}=session;
let replay:Awaited<ReturnType<typeof session.ready>>|undefined;
const resident=await createNativeProofResident({product,assets,shard:product.shardfile,
  rapier:await loadRapier(readFileSync('public/assets/physics/rapier.wasm'))},prepareHeadlessRuntime).catch(async(error:unknown)=>{
  const worker=await session.ready();await worker.dispose();throw error;
});
const frames:HeadlessCommand[][]=[];
const player=(fields:{crouch?:boolean}={}):HeadlessCommand=>({kind:'player',moveX:0,moveZ:0,yaw:0,commandVersion:1,
  steer:{keyX:0,keyY:0,stickX:0,stickY:0},...(fields.crouch===undefined?{}:{crouch:fields.crouch})});
try{
  const owner=resident.host.adapters.get('nalati.stealth');assert.ok(owner);
  const state=()=>{const saved=owner.snapshot();assert.equal(typeof saved,'string');if(typeof saved!=='string')throw new Error('Missing native stealth state');return v.parse(State,JSON.parse(saved));};
  const step=(commands:readonly HeadlessCommand[]):void=>{
    const actual=commands.map(command=>{
      if(command.kind!=='player'||command.commandVersion===1)return command;
      const c=Math.cos(command.yaw),s=Math.sin(command.yaw),clamp=(n:number)=>Math.max(-1,Math.min(1,n));
      return {...command,commandVersion:1 as const,steer:{keyX:0,keyY:0,stickX:clamp(command.moveX*c-command.moveZ*s),stickY:clamp(-command.moveX*s-command.moveZ*c)}};
    });
    frames.push(structuredClone(actual));resident.step(actual);
  };
  const advance=(ticks:number,commands:readonly HeadlessCommand[]=[]):void=>{for(let tick=0;tick<ticks;tick++)step(commands);};
  advance(60);assert.equal(state().grass,0);assert.equal(state().hidden,false);
  runNativeHeadlessTape(resident.host,step,()=>resident.effects,{version:1,observe:[],segments:[{id:'walk-through-camp-gate-to-grass',ticks:3600,commands:[],
    route:[{x:20,z:216},{x:40,z:218},{x:60,z:214},{x:66,z:209.5},{x:60,z:205},{x:45,z:205},{x:34,z:198}]}]});
  advance(60);const standing=state();assert.ok(standing.grass>0,'the walk reaches the real tall grass');
  assert.equal(standing.crouching,false);assert.equal(standing.hidden,false,'upright in the grass is seen');
  advance(180,[player({crouch:true})]);const hidden=state();assert.equal(hidden.crouching,true,'the real crouch input crouches the server player');
  assert.equal(hidden.hidden,true,'crouched in the tall grass is hidden');assert.equal(leadPlayer(resident.host).health.alive,true);
  const checkpoint=serializeSimSnapshot(snapshotSimHost(resident.host)),checkpointTick=frames.length;
  advance(60,[player()]);assert.equal(state().crouching,false);assert.equal(state().hidden,false,'standing again is seen');
  advance(60,[player({crouch:true})]);assert.equal(state().hidden,true,'and crouching again hides');
  runNativeHeadlessTape(resident.host,step,()=>resident.effects,{version:1,observe:[],segments:[{id:'leave-real-grass-through-gate',ticks:2400,commands:[],
    route:[{x:45,z:205},{x:60,z:205},{x:66,z:209.5}]}]});
  advance(120,[player({crouch:true})]);const out=state();assert.equal(out.crouching,true);assert.equal(out.grass,0);
  assert.equal(out.hidden,false,'crouched outside the grass is seen');
  const prefix=frames.slice(0,checkpointTick),suffix=frames.slice(checkpointTick),report=runNativeHeadlessTape(resident.host,commands=>resident.step(commands),()=>resident.effects,
    {version:1,observe:['nalati.stealth'],segments:[{id:'after-stealth-walk',ticks:1,commands:[]}]});
  const seen=(observation:{adapters:readonly {id:string;state:unknown}[]}|undefined)=>observation?.adapters.find(row=>row.id==='nalati.stealth')?.state;
  replay=await session.ready();
  const repeated=await replay.verbTape({version:1,observe:['nalati.stealth'],segments:[
    {id:'captured-inputs-to-hidden',ticks:prefix.length,commands:[],frames:prefix},
    {id:'captured-inputs-after-hidden',ticks:suffix.length,commands:[],frames:suffix},{id:'after-stealth-walk',ticks:1,commands:[]},
  ]});
  assert.deepEqual(JSON.parse(String(seen(repeated.observations[0]))),hidden,'fresh inputs reproduce the hidden crouch in the grass');
  assert.deepEqual(repeated.observations.at(-1),report.observations[0],'fresh inputs reproduce grass, cover, crouch and the herds\' awareness');
  await replay.dispose();replay=undefined;
  const restored=await beginFolderSession('nalati-grasslands','nalati-stealth',checkpoint);replay=await restored.ready();
  const continuation=await replay.verbTape({version:1,observe:['nalati.stealth'],segments:[
    {id:'stand-crouch-and-leave-grass',ticks:suffix.length,commands:[],frames:suffix},{id:'after-stealth-walk',ticks:1,commands:[]},
  ]});
  assert.deepEqual(continuation.observations.at(-1),report.observations[0],'an earned hidden checkpoint continues the same crouch, cover and world');
  assert.equal(replay.quarantined,false);
  console.info(JSON.stringify({story:'native-stealth',inputs:frames.length,checkpointTick,notice:hidden.notice,grass:hidden.grass}));
}finally{resident.dispose();replay??=await session.ready();await replay.dispose();}
