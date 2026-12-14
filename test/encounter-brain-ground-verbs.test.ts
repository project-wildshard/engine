import {expect,test} from 'vitest';
import {Vector3} from 'three';
import {Rng} from '@wildshard/format/seededRng';
import {BRAIN_ENTRIES,BRAIN_VERBS,brainFrame,type Brain} from '@wildshard/format/encounterBrain';
import {brainFight,type BrainProgram,type EncounterBody,type EncounterPorts,type EncounterTouch} from '../src/server/engine/ai/encounterBrain';

// HOST-AUDIT HA18 (format 0.115, lane pine-boss): the verbs a ground fight's law needs (Pine's Antler King, off the
// engine's `boss.ground` host). A brain with `presence` arms its own encounter from a step of its own, reading the
// encounter's state and the night; `who` points the body verbs at an add; `touch` asks a strike row's contact from a body
// (a lane's ends, a ring's radius, a point) and writes whether it landed into memory, or deals a bare blow; `player`
// shoves and clamps the target; `decide` drives the body's own decision row; a view takes as many `more`s as it needs.
const V=BRAIN_VERBS;
type Out=Record<string,number>;
/** A stub program: each entry's outputs as written (memory by name, then verbs), and the frames it was called with. */
function stub(script:Partial<Record<string,(frame:Readonly<Record<string,number>>)=>Out>>):BrainProgram&{readonly frames:{signal:string;frame:Readonly<Record<string,number>>}[]}{
  const frames:{signal:string;frame:Readonly<Record<string,number>>}[]=[];
  return {frames,prepare:(signal,observations)=>{ frames.push({signal,frame:{...observations}}); return {values:script[signal]?.(observations)??{},accept:()=>undefined}; }};
}
/** Verbs as channels: verb i and its five arguments. */
function verbs(...rows:readonly (readonly number[])[]):Out{
  const out:Out={};
  rows.forEach(([verb=0,...args],i)=>{ out[`verb.${i}`]=verb; args.forEach((value,k)=>{ out[`verb.${i}.${k+1}`]=value; }); });
  return out;
}
const BRAIN:Brain={program:'ground-law',think:0.1,verbs:12,memory:[{field:'landed',initial:-1},{field:'seen',initial:0}],marks:['mode'],
  views:['tell','lane'],lines:[],strikes:['sweep','roots','charge'],presence:true,decision:true,track:2};
interface Body extends EncounterBody { readonly id:string; readonly log:string[] }
function body(id:string,log:string[]):Body{
  return {id,log,position:new Vector3(),yaw:0.5,hp:100,maxHp:100,alive:true,hidden:false,mem:{},attackPhase:-1,scale:1,lookTarget:new Vector3(),lookWeight:0,
    startAttack:s=>{log.push(`${id} attack ${s}`);},cancelAttack:()=>{log.push(`${id} cancel`);},setMotion:(y,s,t)=>{log.push(`${id} steer ${y} ${s} ${t}`);},
    place:()=>undefined,headWorld:out=>out.set(0,2,0),applyDamage:()=>true};
}
function fight(program:BrainProgram,state:{boss:'dormant'|'armed'}={boss:'dormant'},brain:Brain=BRAIN){
  const log:string[]=[],king=body('king',log),thrall=body('thrall',log),player=new Vector3(3,0,4);
  thrall.position.set(7,0,-2);
  const ports:EncounterPorts<Body>={arena:{floorAt:()=>0,pile:()=>undefined,clear:()=>undefined,drain:()=>undefined,inArena:()=>true,seal:on=>{log.push(`seal ${on}`);}},
    body:{spawn:()=>king,retire:a=>{log.push(`retire ${a.id}`);},bind:()=>undefined,ready:()=>undefined},spawnAdd:()=>thrall,
    player:{position:player,dash:()=>undefined},hurt:()=>undefined,cut:()=>false,hazard:()=>undefined,rng:()=>0,feed:()=>undefined,
    views:{tell:(...n)=>{log.push(`tell ${n.join(',')}`);},lane:(...n)=>{log.push(`lane ${n.join(',')}`);}},
    rewardPoint:()=>new Vector3(),respawnPoint:()=>({pos:new Vector3(),yaw:0}),
    state:()=>state.boss,arm:(on,first)=>{log.push(`arm ${on} ${first}`);},night:()=>0.75,
    focus:(_a,out)=>out.set(1,1.5,2),
    touches:{touch:(strike,from,asked:EncounterTouch,hit)=>{log.push(`touch ${strike} ${from.id} ${JSON.stringify(asked)}`);const landed=strike!==1;if(landed)hit(9);return landed;},
      blow:(from,damage,through)=>{log.push(`blow ${from.id} ${damage} ${through}`);}},
    shove:{knock:(x,z,speed)=>{log.push(`knock ${x} ${z} ${speed}`);},clamp:(x,z)=>{log.push(`clamp ${x} ${z}`);}},
    decision:{restart:a=>{log.push(`restart ${a.id}`);},fighting:(a,on)=>{log.push(`fighting ${a.id} ${on}`);},phase:(a,p)=>{log.push(`phase ${a.id} ${p}`);},
      snapshot:a=>`saved ${a.id}`,restore:(a,saved)=>{log.push(`restored ${a.id} ${saved}`);}}};
  const encounter=brainFight({brain,hazards:[],ground:0,strikeShapes:['arc','ring','lane']},program,new Rng(1),ports);
  return {log,king,thrall,encounter,player};
}

test('HA18 (0.115): a ground brain arms itself from its presence step, reading the state and the night',()=>{
  const program=stub({presence:frame=>({seen:frame['night']??-1,...verbs([V.arm,1,0])})});
  const {log,encounter}=fight(program);
  encounter.presence(1/60);
  expect(program.frames.map(row=>row.signal)).toEqual(['presence']);
  expect(program.frames[0]?.frame['boss']).toBe(0);
  expect(encounter.lane.memory()).toEqual([-1,0.75]);
  expect(log).toEqual(['arm true false']);
  // its seal is its law's: the host's door, then the seal entry
  encounter.script.seal(true);
  expect(log.at(-1)).toBe('seal true');
  expect(program.frames.at(-1)?.signal).toBe('seal');
  expect(program.frames.at(-1)?.frame['arg']).toBe(1);
  expect(brainFrame(BRAIN).signals).toContain('presence');
});

test('HA18 (0.115): `who`, `touch`, `player`, `decide` and a ten-number view apply in the order written',()=>{
  const program=stub({
    reset:()=>verbs([V.body,0,0],[V.decide,1,0],[V.decide,0,0],[V.decide,2,1]),
    update:()=>({...verbs(
      [V.add,0,7,-2,0.25],
      [V.who,1],[V.steer,1.5,4.8,2.5],[V.steer,0,0,1.5,1],[V.attack,0.7],[V.look,1,1],[V.who,0],[V.steer,2,0,6],
      // the lane's hit from the thrall: its ends ride the `more`; the landing goes to memory slot 0
      [V.touch,2,1,1,-1,0],[V.more,1,2,3,4],
      // the ring from the body through walls, asking the target's footing; it misses
      [V.touch,1,0,1,-1,3],[V.more,12.5],
    )}),
    victory:()=>verbs([V.touch,-1,0,0,27,1],[V.touch,0,0,0,-1,12],[V.more,4,5,6],[V.player,1,9,8,7],[V.player,2,-1,-2],
      [V.view,1,10,0,1,2],[V.more,3,4,5,6,7],[V.more,8,9]),
  });
  const {log,king,thrall,encounter}=fight(program);
  encounter.script.reset(0);
  expect(log).toEqual(['fighting king false','restart king','phase king 1']);
  log.length=0;
  encounter.script.update(1/60,0,true);
  expect(log).toEqual([
    'thrall steer 1.5 4.8 2.5','thrall steer 0.5 0 1.5','thrall attack 0.7','king steer 2 0 6',
    'touch 2 thrall {"lane":[1,2,3,4]}','blow thrall 9 false',
    'touch 1 king {"footing":true,"ringRadius":12.5}']);
  // the look was the thrall's: the body never looked
  expect(king.lookWeight).toBe(0);
  expect(encounter.adds()[0]?.lookWeight).toBe(1);
  // the ring missed, so slot 0 holds 0 (the lane's landing was written first, then the ring's)
  expect(encounter.lane.memory()[0]).toBe(0);
  log.length=0;
  encounter.script.victory();
  expect(log).toEqual(['blow king 27 true','touch 0 king {"origin":{"x":4,"y":5,"z":6}}','knock 9 8 7','clamp -1 -2','lane 0,1,2,3,4,5,6,7,8,9']);
  // the decision rides the fight's continuation, and comes back with its body
  const saved=encounter.continuation(a=>(a as Body).id);
  expect(saved.decision).toBe('saved king');
  log.length=0;
  encounter.restore(saved,id=>id==='king'?king:id==='thrall'?thrall:null);
  expect(log).toEqual(['restored king saved king']);
});

test('HA18 (0.115): the frame reads the focus point the host names, and the presence entry is the brain\'s own',()=>{
  const program=stub({update:()=>({})});
  const {encounter}=fight(program);
  encounter.restore({version:1,memory:[-1,0],king:'king',adds:[],hazards:[],shield:false,hidden:false,decision:'x'},()=>fight(program).king);
  encounter.script.update(1/60,0,true);
  const frame=program.frames.at(-1)?.frame;
  expect([frame?.['headX'],frame?.['headY'],frame?.['headZ']]).toEqual([1,1.5,2]);
  expect(BRAIN_ENTRIES.presence).toBe(14);
});

test('HA18 (0.115): a brain with `slots` frames only those adds, and stands no more',()=>{
  // Pine's Antler King (lane pine-boss-2) shares Pine's life module: his frame carries his three thralls' slots and one more
  const brain:Brain={...BRAIN,slots:2},two=verbs([V.add,0,1,0,0],[V.add,0,2,0,0]),three=verbs([V.add,0,1,0,0],[V.add,0,2,0,0],[V.add,0,3,0,0]);
  expect(brainFrame(brain).fields.filter(name=>name.endsWith('.alive'))).toEqual(['add.0.alive','add.1.alive']);
  fight(stub({reset:()=>two}),{boss:'armed'},brain).encounter.script.reset(0);
  expect(()=>{ fight(stub({reset:()=>three}),{boss:'armed'},brain).encounter.script.reset(0); }).toThrow('Encounter brain stood more adds than its slots');
  expect(()=>{ fight(stub({reset:()=>three}),{boss:'armed'}).encounter.script.reset(0); }).not.toThrow();
  expect(()=>{ fight(stub({}),{boss:'armed'},brain).encounter.restore({version:1,memory:[-1,0],king:null,adds:[{id:'thrall',handle:2}],hazards:[],shield:false,hidden:false},()=>null); })
    .toThrow('Incompatible encounter brain continuation');
});
