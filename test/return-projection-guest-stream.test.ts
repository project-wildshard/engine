import {expect,test,vi} from 'vitest';
import {ScriptModuleV2} from '../src/shared/engine/script/moduleV2';
import {ReturnProjectionV2} from '../src/shared/game/population/returnProjectionV2';
import {returnProjectionV2Layout,parseReturnProjectionV2,type ReturnProjectionV2Rows} from '@wildshard/format/returnProjectionV2';
import {SCRIPT_V2_REVISIONS} from '@wildshard/format/scriptAdmissionV2';
import {prepareV2Rng} from '@wildshard/format/scriptRngV2';
import {hashImmutableBytes} from '../src/shared/host/immutable';
import {Scope} from '../src/shared/engine/app/scope';
import {fixtureBytes} from '@wildshard/engine/test/nativeBytes';

// HOST-AUDIT HA18 (lane pine-elites-2): a brain module in a spawn-script guest's place draws the guest's own stream. The
// projection lends it as the rng bank's algorithm-2 continuation (the guest's seed words, counter, binding and
// instance), not a Mulberry32 state, and the counter the module leaves goes back to the guest.
const layout=returnProjectionV2Layout(2), bytes=fixtureBytes(new URL('./fixtures/wasm/return-projection-template.wasm',import.meta.url));
const row:ReturnProjectionV2Rows=parseReturnProjectionV2({artifact:{abi:2,minor:0,compilerRevision:SCRIPT_V2_REVISIONS.compiler,admissionRevision:SCRIPT_V2_REVISIONS.admission,
  hash:hashImmutableBytes(bytes),lane:'project',pages:1,ioBytes:layout.bytes},fields:['a','z'],signals:['first','second'],channels:['signal','value'],
  bytes:btoa(Array.from(bytes,byte=>String.fromCodePoint(byte)).join(''))});

test("a guest's stream rides the rng bank as its counter, and the module's counter goes back to it",()=>{
  const project=vi.spyOn(ScriptModuleV2.prototype,'project'),scope=new Scope('projection-guest'),program=new ReturnProjectionV2(row,scope);
  const adopted:number[]=[],state=[7,9,41,3,2] as const,guest={guest:{state:()=>state,adopt:(counter:number)=>{adopted.push(counter);}}};
  try {
    const prepared=program.prepare('first',{a:1,z:8},guest),write=project.mock.calls[0]?.[1];
    if(write===undefined)throw new Error('No module call');
    const bank=layout.regions[20],expected=prepareV2Rng(layout,[{binding:1,stream:1,algorithm:2,state:[...state,0]}]).bytes;
    if(bank===undefined)throw new Error('Missing RNG bank');
    const actual=new DataView(new ArrayBuffer(layout.pages*65536));write(actual);
    expect(new Uint8Array(actual.buffer,layout.io+bank.offset,expected.length)).toEqual(expected);
    // nothing is taken back before the call is kept; the template draws nothing, so the counter comes back as lent
    expect(adopted).toEqual([]);
    prepared.accept();
    expect(adopted).toEqual([41]);
  } finally { scope.dispose(); project.mockRestore(); }
});
