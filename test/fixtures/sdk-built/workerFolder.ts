import {parse,object,string,array,tuple,unknown} from 'valibot';
import {parseShardfile,type Shardfile} from '@wildshard/format/shardSchema';
import {sha256} from '../../../src/shared/game/shard/moduleHash';
import {sdkBuiltJson} from './snapshots';
const pin=parse(object({inputSha256:string(),shard:unknown(),assets:array(tuple([string(),string()]))}),sdkBuiltJson('decision-worker-folder.json'));
/** Exact SDK fixture output; engine still runs its actual native worker and admission. */
export function frozenDecisionWorkerFolder(input:Shardfile,moduleBytes:Uint8Array):{shard:Shardfile;assets:Map<string,Uint8Array>}{
 // FP26 (format 0.1.0.4): the pin hashed the source as format 0.1.0.3 parsed it, `identity` in the order slug, name, author,
 // revision, seed; a newer parse spells the lineage saveRevision, after seed
 const identity:Record<string,unknown>={...input.identity},{saveRevision,seed,...head}=identity;
 const lineage=saveRevision===undefined?input:{...input,identity:{...head,revision:saveRevision,seed}};
 // FP4 (format 0.74.0) and FP33 (requires.sdk deleted): today's parse has neither field; the pin hashed `sdk: '0.1'` first,
 // then capabilities as an empty list
 const {sdk:_sdk,capabilities=[],...rest}=lineage.requires as Record<string,unknown>;
 // FP24 (format drops the two-part 0.1): the pin hashed the captured `version: '0.1'`; the test now passes the 0.1.0.1 floor
 // HA29 (the encounter `respawn` deleted): the pin hashed each fight with `respawn: { at: [0, 0, 0], yaw: 0 }` after
 // introShort; today's fights retry at their world/waypoints posts
 const encounters=lineage.encounters.map(row=>Object.fromEntries(Object.entries(row).flatMap(([key,value])=>key==='introShort'?[[key,value],['respawn',{at:[0,0,0],yaw:0}]]:[[key,value]])));
 const written={...lineage,encounters,version:'0.1',requires:{sdk:'0.1',capabilities,...rest}};
 if(sha256(new TextEncoder().encode(JSON.stringify(written)))!==pin.inputSha256)throw new Error('Frozen worker fixture source differs');
 const assets=new Map(pin.assets.map(([hash,encoded])=>{
  const bytes=Uint8Array.from(Buffer.from(encoded,'base64'));
  if(sha256(bytes)!==hash)throw new Error('Frozen worker fixture bytes differ');
  return [hash,bytes] as const;
 }));
 // WASM-HOST H13: the frozen product's one guest was an ABI 1 decision module. The engine runs ABI v2 only, so the product
 // carries the caller's module (the same commands, built for v2) in its place, under its own content address.
 const wasm=[...assets.keys()].filter(hash=>{const bytes=assets.get(hash);return bytes!==undefined&&bytes[0]===0&&bytes[1]===0x61&&bytes[2]===0x73&&bytes[3]===0x6d;});
 if(wasm.length!==1||wasm[0]===undefined)throw new Error('Frozen worker fixture module differs');
 const legacy=wasm[0],modern=sha256(moduleBytes);assets.delete(legacy);assets.set(modern,Uint8Array.from(moduleBytes));
 // FP33: the frozen product still carries requires.sdk, which the schema no longer knows
 const frozen=JSON.parse(JSON.stringify(pin.shard).replaceAll(legacy,modern)) as {requires?:Record<string,unknown>;files?:{hash:string;compressed:number;decoded:number}[]};
 for(const file of frozen.files??[])if(file.hash===modern){const before=file.compressed;file.compressed=moduleBytes.length;file.decoded=moduleBytes.length;
  // the sim budget the product declared covered its one guest exactly; it covers the v2 guest the same way
  const sim=(frozen as {budgets?:{sim?:{resident:number;compressed:number}}}).budgets?.sim;if(sim!==undefined){sim.resident+=moduleBytes.length-before;sim.compressed+=moduleBytes.length-before;}}
 if(frozen.requires!==undefined)Reflect.deleteProperty(frozen.requires,'sdk');
 // HA29 (format 0.113 refuses the key): the frozen product's fights still carry the deleted `respawn`
 for(const row of (frozen as {encounters?:Record<string,unknown>[]}).encounters??[])Reflect.deleteProperty(row,'respawn');
 return {shard:parseShardfile(frozen),assets};
}
