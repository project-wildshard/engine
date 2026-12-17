import { afterEach,beforeEach,expect,test,vi } from 'vitest';
import { Scope } from '../src/shared/engine/app/scope';
import { app } from '../src/client/engine/app/runtime';
import { parseActorProjectionV2 } from '@wildshard/format/actorProjectionV2';
import { program } from './fixtures/projectedCreature';
import * as strikes from '../src/shared/engine/ai/strikeRows';
import { ReturnProgram } from '../src/shared/game/population/returnProgram';
import { liveBalbalProjection, liveBalbalStrike, lendLiveNalati } from './fixtures/livePlains';

// HOST-AUDIT HA15 (lane f114-pins2): Nalati r27 ships no species book guest; the balbal's strike is its species row's
// projection's contact, and that projection's admission is the one that refuses a malformed strike.
const generated=parseActorProjectionV2(liveBalbalProjection);

let scope:Scope;
beforeEach(()=>{scope=new Scope('balbal-program');scope.expose(app,'levelScope',scope);lendLiveNalati(scope);});
afterEach(()=>{vi.restoreAllMocks();scope.dispose();});

test('a strike refusal cannot publish a program or start a later encounter',()=>{
  const strikeRead=vi.spyOn(strikes,'strikeFromData').mockImplementation(()=>{throw new Error('Native strike refused');});
  const programRead=vi.spyOn(ReturnProgram,'page'),encounter=vi.fn();
  expect(()=>{encounter(program());}).toThrow('Native strike refused');
  expect(strikeRead).toHaveBeenCalledOnce();
  expect(programRead).not.toHaveBeenCalled();expect(encounter).not.toHaveBeenCalled();
});

test('native strike binding precedes program allocation and is reused',()=>{
  const strikeRead=vi.spyOn(strikes,'strikeFromData'),programRead=vi.spyOn(ReturnProgram,'page');
  const first=program();expect(program()).toBe(first);
  expect(strikeRead).toHaveBeenCalledExactlyOnceWith(liveBalbalStrike);
  expect(programRead).toHaveBeenCalledOnce();
  expect(strikeRead.mock.invocationCallOrder[0]).toBeLessThan(programRead.mock.invocationCallOrder[0]??0);
});

test('the defining admission refuses malformed native strike rows',()=>{
  const step=generated.step;
  if(step===undefined)throw new Error('The balbal projection has no step');
  expect(()=>parseActorProjectionV2(structuredClone(liveBalbalProjection))).not.toThrow();
  for(const shape of [{kind:'wedge',length:-1,halfAngle:.96},{kind:'wedge',length:3.5,halfAngle:Number.NaN},{kind:'unknown'}]) {
    const operations=step.operations.map(row=>row.kind==='contact'?{...row,strike:{...row.strike,shape}}:row);
    expect(()=>parseActorProjectionV2({...structuredClone(liveBalbalProjection) as object,step:{...step,operations}})).toThrow();
  }
});
