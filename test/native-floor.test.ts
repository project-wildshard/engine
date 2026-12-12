import {expect,test} from 'vitest';
import type {Floor} from '@wildshard/format/encounterBrain';
import {fixtureBytes} from '@wildshard/engine/test/nativeBytes';
import {leadCommands} from '@wildshard/engine/sim/leadPlayer';
import {createSimHost,type SimHost} from '../src/server/engine/sim';
import {loadRapier} from '../src/shared/engine/physics/rapier';
import {snapshotSimHostBytes} from '../src/shared/engine/sim/snapshot';
import {restoreSimHost} from '../src/server/engine/sim/restore';
import {physicsState} from '../src/test/engine/simState';
import {NativeFloor} from '../src/server/engine/physics/nativeFloor';
import {NativeArenaSand} from '../src/server/game/boss/nativeArenaSand';
import {sandWireName} from '../src/shared/game/boss/arenaGround';
import {SIM_LEVEL} from './fixtures/sim-level/level';

// HOST-AUDIT HA18 step 5: the native host half of a `combat/encounters` row's floor. A NativeFloor over the floor the
// King's room describes must publish what the room's own native sand does: the same heightfield collider, bit for bit,
// at the same steps, the same wire rows, and a quiet save and restore mid-fight that steps on identically.
const room={origin:{x:0,y:5,z:0},halfWidth:5,corridorHalfWidth:1,corridorEnd:8,sandCells:4,
  cover:{x:0,z:0,wid:2,len:3,plinthH:.3,h:.6},pedestal:{x:1,z:1},beams:[]};
const ROW:Floor={at:[0,5,0],half:5,cells:4,material:'sand',publish:15};
const OWNER='native.room.sand',WIRE=sandWireName('native.room');
function apply(pile:(x:number,z:number,r:number,dh:number,cap:number)=>void,drain:(dt:number,rate:number)=>void,clear:()=>void,tick:number):void {
  if(tick%7===0)pile(tick%5-2,1,2,.03,.5);
  if(tick>90)drain(1/30,.02);
  if(tick===150)clear();
}
const onFloor=(floor:NativeFloor,tick:number):void=>{apply((...a)=>{floor.floor.pile(...a);},(...a)=>{floor.floor.drain(...a);},()=>{floor.floor.clear();},tick);};
const stepped=(host:SimHost):void=>{host.step(leadCommands(host,{moveX:0,moveZ:0,yaw:0}));};

test('HA18: a native floor publishes the room sand\'s heightfield and wire, and restores quietly',async()=>{
  const rapier=await loadRapier(Uint8Array.from(fixtureBytes(new URL('../public/assets/physics/rapier.wasm',import.meta.url))));
  const level={...SIM_LEVEL,entities:[],quests:[]},old=createSimHost(level,{rapier}),host=createSimHost(level,{rapier});
  const sand=new NativeArenaSand(old,room,OWNER,WIRE),floor=new NativeFloor(host,ROW,'sand',OWNER,WIRE);
  let restored:SimHost|undefined,copy:NativeFloor|undefined;
  old.onStep('room.sand',dt=>{sand.advance(dt);});
  const own=(target:SimHost,owned:NativeFloor):void=>{
    target.onStep('room.sand',dt=>{owned.advance(dt);},{snapshot:()=>({...owned.snapshot()}),restore:value=>{owned.restore(value);},physicsRestored:()=>{owned.physicsRestored();}});
  };
  own(host,floor);
  try{
    for(let tick=0;tick<180;tick++){
      const g=sand.ground;apply((...a)=>{g.addSand(...a);},(...a)=>{g.drainSand(...a);},()=>{g.clearSand();},tick);
      onFloor(floor,tick);if(copy!==undefined)onFloor(copy,tick);
      stepped(old);stepped(host);if(restored!==undefined)stepped(restored);
      expect(Array.from(floor.floor.heights)).toStrictEqual(Array.from(sand.ground.sand));
      expect(physicsState(host.physics.snapshot())).toStrictEqual(physicsState(old.physics.snapshot()));
      expect(floor.wire).toStrictEqual(sand.wire);
      if(restored!==undefined&&copy!==undefined){expect(snapshotSimHostBytes(restored)).toStrictEqual(snapshotSimHostBytes(host));expect(copy.snapshot()).toStrictEqual(floor.snapshot());}
      if(tick===58){
        const saved=snapshotSimHostBytes(host);
        restored=restoreSimHost(level,{rapier},saved,next=>{copy=new NativeFloor(next,ROW,'sand',OWNER,WIRE);own(next,copy);});
        expect(snapshotSimHostBytes(restored)).toStrictEqual(saved);
      }
    }
    const saved=floor.snapshot();
    expect(()=>{floor.restore({...saved,recipe:'foreign'});}).toThrow('continuation');
    expect(()=>{floor.restore({...saved,grid:[1]});}).toThrow('continuation');
    expect(floor.snapshot()).toStrictEqual(saved);
  }finally{old.dispose();host.dispose();restored?.dispose();}
},30_000);
