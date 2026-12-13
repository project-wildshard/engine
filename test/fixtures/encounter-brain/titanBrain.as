import {Read,Do,List,Field as F,Signal as E} from './generated/titanBrain';
import {onSignal as project} from './titanCommands';
import {Field,Channel,Signal,fr,out,wrote,clearFrame,ignited,ignitedX,ignitedZ,drawn} from './titanSub';
import * as R from './titanRows';
import {mem,setMem} from './titanRows';
// HOST-AUDIT HA18 (lane titan-8): the Storm Titan's law, an in-step encounter brain (format 0.114), the engine's
// reference (`titanLawReference`, `OpenArenaFight`'s sequence) line for line. Each projected state (the life, the clocks,
// the support couple, each rider, the whirl gate) lives in the brain's memory; a sub-call writes its parameters and state
// into titanSub's frame, calls titan's own projection code (`titanCommands`, verbatim) and keeps what it retains, so the
// numbers stay Nalati's. An entry is a list of steps; a call runs as many as fit its verbs and asks `again` for the rest.

// ---- buffers (a v2 module allocates nothing) ----
const WAS:usize=memory.data(R.MEMORY*8),MARK:usize=memory.data(R.MEMORY*8);
const VB:usize=memory.data(64*7*8);let nv:i32=0,hostDrew:bool=false;
@inline function was(i:i32):f64{return load<f64>(WAS+(<usize>i<<3));}
@inline function ld(p:usize,i:i32):f64{return load<f64>(p+(<usize>i<<3));}
@inline function li(p:usize,i:i32):i32{return load<i32>(p+(<usize>i<<2));}
function fo(id:i32):f64{return Read.present(0,id)?Read.field(0,id):0;}
function bit(word:f64,at:i32):bool{return (Math.floor(word/Math.pow(2,f64(at)))%2)==1;}

// ---- verbs: [id, n, a..e] ----
function verbN(id:i32,n:i32,a:f64,b:f64,c:f64,d:f64,e:f64):void{
  const p=VB+<usize>(nv*7)*8;store<f64>(p,f64(id));store<f64>(p+8,f64(n));store<f64>(p+16,a);store<f64>(p+24,b);store<f64>(p+32,c);store<f64>(p+40,d);store<f64>(p+48,e);nv++;
  if(id==R.V_add||id==R.V_ignite||id==R.V_hold)hostDrew=true;}
function v0(id:i32):void{verbN(id,0,0,0,0,0,0);}
function v1(id:i32,a:f64):void{verbN(id,1,a,0,0,0,0);}
function v2(id:i32,a:f64,b:f64):void{verbN(id,2,a,b,0,0,0);}
function v3(id:i32,a:f64,b:f64,c:f64):void{verbN(id,3,a,b,c,0,0);}
const T_SPEAR:i32=0,T_FORK:i32=1,T_CHAIN:i32=2,T_LANE:i32=3,T_TIE:i32=4,C_LANE:f64=1,C_HIDE:f64=3;
const S_SPEAR:f64=0,S_WIND:f64=1,S_CHAIN:f64=2,S_WALL:f64=5;
function hide(kind:i32,index:f64):void{verbN(R.V_view,4,f64(kind),2,index,C_HIDE,0);}
function lane(site:f64,x0:f64,z0:f64,x1:f64,z1:f64,w:f64,alpha:f64):void{
  verbN(R.V_view,5,f64(T_LANE),8,site,C_LANE,x0);verbN(R.V_more,5,z0,x1,z1,w,alpha);}
function feed(line:i32):void{if(line>=0)v1(R.V_line,f64(line));}
function strike(kind:f64,x:f64,y:f64,z:f64,damage:f64,line:i32,thrown:bool):void{
  verbN(R.V_strike,5,kind,x,y,z,damage);v2(R.V_more,f64(line),thrown?1:0);}
function bolt(x:f64,z:f64):void{v2(R.V_bolt,x,z);setMem(R.M_look_flash,1);}
function ignite(x:f64,z:f64):void{
  clearFrame(1);fr(0,Field.x,x);fr(0,Field.z,z);project(Signal.zzzzIgnite,0,0);
  if(ignited()!=1)unreachable();v2(R.V_ignite,ignitedX(),ignitedZ());}

// ---- the projected states ----
@inline function lv(slot:i32):f64{return mem(slot);}
function call(signal:i32):void{project(signal,0,0);}
function life(signal:i32):void{call(signal);R.keep_life(signal);}
function clocksSet(mode:f64,cd:f64):void{setMem(R.M_clocks_mode,mode);setMem(R.M_clocks_cd,cd);}
function clocksClear():void{for(let i=0;i<R.CLEARS;i++)setMem(li(R.CLEAR_M,i),ld(R.CLEAR_V,i));}
function rider(site:i32):i32{return li(R.RIDER_BASE,site);}
function gateArm(mask:f64):void{clearFrame(1);R.in_gate();fr(0,Field.zzMask,mask);call(Signal.zzzzWhirlArm);R.keep_gate(Signal.zzzzWhirlArm);}
function setBroke(on:bool):void{clearFrame(1);R.in_life();fr(0,Field.hp,lv(R.M_life_hp));fr(0,Field.broke,on?1:0);life(Signal.bossSupport);}
function tied(amount:f64):void{clearFrame(1);R.in_life();fr(0,Field.amount,amount);life(Signal.bossTie);}

// ---- memory and the riders ----
function ridersOn():f64{return mem(R.M_riders_on);}
function setRider(site:i32,on:bool):void{const w=ridersOn();if(on!=bit(w,site))setMem(R.M_riders_on,on?w+Math.pow(2,f64(site)):w-Math.pow(2,f64(site)));}
function siteAt(i:i32):i32{let k=0;for(let s=0;s<R.SITES;s++)if(bit(ridersOn(),s)){if(k==i)return s;k++;}return -1;}
function siteCount():i32{let k=0;for(let s=0;s<R.SITES;s++)if(bit(ridersOn(),s))k++;return k;}
function clearRiders():void{
  for(let s=0;s<R.SITES;s++)if(bit(ridersOn(),s)){hide(T_LANE,f64(s));v2(R.V_retire,f64(s),addAlive(s)==1?0:1);setRider(s,false);}}
function addAlive(s:i32):f64{return s==0?fo(F.add0Alive):s==1?fo(F.add1Alive):s==2?fo(F.add2Alive):unreachable();}
function addX(s:i32):f64{return s==0?fo(F.add0X):s==1?fo(F.add1X):s==2?fo(F.add2X):unreachable();}
function addZ(s:i32):f64{return s==0?fo(F.add0Z):s==1?fo(F.add1Z):s==2?fo(F.add2Z):unreachable();}

// ---- the host's state the memory decides, written when it moved ----
function heartOf(look:f64,fighting:f64,victoryT:f64,open:f64):f64{return fighting==1&&look==1&&victoryT<0?(open==1?1:0):-1;}
function syncs(write:bool):i32{
  let n=0;
  if(was(R.M_look_visible)!=mem(R.M_look_visible)){n++;if(write)v1(R.V_hidden,mem(R.M_look_visible)==1?0:1);}
  const a=heartOf(was(R.M_look_visible),was(R.M_life_fighting),was(R.M_life_victoryT),was(R.M_life_open));
  const b=heartOf(mem(R.M_look_visible),mem(R.M_life_fighting),mem(R.M_life_victoryT),mem(R.M_life_open));
  if(a!=b){n++;if(write)v1(R.V_heart,b);}
  if(was(R.M_life_hp)!=mem(R.M_life_hp)){n++;if(write)v1(R.V_hp,mem(R.M_life_hp));}
  if(was(R.M_life_stepshield)!=mem(R.M_life_stepshield)){n++;if(write)v1(R.V_shield,mem(R.M_life_stepshield));}
  return n;}

// ---- entries: each a list of steps ----
const N_RESET:i32=4,N_PHASE:i32=5,N_VICTORY:i32=3;
let entry:i32=0,phaseSignal:i32=0;
function count():i32{
  if(entry==E.reset)return N_RESET;if(entry==E.begin||entry==E.phase)return N_PHASE;if(entry==E.victory)return N_VICTORY;
  // update: the head, the couple, each rider, the dome, each chain, the tail, the boundary and its after
  if(entry==E.update)return 6+R.SITES+R.LANDINGS;if(entry==E.think||entry==E.act)return 0;return 1;}
function drawsAt(i:i32):bool{return entry==E.update&&(i==0||i==1||i==count()-1);}
function run(i:i32):void{
  const arg=fo(F.arg);
  if(entry==E.reset){if(i==0)reset0(i32(arg));else if(i==1)clearRiders();else if(i==2)reset2();else reset3();}
  else if(entry==E.begin||entry==E.phase)phaseStep(i,i32(arg));
  else if(entry==E.victory)victoryStep(i);
  else if(entry==E.update)updateStep(i);
  else if(entry==E.intro)intro(arg,fo(F.flag)==1);
  else if(entry==E.hit)hit();
  else if(entry==E.clamp){clearFrame(1);R.in_life();fr(0,Field.share,arg);life(Signal.bossClamp);}
  else if(entry==E.guard){clearFrame(1);R.in_life();fr(0,Field.amount,arg);life(Signal.bossShield);}
  else if(entry==E.tie)tie(arg,fo(F.flag)==1);
  else if(entry==E.seal){clearFrame(1);R.in_life();fr(0,Field.amount,arg);life(Signal.bossSeal);}
  else unreachable();}

function steps(from:i32,verbs:i32):void{
  const n=count();
  for(let i=from;i<n;i++){
    if(drawsAt(i)&&hostDrew){v1(R.V_again,f64(i));syncs(true);return;}
    memory.copy(MARK,R.MEM_BASE,<usize>R.MEMORY*8);const mv=nv,md=hostDrew,dr=drawn();
    run(i);
    const more=i+1<n?1:0;
    if(nv+syncs(false)+more>verbs){
      if(mv==0)unreachable();if(drawn()!=dr)unreachable();
      memory.copy(R.MEM_BASE,MARK,<usize>R.MEMORY*8);nv=mv;hostDrew=md;
      v1(R.V_again,f64(i));syncs(true);return;}
  }
  syncs(true);}

export function onSignal(signal:i32,value:f64,source:i32):void{
  for(let s=0;s<R.MEMORY;s++){const x=Read.present(0,li(R.MEM_F,s))?Read.field(0,li(R.MEM_F,s)):ld(R.MEM_I,s);setMem(s,x);store<f64>(WAS+(<usize>s<<3),x);}
  nv=0;hostDrew=false;entry=signal;
  steps(i32(fo(F.stage)),R.VERBS);
  // the call's memory that moved, then its verbs
  for(let s=0;s<R.MEMORY;s++)if(reinterpret<u64>(mem(s))!=reinterpret<u64>(was(s)))Do_channel(li(R.MEM_C,s),mem(s));
  for(let k=0;k<nv;k++){
    const p=VB+<usize>(k*7)*8,n=i32(load<f64>(p+8));Do_channel(li(R.VERB_C,k*6),load<f64>(p));
    for(let a=0;a<n;a++)Do_channel(li(R.VERB_C,k*6+1+a),load<f64>(p+16+<usize>a*8));}}
@inline function Do_channel(id:i32,value:f64):void{Do.channel(id,value);}

// ---- reset ----
function reset0(phase:i32):void{
  const tiedNow=lv(R.M_life_tied),sealedNow=lv(R.M_life_sealed);
  R.reset_life();clearFrame(1);R.in_life();fr(0,Field.phase,f64(phase));fr(0,Field.share,phase<3?ld(R.PHASE_AT,phase):1);fr(0,Field.tied,tiedNow);fr(0,Field.sealed,sealedNow);
  life(Signal.bossReset);R.reset_clocks();
  setMem(R.M_boundary_mask,0);
  for(let k=0;k<R.POSES;k++)setMem(R.POSE_M+k,ld(R.POSE_I,k));setMem(R.M_look_alpha,1);setMem(R.M_look_dome,0);setMem(R.M_look_visible,0);
  hide(T_SPEAR,0);hide(T_FORK,0);}
function reset2():void{
  setBroke(false);R.reset_support();
  v0(R.V_fieldClear);setMem(R.M_fire_clear,1);setMem(R.M_fire_on,0);
  clocksClear();for(let k=0;k<R.LANDINGS;k++)hide(T_CHAIN,f64(k));}
function reset3():void{
  gateArm(0);
  for(let i=0;i<R.GATES;i++)v3(R.V_mover,f64(i),0,mem(li(R.GATE_WEIGHT,i)));}

// ---- intro ----
function intro(t:f64,short:bool):void{
  if(mem(R.M_look_visible)!=1)setMem(R.M_look_visible,1);
  clearFrame(1);R.in_life();fr(0,Field.t,t);life(Signal.zzzzIntroClock);
  if(wrote(Channel.zzzzIntroTick)&&out(Channel.zzzzIntroTick)==1){
    clearFrame(1);R.in_life();fr(0,Field.t,t);fr(0,Field.amount,short?1:0);life(Signal.bossIntro);
    const flash=wrote(Channel.flash)?out(Channel.flash):mem(R.M_look_flash),struck=wrote(Channel.strike)&&out(Channel.strike)==1;
    setMem(R.M_pose_rise,lv(R.M_life_introrise));setMem(R.M_pose_kneel,lv(R.M_life_introkneel));
    setMem(R.M_look_alpha,lv(R.M_life_introalpha));setMem(R.M_look_flash,flash);
    if(struck)bolt(R.CX+R.BOLT_X,R.CZ+R.BOLT_Z);
  }
  v3(R.V_focus,fo(F.headX),fo(F.headY),fo(F.headZ));}

// ---- begin and enterPhase ----
function phaseStep(i:i32,phase:i32):void{
  if(i==0){
    clearFrame(1);R.in_life();fr(0,Field.phase,f64(phase));life(entry==E.begin?Signal.bossBegin:Signal.bossPhase);
    const mode=wrote(Channel.mode)?out(Channel.mode):0,cd=wrote(Channel.cd)?out(Channel.cd):0,rise=wrote(Channel.rise)?out(Channel.rise):mem(R.M_pose_rise);
    const mask=wrote(Channel.mask)?out(Channel.mask):0,arm=wrote(Channel.arm)?out(Channel.arm):0,spread=wrote(Channel.spread)?out(Channel.spread):0,index=wrote(Channel.index)?out(Channel.index):-1;
    clocksSet(mode,cd);hide(T_SPEAR,0);hide(T_FORK,0);
    setMem(R.M_pose_bend,ld(R.POSE_I,0));setMem(R.M_pose_raise,ld(R.POSE_I,4));setMem(R.M_pose_rise,rise);
    gateArm(f64(i32(mask)));
    setMem(R.M_step_riders,arm);setMem(R.M_step_mask,spread);setMem(R.M_step_chains,index);
  } else if(i==1){if(mem(R.M_step_riders)==1)setBroke(false);clearRiders();}
  else if(i==2){
    if(mem(R.M_step_riders)!=1)return;
    for(let s=0;s<R.SITES;s++){verbN(R.V_add,4,f64(s),ld(R.SITE_X,s),ld(R.SITE_Z,s),0,0);setRider(s,true);R.reset_rider(rider(s));setMem(rider(s)+3,ld(R.SITE_THETA,s));}
  } else if(i==3){
    if(mem(R.M_step_mask)!=1)return;
    setMem(R.M_fire_on,1);
    for(let k=0;k<R.SEEDS;k++)ignite(fo(F.playerX)+ld(R.SEED_X,k),fo(F.playerZ)+ld(R.SEED_Z,k));
  } else {
    const at=i32(mem(R.M_step_chains));if(at>=0&&at<3)feed(li(R.PHASE_LINE,at));}}

// ---- victory ----
function victoryStep(i:i32):void{
  if(i==0){
    clearFrame(1);R.in_life();life(Signal.bossVictory);
    setMem(R.M_clocks_mode,0);hide(T_SPEAR,0);hide(T_FORK,0);
    clocksClear();for(let k=0;k<R.LANDINGS;k++)hide(T_CHAIN,f64(k));
  } else if(i==1)clearRiders();
  else{v0(R.V_fieldOut);setMem(R.M_fire_on,0);gateArm(0);}}

// ---- hit ----
function hit():void{
  const flag=fo(F.flag);
  if(flag>0){
    const site=i32(flag)-1;let k:f64=1;
    if(site<R.SITES&&bit(ridersOn(),site)){
      clearFrame(1);R.in_rider(rider(site));fr(0,Field.x,fo(F.hitX));fr(0,Field.z,fo(F.hitZ));fr(0,Field.px,fo(F.playerX));fr(0,Field.pz,fo(F.playerZ));fr(0,Field.radius,fo(F.arg));
      call(Signal.supportDamage);R.keep_rider(rider(site),Signal.supportDamage);k=wrote(Channel.alpha)?out(Channel.alpha):1;}
    v1(R.V_multiplier,k);return;}
  clearFrame(1);R.in_life();fr(0,Field.amount,fo(F.arg));fr(0,Field.mode,mem(R.M_clocks_mode));life(Signal.bossDamage);
  if(wrote(Channel.show)&&out(Channel.show)==1){const at=wrote(Channel.index)?i32(out(Channel.index)):0;v1(R.V_toast,f64(at>=0&&at<R.IMMUNES?li(R.IMMUNE_LINE,at):-1));}
  if(wrote(Channel.flash)&&out(Channel.flash)==1)setMem(R.M_look_flash,1);}

// ---- update ----
function updateStep(i:i32):void{
  if(i==0)head();else if(i==1)couple();
  else if(i<2+R.SITES)riderStep(R.SITES-1-(i-2));
  else if(i==2+R.SITES)dome();
  else if(i<3+R.SITES+R.LANDINGS)chain(i-3-R.SITES);
  else if(i==3+R.SITES+R.LANDINGS)tail();
  else if(i==4+R.SITES+R.LANDINGS)boundary();
  else boundaryAfter();}
function early():bool{return bit(mem(R.M_step_mask),18);}
const BIT_BROKE:f64=65536,BIT_INVULN:f64=131072,BIT_EARLY:f64=262144,BIT_RIDERS:f64=524288;
const BOUND_DISARM:f64=4,BOUND_HURT:f64=8,BOUND_CLEAR:f64=16,BOUND_X:f64=32,BOUND_Z:f64=64;
function head():void{
  const dt=fo(F.dt),t=fo(F.arg),fighting=fo(F.flag),boss=fo(F.boss);
  setMem(R.M_step_think,0);setMem(R.M_step_dt,0);setMem(R.M_step_hp,0);setMem(R.M_step_riders,0);setMem(R.M_step_mask,0);setMem(R.M_step_chains,0);
  // the life's step at <= 10 Hz on its own accumulator
  let acc=mem(R.M_acc_life)+dt,think:f64=0;setMem(R.M_acc_life,acc);
  if(!(acc+1e-9<.1)){
    clearFrame(1);R.in_life();fr(0,Field.px,fo(F.playerX));fr(0,Field.pz,fo(F.playerZ));fr(0,Field.cx,R.CX);fr(0,Field.cz,R.CZ);fr(0,Field.radius,R.RADIUS);
    fr(0,Field.mounted,fo(F.mounted));fr(0,Field.fighting,fighting);fr(0,Field.mode,mem(R.M_clocks_mode));fr(0,Field.engaged,boss>=2&&boss<=4?1:0);
    fr(0,Field.storm,fo(F.storm));fr(0,Field.armed,boss==1?1:0);fr(0,Field.victory,boss==5?1:0);fr(0,Field.dt,acc);
    life(Signal.bossStep);setMem(R.M_acc_life,0);think=acc;}
  setMem(R.M_step_think,think);
  if(think>0){
    setMem(R.M_boundary_mask,lv(R.M_life_stepmask));if(wrote(Channel.show)&&out(Channel.show)==0){setMem(R.M_look_visible,0);setMem(R.M_look_dome,0);}
    const lab=wrote(Channel.label)?out(Channel.label):0,label:f64=lab==1?1:lab==2?2:0;
    setMem(R.M_bound_radius,wrote(Channel.radius)?out(Channel.radius):0);setMem(R.M_bound_x,wrote(Channel.x)?out(Channel.x):0);setMem(R.M_bound_z,wrote(Channel.z)?out(Channel.z):0);
    setMem(R.M_bound_word,label+(wrote(Channel.disarm)&&out(Channel.disarm)==1?BOUND_DISARM:0)+(wrote(Channel.hurt)&&out(Channel.hurt)==1?BOUND_HURT:0)
      +(wrote(Channel.clear)&&out(Channel.clear)==1?BOUND_CLEAR:0)+(wrote(Channel.x)?BOUND_X:0)+(wrote(Channel.z)?BOUND_Z:0));}
  if(mem(R.M_look_visible)!=1&&lv(R.M_life_victoryT)<0){setMem(R.M_step_mask,BIT_EARLY);return;}
  draw(dt,fighting);
  setMem(R.M_look_dome,mem(R.M_look_visible)==1&&lv(R.M_life_stepdome)==1?1:0);
  if(lv(R.M_life_stepactive)==1&&lv(R.M_life_fighting)==1){
    let cacc=mem(R.M_acc_clocks)+dt,sdt:f64=0;setMem(R.M_acc_clocks,cacc);
    if(!(cacc+1e-9<.1)){
      clearFrame(1);R.in_clocks();fr(0,Field.phase,lv(R.M_life_phase));fr(0,Field.fighting,fighting);fr(0,Field.px,fo(F.playerX));fr(0,Field.pz,fo(F.playerZ));fr(0,Field.dt,cacc);
      call(Signal.zzzArenaFrame);R.keep_clocks(Signal.zzzArenaFrame);setMem(R.M_acc_clocks,0);sdt=cacc;
      if(lv(R.M_life_stepweapon)==1&&wrote(Channel.zzSpearActive)&&out(Channel.zzSpearActive)==1)spear();
    }
    setMem(R.M_step_dt,sdt);
    if(lv(R.M_life_steparm)==1&&sdt>0)setMem(R.M_step_mask,BIT_RIDERS);
    if(lv(R.M_life_stepspread)==1&&sdt>0){
      let chains:f64=0;
      for(let k=0;k<R.LANDINGS;k++){const s=li(R.LAND_STRIKE,k),h=li(R.LAND_HURT,k);
        if(wrote(s)&&out(s)==1)chains+=Math.pow(2,f64(k));if(wrote(h)&&out(h)==1)chains+=Math.pow(2,f64(k+8));}
      setMem(R.M_step_chains,chains);}
  }}
// the fight's draw (titan.fight channel programs, Nalati's titanFightPoseRows), on the life's view of the fight
function smooth(before:f64,want:f64,rate:f64,delta:f64):f64{return before+(want-before)*Math.min(1,delta*rate);}
function draw(delta:f64,fighting:f64):void{
  const victoryT=lv(R.M_life_victoryT),phase=lv(R.M_life_phase),broke=lv(R.M_life_broke),open=lv(R.M_life_open),flashIn=fo(F.flash);
  const active=(fighting>0?1.0:0.0)*(0>victoryT?1.0:0.0),phase2=.1>Math.abs(phase-1);
  if(active!=0)setMem(R.M_pose_kneel,smooth(mem(R.M_pose_kneel),phase2?1:0,1.5,delta));
  if(active!=0)setMem(R.M_pose_stride,smooth(mem(R.M_pose_stride),phase>1?1:0,.5,delta));
  if(victoryT> -.1)setMem(R.M_pose_rise,Math.max(0,1-victoryT/6));
  const want:f64=phase2?(broke!=0?.8:.55):1,alpha=mem(R.M_look_alpha),live=active!=0?smooth(alpha,want,2,delta):alpha;
  setMem(R.M_look_alpha,victoryT> -.1?Math.max(0,1-victoryT/3.5):live);
  setMem(R.M_pose_heartOpen,smooth(mem(R.M_pose_heartOpen),open,6,delta));
  setMem(R.M_look_flash,Math.max(Math.max(0,mem(R.M_look_flash)-delta*3),flashIn));}
function spear():void{
  setMem(R.M_spear_x,mem(R.M_clocks_x));setMem(R.M_spear_z,mem(R.M_clocks_z));
  const x=mem(R.M_spear_x),z=mem(R.M_spear_z);
  if(out(Channel.strike)==1){
    const y=ground(x,z);setMem(R.M_spear_y,y);bolt(x,z);
    if(out(Channel.hurt)==1)strike(S_SPEAR,x,y,z,R.SPEAR_DAMAGE,R.L_SPEAR,true);
    if(out(Channel.spread)==1)ignite(x,z);}
  if(out(Channel.stuck)==1)feed(R.L_STUCK);}
// the ground under a point: the host's groundHeight query (a missed round is answered and run again)
function ground(x:f64,z:f64):f64{Read.groundHeight(x,z);return List.at(0);}
function couple():void{
  const word=mem(R.M_step_mask);
  if(!bit(word,19))return;
  const n=siteCount(),hp=lv(R.M_life_hp),invuln:f64=lv(R.M_life_invuln)==1?1:0;
  clearFrame(1+n);R.in_support();fr(0,Field.dt,mem(R.M_step_dt));fr(0,Field.px,fo(F.playerX));fr(0,Field.pz,fo(F.playerZ));fr(0,Field.hp,hp);fr(0,Field.invuln,invuln);fr(0,Field.count,f64(n));
  for(let i=0;i<n;i++){const s=siteAt(i);fr(i+1,Field.x,addX(s));fr(i+1,Field.z,addZ(s));fr(i+1,Field.hit,addAlive(s));fr(i+1,Field.mode,mem(rider(s)+1));}
  call(Signal.couple);R.keep_support(Signal.couple);
  const index=wrote(Channel.index)?i32(out(Channel.index)):-1,selected=index>=0&&index<n?siteAt(index):-1;
  const newHp=wrote(Channel.hp)?out(Channel.hp):hp,mask=wrote(Channel.mask)?out(Channel.mask):0,broke=wrote(Channel.broke)&&out(Channel.broke)==1;
  if(selected>=0){const b=rider(selected);
    setMem(b+1,R.COMMIT_MODE);setMem(b+2,R.COMMIT_T);
    setMem(b+4,wrote(Channel.x0)?out(Channel.x0):0);setMem(b+6,wrote(Channel.z0)?out(Channel.z0):0);setMem(b+5,wrote(Channel.x1)?out(Channel.x1):0);setMem(b+7,wrote(Channel.z1)?out(Channel.z1):0);}
  clearFrame(1);R.in_life();fr(0,Field.hp,newHp);fr(0,Field.broke,lv(R.M_life_broke));life(Signal.bossSupport);
  setMem(R.M_step_hp,hp);setMem(R.M_step_riders,f64(n));
  setMem(R.M_step_mask,BIT_RIDERS+mask+(broke?BIT_BROKE:0)+(invuln==1?BIT_INVULN:0));}
function riderStep(i:i32):void{
  const word=mem(R.M_step_mask);
  if(!bit(word,19)||f64(i)>=mem(R.M_step_riders))return;
  const site=siteAt(i);if(site<0)unreachable();
  if(bit(word,i)){hide(T_LANE,f64(site));v2(R.V_retire,f64(site),1);setRider(site,false);feed(li(R.BREAK_LINE,siteCount()));return;}
  const b=rider(site),ax=addX(site),az=addZ(site);
  clearFrame(1);R.in_rider(b);fr(0,Field.dt,mem(R.M_step_dt));fr(0,Field.px,fo(F.playerX));fr(0,Field.pz,fo(F.playerZ));fr(0,Field.hp,mem(R.M_step_hp));
  fr(0,Field.invuln,bit(word,17)?1:0);fr(0,Field.ax,ax);fr(0,Field.az,az);
  call(Signal.rider);R.keep_rider(b,Signal.rider);
  for(let k=0;k<R.MARKS;k++)v3(R.V_addMark,f64(site),f64(li(R.MARK_I,k)),out(li(R.MARK_C,k)));
  if(out(Channel.show)==1)lane(f64(site),mem(b+4),mem(b+6),mem(b+5),mem(b+7),4.2,out(Channel.alpha));else hide(T_LANE,f64(site));
  if(out(Channel.hurt)==1)strike(S_WIND,ax,ground(ax,az),az,R.CHARGE_DAMAGE,R.L_CHARGE,true);}
function dome():void{if(bit(mem(R.M_step_mask),16)&&lv(R.M_life_broke)!=1){setBroke(true);setMem(R.M_look_flash,1);}}
function chain(k:i32):void{
  const chains=mem(R.M_step_chains);
  if(early()||!bit(chains,k))return;
  const x=mem(li(R.LAND_X,k)),z=mem(li(R.LAND_Z,k));
  hide(T_CHAIN,f64(k));bolt(x,z);ignite(x,z);
  if(bit(chains,k+8))strike(S_CHAIN,x,fo(F.playerY),z,R.CHAIN_DAMAGE,R.L_CHAIN,false);}
function tail():void{
  if(early())return;
  const t=fo(F.arg),dt=fo(F.dt),think=mem(R.M_step_think);
  if(think>0){clearFrame(1);R.in_life();fr(0,Field.t,t);fr(0,Field.mode,mem(R.M_clocks_mode));fr(0,Field.spearT,mem(R.M_clocks_t));fr(0,Field.chainLeft,mem(R.M_clocks_zzChainLeft));
    fr(0,Field.bend,mem(R.M_pose_bend));fr(0,Field.raise,mem(R.M_pose_raise));life(Signal.bossTell);}
  setMem(R.M_pose_bend,mem(R.M_view_bend));setMem(R.M_pose_raise,mem(R.M_view_raise));setMem(R.M_pose_castL,mem(R.M_view_castL));
  const live:f64=fo(F.flag)==1&&lv(R.M_life_victoryT)<0?1:0;
  for(let i=0;i<R.GATES;i++){
    clearFrame(1);R.in_gate();fr(0,Field.dt,dt);fr(0,Field.open,live);fr(0,Field.amount,R.EASE);fr(0,Field.index,f64(i));
    call(Signal.zzzzWhirlGate);R.keep_gate(Signal.zzzzWhirlGate);
    v3(R.V_mover,f64(i),mem(li(R.GATE_SHOWN,i))==1?1:0,mem(li(R.GATE_WEIGHT,i)));}
  v2(R.V_moversStep,live,think);
  if(mem(R.M_fire_on)==1&&live==1)v2(R.V_fieldStep,1,think);}

// ---- the threshold: the tie press and the boundary's answer ----
function tie(seat:f64,standing:bool):void{
  const boss=fo(F.boss);
  clearFrame(1);R.in_life();fr(0,Field.engaged,boss>=2&&boss<=4?1:0);fr(0,Field.victory,boss==5?1:0);fr(0,Field.hit,standing?1:0);fr(0,Field.mounted,seat);fr(0,Field.storm,fo(F.storm));
  life(Signal.tie);
  const arm=wrote(Channel.arm)&&out(Channel.arm)==1,disarm=wrote(Channel.disarm)&&out(Channel.disarm)==1,index=wrote(Channel.index)?i32(out(Channel.index)):-1;
  if(arm){tied(1);v2(R.V_arm,1,disarm?1:0);}
  if(index>=0&&index<R.TIES&&li(R.TIE_LINE,index)>=0){v1(R.V_toast,f64(li(R.TIE_LINE,index)));verbN(R.V_view,3,f64(T_TIE),1,f64(index),0,0);}}
function bound():f64{return mem(R.M_step_think)>0?mem(R.M_bound_word):-1;}
function boundary():void{
  const word=bound();if(word<0)return;
  v2(R.V_prompt,mem(R.M_bound_radius),word%4);
  if(bit(word,2)){tied(0);v2(R.V_arm,0,0);}
  const px=fo(F.playerX),pz=fo(F.playerZ),x=bit(word,5)?mem(R.M_bound_x):px,z=bit(word,6)?mem(R.M_bound_z):pz;
  if(x-px!=0||z-pz!=0)v2(R.V_hold,x,z);}
function boundaryAfter():void{
  const word=bound();if(word<0)return;
  if(bit(word,3))strike(S_WALL,fo(F.playerX),fo(F.playerY),fo(F.playerZ),R.WALL_DAMAGE,R.L_WALL,false);
  if(bit(word,4)){tied(0);v0(R.V_sky);v0(R.V_record);}}
