import {expect,test} from 'vitest';
import type {Floor} from '@wildshard/format/encounterBrain';
import type {FloorRow} from '../src/shared/engine/world/deformableFloor';
import {fixtureBytes} from '@wildshard/engine/test/nativeBytes';
import {leadCommands} from '@wildshard/engine/sim/leadPlayer';
import {createSimHost,type SimHost} from '../src/server/engine/sim';
import {loadRapier} from '../src/shared/engine/physics/rapier';
import {HeightPatch} from '../src/shared/engine/physics/heightPatch';
import {snapshotSimHostBytes} from '../src/shared/engine/sim/snapshot';
import {restoreSimHost} from '../src/server/engine/sim/restore';
import {physicsState} from '../src/test/engine/simState';
import {NativeFloor} from '../src/server/engine/physics/nativeFloor';
import {ArenaRoomGround,sandWireName,type SandRow} from '../src/shared/game/boss/arenaGround';
import {SIM_LEVEL} from './fixtures/sim-level/level';

// HOST-AUDIT HA18 step 5: the native host half of a `combat/encounters` row's floor. A NativeFloor over the floor the
// King's room describes must publish what the room's page did: the same heightfield collider, bit for bit, at the same
// steps, the same wire rows, and a quiet save and restore mid-fight that steps on identically. The page's publication
// is frozen here (BossArenaRoom.writeSand's loop over the room's own ground), since the room's own native sand is gone
// with its old fight (ship-146).
const room={origin:{x:0,y:5,z:0},halfWidth:5,corridorHalfWidth:1,corridorEnd:8,sandCells:4,
  cover:{x:0,z:0,wid:2,len:3,plinthH:.3,h:.6},pedestal:{x:1,z:1},beams:[]};
const ROW:Floor={at:[0,5,0],half:5,cells:4,material:'sand',publish:15};
const OWNER='native.room.sand',WIRE=sandWireName('native.room');
/** Frozen numeric loop from BossArenaRoom.writeSand; no candidate helper builds the page's HeightPatch publication. */
function originalGrid(ground:ArenaRoomGround):Float32Array {
  const side=room.sandCells+1,grid=new Float32Array(side*side);
  for(let z=0;z<side;z++)for(let x=0;x<side;x++){
    let sum=0,count=0;
    for(const [dx,dz]of [[-1,-1],[0,-1],[-1,0],[0,0]] as const){
      const i=x+dx,j=z+dz;
      if(i>=0&&j>=0&&i<room.sandCells&&j<room.sandCells){sum+=ground.sand[j*room.sandCells+i]??0;count++;}
    }
    grid[z*side+x]=count>0?sum/count:0;
  }
  return grid;
}
function apply(pile:(x:number,z:number,r:number,dh:number,cap:number)=>void,drain:(dt:number,rate:number)=>void,clear:()=>void,tick:number):void {
  if(tick%7===0)pile(tick%5-2,1,2,.03,.5);
  if(tick>90)drain(1/30,.02);
  if(tick===150)clear();
}
const onFloor=(floor:NativeFloor,tick:number):void=>{apply((...a)=>{floor.floor.pile(...a);},(...a)=>{floor.floor.drain(...a);},()=>{floor.floor.clear();},tick);};
const stepped=(host:SimHost):void=>{host.step(leadCommands(host,{moveX:0,moveZ:0,yaw:0}));};
const own=(target:SimHost,owned:NativeFloor):void=>{
  target.onStep('room.sand',dt=>{owned.advance(dt);},{snapshot:()=>({...owned.snapshot()}),restore:value=>{owned.restore(value);},physicsRestored:()=>{owned.physicsRestored();}});
};
const rapierBytes=():Uint8Array=>Uint8Array.from(fixtureBytes(new URL('../public/assets/physics/rapier.wasm',import.meta.url)));

test('HA18: a native floor publishes the room page\'s heightfield and wire, and restores quietly',async()=>{
  const rapier=await loadRapier(rapierBytes());
  const level={...SIM_LEVEL,entities:[],quests:[]},page=createSimHost(level,{rapier}),host=createSimHost(level,{rapier});
  const ground=new ArenaRoomGround(room),patch=new HeightPatch(page.physics,{x:0,y:5,z:0,size:10,res:5,material:'sand',owner:OWNER});
  const floor=new NativeFloor(host,ROW,'sand',OWNER,WIRE);
  let wire:readonly (SandRow|FloorRow)[]=[],restored:SimHost|undefined,copy:NativeFloor|undefined;
  page.onStep('page.room.sand',dt=>{if(ground.pace(dt)){wire=ground.sandRows(WIRE);patch.set(originalGrid(ground));}});
  own(host,floor);
  try{
    for(let tick=0;tick<180;tick++){
      apply((...a)=>{ground.addSand(...a);},(...a)=>{ground.drainSand(...a);},()=>{ground.clearSand();},tick);
      onFloor(floor,tick);if(copy!==undefined)onFloor(copy,tick);
      stepped(page);stepped(host);if(restored!==undefined)stepped(restored);
      expect(Array.from(floor.floor.heights)).toStrictEqual(Array.from(ground.sand));
      expect(physicsState(host.physics.snapshot())).toStrictEqual(physicsState(page.physics.snapshot()));
      expect(floor.wire).toStrictEqual(wire);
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
  }finally{page.dispose();host.dispose();restored?.dispose();}
},30_000);

test('HA18: a native floor refuses foreign saved data, replaced geometry and a retired owner',async()=>{
  const rapier=await loadRapier(rapierBytes());
  const host=createSimHost({...SIM_LEVEL,entities:[],quests:[]},{rapier}),floor=new NativeFloor(host,ROW,'sand',OWNER,WIRE);
  try{
    floor.floor.pile(0,0,3,.4,.5);
    for(let tick=0;tick<4;tick++)floor.advance(1/30);
    const saved=floor.snapshot(),grid=saved.grid;if(saved.collider===null||grid===null)throw new Error('Missing real published heightfield');
    expect(()=>{floor.restore({...saved,version:2});}).toThrow();
    expect(()=>{floor.restore({...saved,recipe:'foreign'});}).toThrow('continuation');
    expect(()=>{floor.restore({...saved,collider:-1});}).toThrow();
    expect(()=>{floor.restore({...saved,grid:grid.map((value,index)=>index===0?Math.PI:value)});}).toThrow('continuation');
    expect(floor.snapshot()).toStrictEqual(saved);
    const collider=host.physics.world.getCollider(saved.collider);if(collider===null)throw new Error('Missing published collider');
    collider.setTranslation({x:.1,y:5,z:0});expect(()=>floor.snapshot()).toThrow('lost its geometry');
    collider.setTranslation({x:0,y:5,z:0});expect(floor.snapshot()).toStrictEqual(saved);
    host.dispose();expect(()=>{floor.advance(1/30);}).toThrow('retired');expect(()=>floor.snapshot()).toThrow('retired');
  }finally{host.dispose();}
});
