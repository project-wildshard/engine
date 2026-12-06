import {expect,test} from 'vitest';
import {ReturnProgram} from '../src/shared/game/population/returnProgram';
import {returnProjectionV2Layout} from '@wildshard/format/returnProjectionV2';
import {SCRIPT_V2_REVISIONS} from '@wildshard/format/scriptAdmissionV2';
import {hashImmutableBytes} from '../src/shared/host/immutable';
import {Scope} from '../src/shared/engine/app/scope';
import {fixtureBytes} from '@wildshard/engine/test/nativeBytes';
import {pinnedDecisionRows} from './fixtures/sdk-built/scriptGuests';

// WASM-HOST H13: a return row with params (Nalati's kokpar round) runs on its v2 candidate, which carries the params as
// literals (sharddev compileReturnProjectionV2); the declaration keeps them and the project frame never sees them.
const layout=returnProjectionV2Layout(2),bytes=fixtureBytes(new URL('./fixtures/wasm/return-projection-template.wasm',import.meta.url)),hash=hashImmutableBytes(bytes);
const v2={artifact:{abi:2,minor:0,compilerRevision:SCRIPT_V2_REVISIONS.compiler,admissionRevision:SCRIPT_V2_REVISIONS.admission,hash,lane:'project',pages:1,ioBytes:layout.bytes},
  fields:['a','z'],signals:['first','second'],channels:['signal','value'],bytes:''};
const names={fields:{a:'a',z:'z'},signals:{first:'first',second:'second'},channels:{signal:'signal',value:'value'}};
const registry=(values:readonly string[])=>new Map(values.map((name,index)=>[name,index+1] as const));

test('a v2 return row may declare params, and answers as the same row without them',async()=>{
  const witness=await pinnedDecisionRows([{id:'paramsFixture',abi:'1.0',side:'sim',module:`blobs/wasm/${'0'.repeat(64)}.wasm`,source:'behaviour/params.as',
    binding:{shard:true},pages:1,onFail:'hold',on:['signal'],tick:null,reads:['field'],commands:['channel'],...names,stateVersion:1,state:[],params:{home:-12.5}}],
    {fields:registry(['a','z']),signals:registry(['first','second']),channels:registry(['signal','value'])},
    new Map([['behaviour/params.as',`import {Read,Do,Field,Channel,Params} from './generated/paramsFixture';
      export function onSignal(signal:i32,value:f64,source:i32):void{Do.channel(Channel.value,Read.field(0,Field.a)+Params.home);Do.channel(Channel.signal,f64(signal));}`]]),
    {asLineCeiling:5,singleSignal:true});
  const script=witness.rows[0],module=witness.blobs[0];
  if(script===undefined||module===undefined)throw new Error('Missing params witness');
  const answers=(params:Readonly<Record<string,number>>)=>{
    const owner=new Scope('params-projection'),row={...script,params};
    try {
      ReturnProgram.lendModules(owner,new Map([[hash,bytes],[script.module.slice(11,-5),module.bytes]]),[row,{id:'params.projection',module:`blobs/wasm/${hash}.wasm`,
        side:'sim',abi:2,lane:'project',pages:1,ioBytes:layout.bytes,compilerRevision:SCRIPT_V2_REVISIONS.compiler,admissionRevision:SCRIPT_V2_REVISIONS.admission}]);
      const program=ReturnProgram.page({script:row,bytes:'',v2},owner);
      return [program.project('first',{a:1,z:2}),program.project('second',{a:-3.5,z:0})];
    } finally { owner.dispose(); }
  };
  expect(Object.keys(script.params)).toEqual(['home']);
  expect(answers(script.params)).toEqual(answers({}));
});
