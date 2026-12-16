// @vitest-environment happy-dom
// HOST-AUDIT S52 (lane gaps-2): the fight harness and the probe read engine-owned handles, not a zone's `debug.expose`
// rows: `harness.objects` (the runtime's objects, where `harness.shard.<level>`'s `ride` was) and `harness.dressing`
// (the installed scene dressing, where a `dressing` source row's handle was). No row names either.
import {expect,test,vi} from 'vitest';
import {Scope} from '@wildshard/engine/app/scope';
import {dressingInstaller,exposeHarnessObjects} from './clientPlan';
import type {ShardContext} from '../shard/context';
import {legacyDouble} from '@wildshard/engine/test/FakeGame';

function context(scope:Scope,expose:ShardContext['debug']['expose'],objects:Record<string,unknown>,section?:unknown):ShardContext{
 return legacyDouble<ShardContext>({scope,debug:legacyDouble<ShardContext['debug']>({expose}),
  game:legacyDouble<ShardContext['game']>({runtime:legacyDouble<NonNullable<ShardContext['game']['runtime']>>({objects})}),
  product:legacyDouble<ShardContext['product']>({slug:'steppe',section:((()=>section) as never),json:()=>Promise.resolve({file:'book'}),
   shardfile:legacyDouble<ShardContext['product']['shardfile']>({runtime:null,budgets:legacyDouble<ShardContext['product']['shardfile']['budgets']>({})})})});
}

test('the shard file client exposes the runtime objects as harness.objects, with no debug row',()=>{
 const scope=new Scope('harness-objects'),expose=vi.fn<ShardContext['debug']['expose']>(),ride={mount:{interactables:[]}};
 const ctx=context(scope,expose,{});
 try{
  exposeHarnessObjects(ctx,legacyDouble<NonNullable<ShardContext['game']['runtime']>>({objects:{ride}}));
  expect(expose).toHaveBeenCalledWith('harness.objects',{ride});
 }finally{scope.dispose();}
});

test('world.dressing exposes its installed dressing as harness.dressing, with no debug row',async()=>{
 const scope=new Scope('harness-dressing'),expose=vi.fn<ShardContext['debug']['expose']>(),dressing={sites:new Map()};
 const ctx=context(scope,expose,{},{dressing:{phone:'world/dressings/steppe-phone.json',desktop:'world/dressings/steppe-desktop.json'}});
 const install=vi.fn((_ctx:ShardContext,_input:unknown)=>Promise.resolve(dressing));
 try{
  await dressingInstaller(install)(ctx);
  expect(install.mock.calls[0]?.[0]).toBe(ctx);expect(install.mock.calls[0]?.[1]).toEqual({file:'book'});
  expect(expose).toHaveBeenCalledWith('harness.dressing',dressing);
 }finally{scope.dispose();}
});
