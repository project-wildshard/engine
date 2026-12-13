import {expect,test} from 'vitest';
import {Vector3} from 'three';
import {Rng} from '@wildshard/format/seededRng';
import {phasedBossFight,type PhasedBossBody,type PhasedBossBrain,type PhasedBossPorts,type PhasedBossRow} from '../src/server/game/boss/bossPhase';
import {brainFight,type BrainFight} from '../src/server/engine/ai/encounterBrain';
import type {BossScript} from '@wildshard/engine/ai/BossBrain';
import {phasedLawBrain} from './helpers/phasedLawBrain';
import {folded,goldenKingModule} from './helpers/goldenKingModule';
import {brainFields,brainProgramErrors} from '@wildshard/format/encounterBrain';
import {installPortableMath} from '../src/shared/engine/core/portableMath';
import {Scope} from '../src/shared/engine/app/scope';
import type {SimHost} from '@wildshard/engine/sim';
import KING from './fixtures/encounter-brain/king-law-row.json';

// HOST-AUDIT HA18: the King's law as an in-step brain plays the old fight tick for tick. One pilot drives both: the old
// `fixedPhasedBossFight` and `brainFight` over the reference brain (the law re-expressed on the brain frame), each with
// the same fake bodies, floor and ports, and a shared stream that the host's spawns also draw (the pessimistic case for
// the brain's draw order). Every port call, every body's state and the stream's state are logged per step; the logs
// must match line for line, through intro, the three phases, the adds, rings, pour, sweep, a checkpoint resume and the
// victory, and through a brain saved and restored mid-fight. HA18 step 5: the brain's program is the King's module in
// AssemblyScript (Nalati's `behaviour/goldenKing.as`), on the sim's portable Math as a stepping realm is.
installPortableMath();
const ROW=KING as unknown as PhasedBossRow,DT=1/60,o=ROW.origin;
// the brain shares Nalati's admission module (the King's law folds into it)
const LAW0=phasedLawBrain(ROW),LAW={...LAW0,brain:folded(LAW0.brain)},KING_MODULE=await goldenKingModule(LAW.brain,o);

class Body implements PhasedBossBody {
  readonly position=new Vector3();yaw=0;hp:number;readonly maxHp:number;hidden=false;readonly mem:Record<string,number>={};
  attackPhase=-1;readonly scale=1;readonly lookTarget=new Vector3();lookWeight=0;
  brain:PhasedBossBrain<Body>|null=null;private seconds=1;motion:[number,number,number]=[0,0,0];
  constructor(readonly id:string,hp:number,private readonly log:string[]){this.hp=hp;this.maxHp=hp;}
  get alive():boolean{return this.hp>0;}
  startAttack(seconds:number):void{this.attackPhase=0;this.seconds=seconds;}
  cancelAttack():void{this.attackPhase=-1;}
  setMotion(yaw:number,speed:number,turn=0):void{this.motion=[yaw,speed,turn];}
  place(x:number,z:number,yaw:number):void{this.position.x=x;this.position.z=z;this.yaw=yaw;}
  headWorld(out:Vector3):Vector3{return out.set(this.position.x,this.position.y+2.2*this.scale,this.position.z);}
  applyDamage(amount:number,point:Vector3,_dir:Vector3):boolean{
    const k=this.brain===null?1:this.brain.damageMul(this,point);
    this.log.push(`damage ${this.id} ${amount} x${k}`);
    if(k<=0||!this.alive)return false;
    this.hp=Math.max(0,this.hp-amount*k);return true;
  }
  step(dt:number):void{
    if(this.attackPhase>=0)this.attackPhase+=dt/this.seconds;
    const [yaw,speed,turn]=this.motion,d=Math.atan2(Math.sin(yaw-this.yaw),Math.cos(yaw-this.yaw));
    this.yaw+=Math.max(-turn*dt,Math.min(turn*dt,d));
    this.position.x+=Math.sin(this.yaw)*speed*dt;this.position.z+=Math.cos(this.yaw)*speed*dt;
  }
  state():string{
    const mem=Object.keys(this.mem).sort().map(key=>`${key}=${this.mem[key]}`).join(',');
    return `${this.id} p${this.position.toArray().join(',')} y${this.yaw} hp${this.hp} ap${this.attackPhase} h${this.hidden} lw${this.lookWeight} m${this.motion.join(',')} ${mem}`;
  }
}

interface Side { script:BossScript; king:()=>Body|null; adds:()=>readonly Body[]; log:string[]; stream:Rng; player:Vector3; saveLoad?:()=>void }

function side(kind:'law'|'brain',seed:number):Side {
  const log:string[]=[],stream=new Rng(seed),player=new Vector3(o.x,o.y,o.z+8),bodies=new Map<string,Body>();
  const sand=new Map<string,number>();let count=0;
  const cell=(x:number,z:number):string=>`${Math.round(x*2)},${Math.round(z*2)}`;
  const spawn=(prefix:string,x:number,z:number,hp:number):Body=>{
    stream.next(); // a host spawn draws the shared stream: the brain's draws must fall around it as the law's did
    const body=new Body(`${prefix}${++count}`,hp,log);body.position.set(x,o.y,z);bodies.set(body.id,body);return body;
  };
  const views=Object.fromEntries(ROW.views.map(name=>[name,(...args:number[])=>{log.push(`view ${name} ${args.join(',')}`);}]));
  const ports:PhasedBossPorts<Body>={
    arena:{
      floorAt:(x,z)=>Math.abs(x-o.x)>12||Math.abs(z-o.z)>12?undefined:o.y+(sand.get(cell(x-o.x,z-o.z))??0),
      pile:(x,z,r,dh,cap)=>{log.push(`pile ${x},${z},${r},${dh},${cap}`);
        for(let gx=-r;gx<=r;gx+=0.5)for(let gz=-r;gz<=r;gz+=0.5){const d=Math.hypot(gx,gz);if(d>r)continue;const key=cell(x+gx,z+gz);sand.set(key,Math.min(cap,(sand.get(key)??0)+dh*(1-d/r)));}},
      clear:()=>{log.push('clear');sand.clear();},
      drain:(dt,rate)=>{log.push(`drain ${dt},${rate}`);for(const [key,h] of sand)sand.set(key,Math.max(0,h-rate*dt));},
      inArena:()=>true,seal:on=>{log.push(`seal ${on}`);},
    },
    body:{spawn:(x,z)=>{log.push(`spawn ${x},${z}`);return spawn('king',x,z,1000);},retire:a=>{log.push(`retire ${a.id}`);a.hidden=true;},
      bind:(a,brain)=>{log.push(`bind ${a.id}`);a.brain=brain;},ready:(a,floorY)=>{log.push(`ready ${a.id} ${floorY}`);a.position.y=floorY;}},
    spawnAdd:(i,x,z,yaw)=>{log.push(`add ${i} ${x},${z},${yaw}`);const a=spawn('add',x,z,60);a.yaw=yaw;return a;},
    player:{position:player,dash:(x,z,s)=>{log.push(`dash ${x},${z},${s}`);}},
    hurt:(d,through)=>{log.push(`hurt ${d} ${through===true}`);},
    cut:(i,a,onHit)=>{const hit=a.position.distanceTo(player)<=3.2;log.push(`cut ${i} ${hit}`);if(hit)onHit();return hit;},
    hazard:(strike,from,onHit,opts)=>{log.push(`hazard ${strike} ${from.toArray().join(',')} ${opts?.ringRadius??'-'}`);onHit();},
    rng:()=>stream.next(),feed:line=>{log.push(`feed ${line}`);},views,
    rewardPoint:()=>new Vector3(),respawnPoint:()=>({pos:new Vector3(),yaw:0}),
  };
  if(kind==='law'){const fight=phasedBossFight(ROW,ports);return {script:fight.script,king:fight.body,adds:fight.adds,log,stream,player};}
  const {brain,hazards}=LAW,scope=new Scope('king-module'),reference=KING_MODULE.program({scope,groundHeightAt:()=>0} as unknown as SimHost);
  let fight:BrainFight<Body>=brainFight({brain,hazards,ground:o.y},reference,stream,ports);
  const script:BossScript=new Proxy({} as BossScript,{get:(_t,key)=>(fight.script as unknown as Record<PropertyKey,unknown>)[key]});
  const saveLoad=():void=>{
    // a save mid-fight: the continuation as JSON, a fresh fight restored from it over the same bodies
    const saved:unknown=JSON.parse(JSON.stringify(fight.continuation(body=>body.id)));
    fight=brainFight({brain,hazards,ground:o.y},reference,stream,ports);
    fight.restore(saved,id=>bodies.get(id)??null);
    log.length=Math.max(0,log.length-1); // the restore's own bind is not the law's
  };
  return {script,king:()=>fight.body(),adds:()=>fight.adds(),log,stream,player,saveLoad};
}

/** The pilot: the same moves on either side, a log line per step. */
function play(s:Side,opts:{saveAt?:number;resumeAt?:number}):string[] {
  const out:string[]=[],sc=s.script;let t=0,phase=0,step=0,won=false,calmUntil=-1;
  const flush=(label:string):void=>{
    const k=s.king(),adds=s.adds().map(a=>a.state()).join(' | ');
    out.push(`${step} ${label} ${s.log.join(' ; ')} || ${k?.state()??'-'} || ${adds} || rng${s.stream.snapshot().state} sh${sc.shielded} hp${sc.hpFrac} d${sc.dead}`);
    s.log.length=0;step++;
  };
  const tick=(fighting:boolean):void=>{
    const k=s.king();
    if(k!==null&&k.alive){
      k.step(DT);
      if(step%6===0)k.brain?.think(k,{dt:0.1,player:s.player});
      k.brain?.act(k,{player:s.player});
    }
    for(const a of s.adds())a.step(DT);
    sc.update(DT,t,fighting);t+=DT;
  };
  sc.reset(0);flush('reset');
  sc.seal(true);sc.setInvulnerable(true);
  for(let it=0;it<4.2;it+=DT){const focus=sc.intro(it,false);tick(false);flush(`intro ${focus.toArray().join(',')}`);}
  sc.setInvulnerable(false);sc.begin(0);flush('begin');
  const fightOn=(seconds:number):void=>{
    const end=t+seconds;
    let after=-1;
    while(t<end&&(after<0||t<after)){
      if(won&&after<0)after=t+8;
      const k=s.king();if(k===null)throw new Error('no king');
      // the pilot circles the King, in and out of reach, hopping now and then
      // a 30 s cycle: circle him, stand on a pour spot (the next each cycle), stand on the beam's arc
      const r=2.2+4.5*(0.5+0.5*Math.sin(t*0.37)),a=t*0.6,beat=t%30,cycle=Math.floor(t/30),hop=o.y+Math.max(0,Math.sin(t*1.3)-0.6)*1.5;
      const spot=ROW.pour.spots[cycle%ROW.pour.spots.length]!;
      if(beat<14&&phase<2)s.player.set(k.position.x+r*Math.cos(a),hop,k.position.z+r*Math.sin(a));
      else if(beat<22&&phase<2)s.player.set(o.x+spot.x,hop,o.z+spot.z);
      // on the beam's arc (it strikes the pilot), then past it by his stop distance (he halts on it and it burns him)
      else s.player.set(o.x,hop,o.z+ROW.sweep.radius*ROW.sweep.squash+ROW.sweep.offset+(t%40<20?0:ROW.attacks.chase.stop));
      const near=k.position.distanceTo(s.player)<3.4;
      // the third phase's first 50 s hold fire, so the beam has its sweeps (and burns him) before he falls
      if(phase===2&&calmUntil<0)calmUntil=t+50;
      const fire=k.alive&&!(phase===2&&t<calmUntil);
      if(fire&&Math.round(t/DT)%72===0&&near){const p=s.player.clone().lerp(k.position,0.3).setY(o.y+1);k.applyDamage(30,p,new Vector3());}
      if(fire&&Math.round(t/DT)%150===7){k.applyDamage(25,k.headWorld(new Vector3()),new Vector3());}
      if(fire&&Math.round(t/DT)%120===13){k.applyDamage(20,k.position.clone().setY(k.position.y+1.2),new Vector3());}
      for(const add of s.adds())if(add.alive&&Math.round(t/DT)%300===150)add.hp=0;
      tick(true);
      const frac=sc.hpFrac;
      if(!won&&phase<2&&frac<=(ROW.phases[phase+1]?.at??0)){phase++;sc.enterPhase(phase);}
      if(!won&&sc.dead){won=true;sc.victory();}
      if(opts.saveAt!==undefined&&step===opts.saveAt)s.saveLoad?.();
      flush(`fight ${phase}`);
    }
  };
  fightOn(opts.resumeAt??480);
  if(opts.resumeAt!==undefined){
    // a wipe: the fight resumes at the second checkpoint, then the third
    phase=1;won=false;sc.reset(1);sc.clampHp(0.6);sc.begin(1);flush('resume 1');fightOn(60);
    phase=2;won=false;calmUntil=-1;sc.reset(2);sc.clampHp(0.3);sc.begin(2);flush('resume 2');fightOn(90);
  }
  return out;
}

function compare(law:string[],brain:string[]):void{
  for(let i=0;i<Math.max(law.length,brain.length);i++){
    if(law[i]!==brain[i]){expect({step:i,brain:brain[i]?.slice(0,4000)}).toEqual({step:i,brain:law[i]?.slice(0,4000)});}
  }
}

test('HA18: the King\'s law as a brain plays the old fight tick for tick',()=>{
  const law=play(side('law',11),{}),brain=play(side('brain',11),{});
  // the pilot reached every part of the fight
  const all=law.join('\n');
  compare(law,brain);
  const parts=['fight 2','hazard sunburst','hazard sand','hazard beam','add 0','view arena.shield 0','feed The sun beam sears the King'];
  expect(parts.filter(part=>!all.includes(part))).toEqual([]);
});

test('HA18: a checkpoint resume plays the old fight tick for tick',()=>{
  compare(play(side('law',23),{resumeAt:45}),play(side('brain',23),{resumeAt:45}));
});

test('HA18: a brain saved and restored mid-fight plays on as the law does',()=>{
  compare(play(side('law',11),{}),play(side('brain',11),{saveAt:2600}));
});

test('HA18 (0.113): the King\'s module row is compiled to his brain\'s frame, as the format checks it',()=>{
  expect(brainProgramErrors('king',LAW.brain,new Map([[LAW.brain.program,KING_MODULE.moduleRow]]))).toEqual([]);
  expect(brainProgramErrors('king',{...LAW.brain,shares:{...LAW.brain.shares!,fields:LAW.brain.shares!.fields.filter(name=>!brainFields(LAW0.brain).includes(name)).slice(1)}},new Map([[LAW.brain.program,KING_MODULE.moduleRow]]))).toEqual(['king brain program is compiled to its brain\'s frame']);
});
