import {expect,test} from 'vitest';
import {Vector3} from 'three';
import {Rng} from '@wildshard/format/seededRng';
import {BRAIN_ENTRIES,BRAIN_VERBS,brainFrame,type Brain} from '@wildshard/format/encounterBrain';
import {parseReturnProjectionV2,returnProjectionV2Layout} from '@wildshard/format/returnProjectionV2';
import {brainFight,brainProgramRow,type BrainProgram,type EncounterBody,type EncounterPorts} from '../src/server/engine/ai/encounterBrain';

// HOST-AUDIT HA18 (format 0.115, lane nal-fights): the verbs a timed fight's and an elite's law need (a night patrol of
// riders off the engine's patrol host, a wind elite off its wind host). A brain with no body of its own stands only adds,
// by variant; it reads the day clock's phase and the wind; an add looses an arrow, aimed by the brain's `shot` entry
// (the seat in the hit fields) and flown by the host; a view is said at an add's seat; a flyer's height is the law's.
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
const BRAIN:Brain={program:'night-law',think:1/60,verbs:12,memory:[{field:'shots',initial:0},{field:'phase',initial:-1}],marks:['tx','tz'],
  views:['shot','tear'],lines:[],strikes:['arrow'],presence:true,day:true,wind:true,body:{kind:'none'},variants:['rider','captain'],
  arrows:{rows:'combat/timed-encounters.json'},track:3,slots:4};
interface Body extends EncounterBody { readonly id:string; readonly log:string[] }
function body(id:string,log:string[]):Body{
  return {id,log,position:new Vector3(),yaw:0,hp:100,maxHp:100,alive:true,hidden:false,mem:{},attackPhase:-1,scale:1,lookTarget:new Vector3(),lookWeight:0,
    startAttack:()=>undefined,cancelAttack:()=>undefined,setMotion:(y,s,t)=>{log.push(`${id} steer ${y} ${s} ${t}`);},
    place:()=>undefined,headWorld:out=>out.set(0,2,0),applyDamage:()=>true};
}
function fight(program:BrainProgram,brain:Brain=BRAIN){
  const log:string[]=[],stood:Body[]=[],player=new Vector3(3,0,4);
  const ports:EncounterPorts<Body>={arena:{floorAt:()=>0,pile:()=>undefined,clear:()=>undefined,drain:()=>undefined,inArena:()=>true,seal:()=>undefined},
    body:{spawn:()=>{throw new Error('a bodiless brain stands no body');},retire:()=>undefined,bind:()=>undefined,ready:()=>undefined},
    spawnAdd:(spot,x,z,yaw,quiet)=>{const a=body(`${brain.variants?.[spot]??'spot'}${stood.length}`,log);a.position.set(x,1,z);a.yaw=yaw;stood.push(a);log.push(`stand ${a.id}${quiet===true?' quiet':''}`);return a;},
    player:{position:player,dash:()=>undefined},hurt:()=>undefined,cut:()=>false,hazard:()=>undefined,rng:()=>0,feed:()=>undefined,
    views:{shot:(...n)=>{log.push(`shot ${n.join(',')}`);},tear:(...n)=>{log.push(`tear ${n.join(',')}`);}},
    rewardPoint:()=>new Vector3(),respawnPoint:()=>({pos:new Vector3(),yaw:0}),
    state:()=>'dormant',arm:(on)=>{log.push(`arm ${on}`);},night:()=>1,dayPhase:()=>4,wind:()=>({x:2,z:-1}),
    arrows:{seat:(a,out)=>out.set(a.position.x,a.position.y+1.5,a.position.z),from:(a,out)=>out.set(a.position.x,a.position.y+1.5,a.position.z),
      loose:(a,from,dir)=>{log.push(`loose ${a.id} ${from.toArray().join(',')} ${dir.toArray().join(',')}`);}},
    lift:(a,height)=>{log.push(`lift ${a.id} ${height}`);}};
  const encounter=brainFight({brain,hazards:[],ground:0},program,new Rng(1),ports);
  return {log,stood,encounter,player};
}

test('HA18 (0.115): a bodiless brain stands its adds by variant and reads the day and the wind',()=>{
  const program=stub({presence:frame=>({phase:frame['dayPhase']??-2,...verbs([V.add,0,5,6,0.5],[V.add,1,7,8,0.25],[V.arm,1,0])})});
  const {log,encounter}=fight(program);
  encounter.presence(1/60);
  const frame=program.frames[0]?.frame;
  expect([frame?.['dayPhase'],frame?.['windX'],frame?.['windZ'],frame?.['present']]).toEqual([4,2,-1,0]);
  expect(encounter.lane.memory()).toEqual([0,4]);
  expect(log).toEqual(['stand rider0','stand captain1','arm true']);
  expect(encounter.body()).toBe(null);
  expect(encounter.adds().map(a=>(a as Body).id)).toEqual(['rider0','captain1']);
  // the next call sees them as tracked adds
  encounter.presence(1/60);
  const next=program.frames[1]?.frame;
  expect([next?.['add.0.x'],next?.['add.0.z'],next?.['add.1.x'],next?.['add.1.alive']]).toEqual([5,6,7,1]);
  expect(brainFrame(BRAIN).fields.slice(-3)).toEqual(['dayPhase','windX','windZ']);
});

test('HA18 (0.115): `loose` asks the shot entry for its aim at the seat, and the host flies it',()=>{
  const program=stub({
    reset:()=>verbs([V.add,0,5,6,0],[V.add,0,1,2,0]),
    update:()=>({shots:2,...verbs([V.loose,1],[V.seatView,1,0],[V.loose,0])}),
    shot:frame=>frame['arg']===0?{}:verbs([V.aim,frame['hitX']??0,(frame['hitY']??0)*2,frame['hitZ']??0]),
  });
  const {log,encounter}=fight(program);
  encounter.script.reset(0);
  log.length=0;
  encounter.script.update(1/60,0,true);
  // the second rider's arrow flies at the aim the brain wrote from its seat; the tear is said at the first's seat; the
  // first's shot entry answers no aim, so no arrow flies
  expect(log).toEqual(['loose rider1 1,2.5,2 1,5,2','tear 5,2.5,6']);
  expect(program.frames.filter(row=>row.signal==='shot').map(row=>[row.frame['arg'],row.frame['hitX'],row.frame['hitY'],row.frame['hitZ']]))
    .toEqual([[1,1,2.5,2],[0,5,2.5,6]]);
  expect(encounter.lane.memory()[0]).toBe(2);
  expect(BRAIN_ENTRIES.shot).toBe(15);
  expect(brainFrame(BRAIN).signals).toContain('shot');
});

test('HA18 (0.115): `lift` stands the body `who` names at its height; a stray aim, loose or lift refuses',()=>{
  const program=stub({reset:()=>verbs([V.add,0,0,0,0],[V.who,1],[V.lift,21.5],[V.steer,1,2,3])});
  const {log,encounter}=fight(program);
  encounter.script.reset(0);
  expect(log).toEqual(['stand rider0','lift rider0 21.5','rider0 steer 1 2 3']);
  const loose=stub({reset:()=>verbs([V.loose,3])});
  expect(()=>{ fight(loose).encounter.script.reset(0); }).toThrow('Encounter brain loosed from no add 3');
  const plain:Brain={...BRAIN,arrows:undefined} as unknown as Brain;
  delete (plain as {arrows?:unknown}).arrows;
  const unlent=stub({reset:()=>verbs([V.add,0,0,0,0],[V.loose,0])});
  expect(()=>{ fight(unlent,plain).encounter.script.reset(0); }).toThrow('Encounter brain wrote a loose verb without its arrows');
  // a bodiless brain's lift with no add chosen has nothing to move
  const bare=stub({reset:()=>verbs([V.lift,3])});
  expect(()=>{ fight(bare).encounter.script.reset(0); }).toThrow('Encounter brain lifted no body');
});

test('HA18 (0.115): the host asks a roster brain for adds; it answers with its own `add`s, a quiet one marked',()=>{
  const program=stub({ask:frame=>frame['arg']===1?verbs([V.add,frame['flag']??0,frame['hitX']??0,frame['hitZ']??0,frame['hitY']??0,1])
    :frame['arg']===2?verbs([V.add,1,1,1,0],[V.add,0,2,2,0]):{}});
  const {log,encounter}=fight(program);
  const one=encounter.ask(1,1,{x:4,y:0.5,z:6});
  expect(one.map(a=>(a as Body).id)).toEqual(['captain0']);
  expect(log).toEqual(['stand captain0 quiet']);
  expect(program.frames[0]?.frame['hitY']).toBe(0.5);
  const line=encounter.ask(2,0);
  expect(line.map(a=>(a as Body).id)).toEqual(['captain1','rider2']);
  expect(encounter.addHandle(line[1] as Body)).toBe(2);
  expect(encounter.ask(3,2)).toEqual([]);
  expect(program.frames.at(-1)?.frame['flag']).toBe(2);
  expect(BRAIN_ENTRIES.ask).toBe(16);
  const plain:Brain={...BRAIN};
  delete (plain as {variants?:unknown}).variants;
  expect(()=>fight(stub({}),plain).encounter.ask(1,0)).toThrow('Encounter brain has no roster to ask');
});

test('HA18 timed (lane nal-fights-2): a brain folded into a batched module stands on the module\'s I/O, batch and all', () => {
  // Nalati's weather module answers 16 batched requests a call; the night patrol's brain shares it, so the program row
  // the host stands from the brain's frame must lay its I/O out as the module's own row does
  const batch = { requests: 16, rows: 4096 };
  const brain: Brain = { ...BRAIN, ground: true, shares: { fields: ['storm'], channels: ['flash'], signals: ['tick'], outputCapacity: 60, batch } };
  const frame = brainFrame(brain), pages = 4;
  const { bytes } = returnProjectionV2Layout(frame.fields.length, pages, frame.outputCapacity, undefined, frame.queries, batch);
  const row = brainProgramRow(brain, { id: 'nalati.weather.projection', module: `blobs/wasm/${'b'.repeat(64)}.wasm`, pages, ioBytes: bytes, compilerRevision: 1, admissionRevision: 1 });
  expect(parseReturnProjectionV2(row.v2).batch).toEqual(batch);
});
