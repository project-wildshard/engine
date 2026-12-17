import * as v from 'valibot';
import {nativeGroupCollection} from '../../src/server/game/shardfile/groupRuntime';
import {hostWorldSenses} from '../../src/server/game/shardfile/worldSenses';
import type {PrepareHeadlessRuntime} from '../../src/server/host/headlessRuntime';
import {prepareFolderPlan as prepareNalati} from '../../src/test/game/headlessNative';
import { leadPlayer } from '@wildshard/engine/sim/leadPlayer';

const finite=v.pipe(v.number(),v.finite()),truth=v.boolean();
/** What the observer reads off the world each time it is asked: never state of its own. */
export const StealthObservationSchema=v.strictObject({hidden:truth,notice:v.nullable(finite),crouching:truth,grass:finite,
  awareness:finite,herds:v.array(finite),packs:v.array(finite)});

/** HOST-AUDIT HA20 (lane f114-pins2): Nalati r27 hides on `actors/senses` and ships no `player/stealth`, so the proof
 *  observes what the world itself decides from real inputs: the senses host's tall-grass cover (hidden or seen), the
 *  player's server crouch, the actual native grass, and the living herds' and packs' own awareness of the player. The
 *  observer only reads; its snapshot is the world's, and restoring it checks it is one. */
export const prepareHeadlessRuntime:PrepareHeadlessRuntime=async preparation=>{
  const base=await prepareNalati(preparation);
  return {...base,install:(host,context)=>{
    base.install(host,context);
    const groups=nativeGroupCollection(host,'nalati.groups'),grass=groups.environment;
    if(grass===undefined)throw new Error('Stealth requires actual native grass');
    const observe=()=>{
      const senses=hostWorldSenses(host);if(senses===undefined)throw new Error('Nalati hides on actors/senses');
      const lead=leadPlayer(host),notice=senses.cover(lead),{x,z}=lead.position;
      const herds=groups.herds.map(herd=>Math.max(0,...herd.members.filter(member=>member.alive&&member!==herd.ridden).map(member=>member.mem['aw']??0)));
      const packs=groups.packs.map(pack=>pack.members.some(member=>member.alive)?pack.awareness:0);
      return {hidden:notice!==undefined,notice:notice??null,crouching:lead.crouching,grass:grass.grassStandingAt(x,z),
        awareness:Math.max(0,...herds,...packs),herds,packs};
    };
    host.onStep('nalati.stealth',()=>{/* the world decides; the observer adds no tick work */},{
      snapshot:()=>JSON.stringify(observe()),
      restore:input=>{v.parse(StealthObservationSchema,typeof input==='string'?JSON.parse(input):input);},
    },'afterBodies');
  }};
};
