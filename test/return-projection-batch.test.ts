import {expect,test} from 'vitest';
import {ReturnProgram} from '../src/shared/game/population/returnProgram';
import {SCRIPT_V2_REVISIONS} from '@wildshard/format/scriptAdmissionV2';
import {parseReturnProjectionV2} from '@wildshard/format/returnProjectionV2';
import {Scope} from '../src/shared/engine/app/scope';
import type {SimHost} from '@wildshard/engine/sim';
import {pinnedReturnProjection} from './fixtures/sdk-built/scriptGuests';
import {liveTitanInline as titan} from './fixtures/liveNalati';

// WASM-HOST H13 (R1-17): a projection that declares a batch answers independent requests (Nalati's weather broadcast,
// one per listener; the carried chapter rounds, one per seat) in one call per batch: the same answers as one call each,
// including candidates, absent fields and ground heights asked across rounds.
const registry=(values:readonly string[])=>new Map(values.map((name,index)=>[name,index+1] as const));
const source=`import {Read,Do,Field,Channel,List} from './generated/batchFixture';
  @inline function h(x:f64,z:f64):f64{Read.groundHeight(x,z);return List.at(0);}
  export function onSignal(signal:i32,value:f64,source:i32):void{
    if(signal==Signal.near){let best=0.0;for(let i=1;i<=i32(Read.field(0,Field.count));i++)best=Math.max(best,Read.field(i,Field.top));Do.channel(Channel.a,best);return;}
    const x=Read.field(0,Field.x),z=Read.field(0,Field.z),g=h(x,z);Do.channel(Channel.a,g);if(g>4)Do.channel(Channel.b,h(g,x)+Read.field(0,Field.top));}`.replace('{Read,','{Read,Signal,');
const options={asLineCeiling:8,outputCapacity:4,batch:{requests:4,rows:24}};
const built=await pinnedReturnProjection({id:'batchFixture',abi:'1.0',side:'sim',module:`blobs/wasm/${'0'.repeat(64)}.wasm`,source:'behaviour/batch.as',
  binding:{shard:true},pages:1,onFail:'hold',on:['signal'],tick:null,reads:['field','groundHeight'],commands:['channel'],fields:{count:'count',top:'top',x:'x',z:'z'},
  signals:{near:'near',step:'step'},channels:{a:'a',b:'b'},stateVersion:1,state:[],params:{}},
  {fields:registry(['count','top','x','z']),signals:registry(['near','step']),channels:registry(['a','b'])},new Map([['behaviour/batch.as',source]]),options);
const candidate=parseReturnProjectionV2({...(built.candidate as object),bytes:''}),hash=candidate.artifact.hash;

function program(floor:(x:number,z:number)=>number):{program:ReturnProgram;scope:Scope}{
  const scope=new Scope('batch-projection'),host={scope,groundHeightAt:floor} as unknown as SimHost;
  ReturnProgram.lendModules(scope,new Map([[hash,built.binary]]),[{id:'batch.projection',module:`blobs/wasm/${hash}.wasm`,side:'sim',abi:2,lane:'project',
    pages:candidate.artifact.pages,ioBytes:candidate.artifact.ioBytes,compilerRevision:SCRIPT_V2_REVISIONS.compiler,admissionRevision:SCRIPT_V2_REVISIONS.admission}]);
  // WASM-HOST H13: witness-free, as sdk 0.9.19 writes it: the script names the v2 module and no ABI 1 witness ships
  return {scope,program:ReturnProgram.native(host,{script:{...(built.legacy.script as object),module:`blobs/wasm/${hash}.wasm`},bytes:'',v2:candidate})};
}

test('a batch answers as one call per request, in as few calls as its declaration allows',()=>{
  expect(candidate.batch).toEqual({requests:4,rows:24});
  const requests=Array.from({length:11},(_,i)=>i%3===2
    ? {signal:'near',observations:{count:i%4},candidates:Array.from({length:i%4},(_,c)=>({top:c*1.5+i}))}
    : {signal:'step',observations:{x:i*7-30,z:20-i*3,top:i/2}});
  let calls=0;
  const floor=(x:number,z:number)=>{calls++;return x*.25-z*.125+3;};
  const one=program(floor),many=program(floor);
  try {
    const want=requests.map(request=>one.program.project(request.signal,request.observations,undefined,request.candidates ?? []));
    const before=calls,got=many.program.prepareBatch?.(requests);
    expect(got).toEqual(want);
    expect(calls-before).toBeGreaterThan(0);
    expect(want.some(values=>'b' in values)).toBe(true);
  } finally { one.scope.dispose();many.scope.dispose(); }
});

test('a request larger than its batch rows is refused, and a row without a batch has no prepareBatch',()=>{
  const {program:batched,scope}=program(()=>1);
  try {
    expect(()=>batched.prepareBatch?.([{signal:'near',observations:{count:8},candidates:Array.from({length:8},()=>({top:1,x:1,z:1}))}])).toThrow();
  } finally { scope.dispose(); }
  // a v2 program declared without a batch (the titan's attack, inline and witness-free)
  const plain=ReturnProgram.page({...titan.attack,bytes:'',script:{...titan.attack.script,module:`blobs/wasm/${titan.attack.v2.artifact.hash}.wasm`}});
  expect(plain.prepareBatch).toBeUndefined();
});
