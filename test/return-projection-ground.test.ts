import {expect,test} from 'vitest';
import {ReturnProgram} from '../src/shared/game/population/returnProgram';
import {SCRIPT_V2_REVISIONS} from '@wildshard/format/scriptAdmissionV2';
import {parseReturnProjectionV2} from '@wildshard/format/returnProjectionV2';
import {Scope} from '../src/shared/engine/app/scope';
import type {SimHost} from '../src/shared/engine/sim';
import {pinnedReturnProjection} from './fixtures/sdk-built/scriptGuests';

// WASM-HOST H13: a v2 projection asks its owner host for ground heights (Nalati's weather, Pine's perch). A height the
// frame lacks is a miss; the host answers it and runs the request again, so a height read at a point an earlier height
// gave takes a second round. The v1 witness asks synchronously; both answer alike.
const registry=(values:readonly string[])=>new Map(values.map((name,index)=>[name,index+1] as const));
const source=`import {Read,Do,Field,Channel,List} from './generated/groundFixture';
  @inline function h(x:f64,z:f64):f64{Read.groundHeight(x,z);return List.at(0);}
  export function onSignal(signal:i32,value:f64,source:i32):void{
    const x=Read.field(0,Field.x),z=Read.field(0,Field.z),a=h(x,z),b=h(x+1,z-2),c=h(a,b);
    Do.channel(Channel.a,a);Do.channel(Channel.b,b);Do.channel(Channel.c,c);Do.channel(Channel.d,h(x,z)+h(c,a));}`;
const built=await pinnedReturnProjection({id:'groundFixture',abi:'1.0',side:'sim',module:`blobs/wasm/${'0'.repeat(64)}.wasm`,source:'behaviour/ground.as',
  binding:{shard:true},pages:1,onFail:'hold',on:['signal'],tick:null,reads:['field','groundHeight'],commands:['channel'],fields:{x:'x',z:'z'},signals:{step:'step'},
  channels:{a:'a',b:'b',c:'c',d:'d'},stateVersion:1,state:[],params:{}},{fields:registry(['x','z']),signals:registry(['step']),channels:registry(['a','b','c','d'])},
  new Map([['behaviour/ground.as',source]]),{asLineCeiling:5});
const candidate=parseReturnProjectionV2({...(built.candidate as object),bytes:''}),hash=candidate.artifact.hash;

function host(floor:(x:number,z:number)=>number):{host:SimHost;asked:number[][]}{
  const asked:number[][]=[],scope=new Scope('ground-projection');
  return {asked,host:{scope,groundHeightAt:(x:number,z:number)=>{asked.push([x,z]);return floor(x,z);}} as unknown as SimHost};
}
const slope=(x:number,z:number)=>x*.5-z*.25+3;

test('a projection reads ground heights from its owner host, as its v1 witness does',()=>{
  expect(candidate.queries).toEqual(['groundHeight']);
  const v1=host(slope),v2=host(slope);
  try {
    const legacy=ReturnProgram.native(v1.host,{script:built.legacy.script,bytes:built.legacy.bytes});
    ReturnProgram.lendModules(v2.host.scope,new Map([[hash,built.binary]]),[{id:'ground.projection',module:`blobs/wasm/${hash}.wasm`,side:'sim',abi:2,lane:'project',
      pages:1,ioBytes:candidate.artifact.ioBytes,compilerRevision:SCRIPT_V2_REVISIONS.compiler,admissionRevision:SCRIPT_V2_REVISIONS.admission}]);
    const program=ReturnProgram.native(v2.host,{script:built.legacy.script,bytes:built.legacy.bytes,v2:candidate});
    for(const frame of [{x:0,z:0},{x:12.5,z:-40},{x:-200,z:180}]){
      const want=legacy.project('step',frame),got=program.project('step',frame);
      expect(got).toEqual(want);
    }
    // every point the witness read was answered (a miss's placeholder zero may ask a few more on the way)
    const answered=new Set(v2.asked.map(point=>point.join()));
    expect(v1.asked.every(point=>answered.has(point.join()))).toBe(true);
  } finally { v1.host.scope.dispose();v2.host.scope.dispose(); }
});

test('a ground the host cannot give refuses the request',()=>{
  const v2=host(()=>Number.NaN);
  try {
    ReturnProgram.lendModules(v2.host.scope,new Map([[hash,built.binary]]),[{id:'ground.projection',module:`blobs/wasm/${hash}.wasm`,side:'sim',abi:2,lane:'project',
      pages:1,ioBytes:candidate.artifact.ioBytes,compilerRevision:SCRIPT_V2_REVISIONS.compiler,admissionRevision:SCRIPT_V2_REVISIONS.admission}]);
    const program=ReturnProgram.native(v2.host,{script:built.legacy.script,bytes:built.legacy.bytes,v2:candidate});
    expect(()=>program.project('step',{x:1,z:1})).toThrow();
  } finally { v2.host.scope.dispose(); }
});
