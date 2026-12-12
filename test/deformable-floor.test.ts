import {expect,test} from 'vitest';
import type {Floor} from '@wildshard/format/encounterBrain';
import {Rng} from '@wildshard/format/seededRng';
import {DeformableFloor} from '../src/shared/engine/world/deformableFloor';
import {ArenaRoomGround} from '../src/shared/game/boss/arenaGround';
import room from './fixtures/engine-lift/boss-room.json';

// HOST-AUDIT HA18 step 5: a `combat/encounters` row's `floor` is the engine's generic deformable floor, and the King's
// room sand is that floor under another name. Built from the room's rows (the chamber square, the coffin plinth and the
// pedestal step as boxes, the fallen beams as logs sunk 2 cm), it must answer every height and drift the room's own
// ground does, bit for bit, through piles, drains, clears, the publish clock, the wire rows and a save.
type Rows=ConstructorParameters<typeof ArenaRoomGround>[0];
const rows=room as unknown as Rows,{origin:o,cover,pedestal}=rows;
const KING_FLOOR:Floor={at:[o.x,o.y,o.z],half:rows.halfWidth,cells:rows.sandCells,material:'sand',publish:15,raised:[
  {shape:'box',at:[cover.x,cover.z],half:[cover.wid/2+0.65,cover.len/2+0.6],height:cover.plinthH},
  {shape:'box',at:[pedestal.x,pedestal.z],half:[0.8,0.7],height:0.18},
  ...rows.beams.map(beam=>({shape:'log' as const,from:[beam.a.x,beam.a.z] as [number,number],to:[beam.b.x,beam.b.z] as [number,number],radius:beam.r,sink:0.02})),
]};

function heights(ground:ArenaRoomGround,floor:DeformableFloor,draw:Rng):string[] {
  const misses:string[]=[],h=rows.halfWidth;
  for(let i=0;i<200;i++){
    // inside the square, and a fifth of the probes on a raised shape's edge band
    const lx=(draw.next()*2-1)*h,lz=(draw.next()*2-1)*h,x=o.x+lx,z=o.z+lz;
    const want=ground.floorAt(x,z),got=floor.floorAt(x,z);
    if(!Object.is(want,got)&&misses.length<8)misses.push(`floorAt(${lx},${lz}) room ${want} floor ${got}`);
  }
  return misses;
}

test('HA18: the deformable floor answers the King\'s room ground bit for bit',()=>{
  const ground=new ArenaRoomGround(rows),floor=new DeformableFloor(KING_FLOOR),draw=new Rng(11),misses:string[]=[];
  for(let step=0;step<400;step++){
    const op=draw.next();
    if(op<0.55){
      const lx=(draw.next()*2-1)*rows.halfWidth,lz=(draw.next()*2-1)*rows.halfWidth,r=0.4+draw.next()*3,dh=draw.next()*0.4,cap=0.3+draw.next();
      ground.addSand(lx,lz,r,dh,cap);floor.pile(lx,lz,r,dh,cap);
    }else if(op<0.95){const dt=1/60*(1+Math.floor(draw.next()*4)),rate=draw.next();ground.drainSand(dt,rate);floor.drain(dt,rate);}
    else{ground.clearSand();floor.clear();}
    const dt=1/60;
    if(ground.pace(dt)!==floor.pace(dt))misses.push(`pace differs at step ${step}`);
    if(!ground.sand.every((value,at)=>Object.is(value,floor.heights[at])))misses.push(`drifts differ at step ${step}`);
    if(step%20===0)misses.push(...heights(ground,floor,draw));
    if(JSON.stringify(ground.sandRows('sand.room'))!==JSON.stringify(floor.rows('sand.room')))misses.push(`wire rows differ at step ${step}`);
    if(misses.length>0)break;
  }
  expect(misses).toEqual([]);
  // off the square the floor answers nothing (the host's own ground stands there)
  expect(floor.floorAt(o.x+rows.halfWidth+0.01,o.z)).toBeUndefined();
  expect(floor.floorAt(o.x,o.z-rows.halfWidth-0.01)).toBeUndefined();
  // a save carries the drifts, the pending write and the clock; a page mirrors the wire rows
  const saved=floor.snapshot(),again=new DeformableFloor(KING_FLOOR);again.restore(saved);
  expect(again.snapshot()).toEqual(saved);
  const kept=ground.snapshot();
  expect(saved).toEqual({heights:kept.sand,dirty:kept.dirty,clock:kept.clock});
  const page=new DeformableFloor(KING_FLOOR),wire=new Map(floor.rows('p').map(row=>[Number(row.name.slice(2)),row.value]));
  page.mirror(strip=>wire.get(strip));
  expect(page.rows('p')).toEqual(floor.rows('p'));
});

test('HA18: a raised shape stands on the floor where it lies, and a log\'s sink lowers its top',()=>{
  const floor=new DeformableFloor({at:[0,10,0],half:4,cells:8,material:'sand',publish:15,raised:[
    {shape:'box',at:[1,1],half:[0.5,0.5],height:0.4},{shape:'log',from:[-3,-2],to:[-1,-2],radius:0.25,sink:0.05}]});
  expect(floor.floorAt(1,1)).toBe(10.4);
  expect(floor.floorAt(2,2)).toBe(10);
  expect(floor.floorAt(-2,-2)).toBe(10+(0.25+0.25-0.05));
  // a mound under the box stands no higher than its top until it passes it
  floor.pile(1,1,1,0.9,2);
  expect(floor.floorAt(1,1)).toBe(10.4);
  floor.pile(1,1,3,2,2);
  expect(floor.floorAt(1,1)).toBeGreaterThan(10.4);
  expect(()=>{floor.restore({heights:[1],dirty:false,clock:0});}).toThrow();
});
