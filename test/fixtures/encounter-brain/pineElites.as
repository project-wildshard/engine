import {Read,Do,List} from './generated/pineElites';
import * as R from './pineElitesRows';
// HOST-AUDIT HA18 (lane pine-elites-3): Pine Hollow's four elite laws in one module (`pine.elites`), in-step encounter
// brains in their spawn-script guests' places (format 0.116 `elite`, 0.118 `script`): Old Blackpaw, Ironhide, the Ghost
// Stag and the Imperial Bull (his main and both rivals). The engine's references (test/helpers/scriptEliteLaws.ts) line
// for line. A call is its law's by the memory its frame carries (`bp.`, `ih.`, `gs.`, `ib.`); the memory is the guest's
// state slots. Entries: `begin` (start), `act` (a forced move, `arg` its signal), `update` (tick; `flag` 1 engaged, 2
// leashing, 4 phase two). Draws are the guest's own stream (the bank's algorithm 2). Ids, numbers and the lairs are
// `pineElitesRows.as`, generated from the brain rows. Views: 0 the strike (an index into the law's strikes), then its
// cues, then its acts (the Bull's rise, release, rally, height).

// ---- buffers (a v2 module allocates nothing) ----
const MAXV:i32=10;
const VB:usize=memory.data(MAXV*6*8);const VN:usize=memory.data(MAXV*4);let nv:i32=0;
const MEM:usize=memory.data(16*8);
@inline function li(base:usize,i:i32):i32{return load<i32>(base+(<usize>i<<2));}
@inline function m(i:i32):f64{return load<f64>(MEM+(<usize>i<<3));}
function set(i:i32,v:f64):void{if(!isFinite<f64>(v))unreachable();store<f64>(MEM+(<usize>i<<3),v);}
function fo(id:i32):f64{return Read.present(0,id)?Read.field(0,id):0;}
function verb(id:f64,n:i32,a:f64,b:f64,c:f64):void{
  if(nv>=MAXV||nv>=R.VERBS)unreachable();
  const p=VB+<usize>(nv*6)*8;store<f64>(p,id);store<f64>(p+8,a);store<f64>(p+16,b);store<f64>(p+24,c);
  store<i32>(VN+(<usize>nv<<2),n);nv++;}
function ground(x:f64,z:f64):f64{Read.groundHeight(x,z);return List.at(0);}

// ---- slots (each law's memory, in its guest's order) ----
const MODE:i32=0,MODET:i32=1,WX:i32=2,WZ:i32=3,WANDERT:i32=4;
const ROARCD:i32=5,SWIPET:i32=6;            // Blackpaw
const AGAIN:i32=5;                          // Ironhide
const CD:i32=5,LASTHIT:i32=6,FADET:i32=7,AUTOT:i32=8; // the Ghost Stag
const BUGLED:i32=5,CALL:i32=6;              // the Imperial Bull
const ENGAGED:i32=1,LEASHING:i32=2,PHASE2:i32=4;

// ---- the call's frame ----
let flag:i32=0,dt:f64=0,alive:f64=0,x:f64=0,z:f64=0,px:f64=0,pz:f64=0;

// ---- verbs ----
function mode(v:f64):void{set(MODE,v);set(MODET,0);}
function steer(yaw:f64,speed:f64,turn:f64):void{verb(f64(R.V_steer),3,yaw,speed,turn);}
function place(tx:f64,tz:f64):void{verb(f64(R.V_place),2,tx,tz,0);}
function hidden(on:f64):void{verb(f64(R.V_hidden),1,on,0,0);}
function look(weight:f64):void{verb(f64(R.V_look),1,weight,0,0);}
function stop():void{verb(f64(R.V_cancel),0,0,0,0);}
function strike(at:f64):void{verb(f64(R.V_view),3,0,1,at);}
function cue(at:f64):void{verb(f64(R.V_view),2,at,0,0);}
function act(at:f64,n:i32,b:f64,c:f64):void{verb(f64(R.V_view),n,at,b,c);}

function heading(ax:f64,az:f64,tx:f64,tz:f64):f64{return Math.atan2(tx-ax,tz-az);}
function distance(ax:f64,az:f64,tx:f64,tz:f64):f64{const dx=tx-ax,dz=tz-az;return Math.sqrt(dx*dx+dz*dz);}

/** The wander every elite but Blackpaw shares: a new point in the lair every 7 to 15 s. */
function wander(lairX:f64,lairZ:f64,lairRadius:f64,awareRadius:f64,d:f64):void{
  set(WANDERT,m(WANDERT)-dt);
  if(m(WANDERT)<=0){
    set(WANDERT,7+Read.random()*8);
    const angle=Read.random()*Math.PI*2,r=Read.random()*lairRadius*0.6;
    set(WX,lairX+Math.cos(angle)*r);set(WZ,lairZ+Math.sin(angle)*r);
  }
  steer(heading(x,z,m(WX),m(WZ)),distance(x,z,m(WX),m(WZ))>1.5&&m(WANDERT)<5?1.1:0,1.5);
  look(d<awareRadius?0.8:0);
}
/** The leash home every elite but Blackpaw shares. */
function homeward(lairX:f64,lairZ:f64):void{
  const home=distance(x,z,lairX,lairZ);
  steer(heading(x,z,lairX,lairZ),home>3?4:0,2.5);look(0);
}

// ---- Old Blackpaw (strikes charge, chargePhase2, roar, roarPhase2, swipe; cues burst, signature, growl) ----
function bpLurk():void{place(R.BP_mouthX,R.BP_mouthZ);hidden(1);mode(2);}
function bpBurst():void{place(R.BP_burstX,R.BP_burstZ);hidden(0);cue(1);cue(2);mode(3);}
function bpRoar(p2:bool):void{mode(3);strike(p2?3:2);cue(3);}
function blackpaw(signal:i32):void{
  const p2=(flag&PHASE2)!=0;
  if(signal==R.E_begin){set(ROARCD,0);set(SWIPET,-1);bpLurk();return;}
  if(signal==R.E_act){
    if(fo(R.F_hidden)>0)bpBurst();
    if(fo(R.F_arg)==1)bpRoar(p2);else{strike(p2?1:0);mode(4);}
    return;}
  if(alive==0)return;
  set(MODET,m(MODET)+dt);set(ROARCD,m(ROARCD)-dt);
  const d=distance(x,z,px,pz),yaw=heading(x,z,px,pz);
  if((flag&LEASHING)!=0||(flag&ENGAGED)==0){
    stop();look(0);
    if(m(MODE)==2)return;
    const home=distance(x,z,R.BP_mouthX,R.BP_mouthZ);
    if(home>2.5){steer(heading(x,z,R.BP_mouthX,R.BP_mouthZ),2.2,2);return;}
    if(d>35)bpLurk();return;}
  look(1);
  if(m(MODE)==2){bpBurst();bpRoar(p2);return;}
  if(m(MODE)==3){
    if(fo(R.F_attackPhase)!=0)return;
    set(ROARCD,p2?5.5:10);
    if(d>5){strike(p2?1:0);mode(4);}else mode(6);
    return;}
  if(m(MODE)==4||m(MODE)==5){if(fo(R.F_attackPhase)==0)mode(6);return;}
  if(m(MODE)!=6)mode(6);
  steer(yaw,d>3?(p2?4:3.2):0,2.2);
  if(m(ROARCD)<=0&&d<12)bpRoar(p2);
  else if(d<3.6){strike(4);mode(5);}
  else if(d>7&&d<22&&m(MODET)>2.2){strike(p2?1:0);mode(4);}
}

// ---- Ironhide (strikes again, charge, chargePhase2; cues squeal, grunt, signature) ----
function ironhide(signal:i32):void{
  if(signal==R.E_begin){mode(0);set(WANDERT,0);set(AGAIN,0);return;}
  if(signal==R.E_act){if(fo(R.F_arg)==1){strike(1);mode(3);}return;}
  if(alive==0)return;
  set(MODET,m(MODET)+dt);
  const d=distance(x,z,px,pz),yaw=heading(x,z,px,pz);
  if((flag&LEASHING)!=0){stop();set(AGAIN,0);mode(1);homeward(R.IH_lairX,R.IH_lairZ);return;}
  if((flag&ENGAGED)==0){wander(R.IH_lairX,R.IH_lairZ,R.IH_lairRadius,R.IH_awareRadius,d);return;}
  const p2=(flag&PHASE2)!=0;
  look(1);
  if(m(MODE)==3){
    if(fo(R.F_attackPhase)==2&&fo(R.F_strikeTime)<dt*1.5)cue(1);
    if(fo(R.F_attackPhase)==0){
      if(m(AGAIN)!=0){set(AGAIN,0);strike(0);return;}
      mode(2);
    }
    return;}
  const side:f64=Math.sin(fo(R.F_seed)*31)>0?1:-1;
  const bend=Math.max(-1,Math.min(1,(d-13)/8))*0.9*side;
  steer(yaw+side*Math.PI/2-bend,4.2,2.8);
  if(m(MODE)==0||m(MODE)==1)mode(2);
  if(m(MODET)>(p2?1.4:2.6)&&d<30){
    strike(p2?2:1);
    set(AGAIN,p2&&Read.random()<0.55?1:0);
    cue(2);cue(3);mode(3);
  }
}

// ---- the Ghost Stag (no strikes; cues fade, call, signature, reappear) ----
const SIDES:usize=memory.data<f64>([0,0.6,-0.6,1.2,-1.2,1.8,-1.8,Math.PI]);
function fleeHeading(homeX:f64,homeZ:f64,leash:f64):f64{
  let ax=x-px,az=z-pz;
  const length=Math.max(1e-9,Math.sqrt(ax*ax+az*az));ax/=length;az/=length;
  const lx=x-homeX,lz=z-homeZ,ld=Math.sqrt(lx*lx+lz*lz);
  if(ld>1e-3){
    const out=Math.min(1,ld/leash),k=out*out;
    let tx=-lz/ld,tz=lx/ld;
    if(tx*ax+tz*az<0){tx=-tx;tz=-tz;}
    ax=ax*(1-k)+tx*k-lx/ld*k*0.6;
    az=az*(1-k)+tz*k-lz/ld*k*0.6;
  }
  return Math.atan2(ax,az);
}
function gsVanish():void{
  hidden(1);stop();cue(1);cue(2);cue(3);
  set(FADET,2);set(CD,(flag&PHASE2)!=0?2.4:4.5);mode(2);
}
function gsAppear(ax:f64,az:f64):void{place(ax,az);hidden(0);cue(4);mode(3);}
function gsComeback():void{
  const yaw=fo(R.F_targetYaw);
  for(let i=0;i<8;i++){
    const side=load<f64>(SIDES+(<usize>i<<3));
    const r=14+Read.random()*4,ax=px+Math.sin(yaw+side)*r,az=pz+Math.cos(yaw+side)*r;
    if(Math.abs(ax)>R.GS_bound||Math.abs(az)>R.GS_bound||distance(ax,az,R.GS_lairX,R.GS_lairZ)>R.GS_leashRadius-12)continue;
    const y=ground(ax,az);
    if(Math.abs(y-ground(px,pz))>6)continue;
    gsAppear(ax,az);return;
  }
  gsAppear(x,z);
}
function ghost(signal:i32):void{
  if(signal==R.E_begin){mode(0);set(WANDERT,0);set(CD,3);set(LASTHIT,-1000000);set(FADET,0);set(AUTOT,5);return;}
  if(signal==R.E_act){gsVanish();return;}
  if(alive==0)return;
  set(MODET,m(MODET)+dt);
  const d=distance(x,z,px,pz),yaw=heading(x,z,px,pz);
  if((flag&LEASHING)!=0){stop();hidden(0);mode(1);homeward(R.GS_lairX,R.GS_lairZ);return;}
  if((flag&ENGAGED)==0){wander(R.GS_lairX,R.GS_lairZ,R.GS_lairRadius,R.GS_awareRadius,d);return;}
  const p2=(flag&PHASE2)!=0,hit=fo(R.F_lastHit)>m(LASTHIT);
  set(CD,m(CD)-dt);if(hit)set(LASTHIT,fo(R.F_lastHit));
  if(m(MODE)==2){set(FADET,m(FADET)-dt);if(m(FADET)<=0)gsComeback();return;}
  if(m(CD)<=0&&(hit||d<12)){gsVanish();return;}
  if(p2&&m(MODE)==4){set(AUTOT,m(AUTOT)-dt);if(m(AUTOT)<=0&&m(CD)<=0){set(AUTOT,3.5+Read.random()*1.5);gsVanish();return;}}
  if(m(MODE)==3){steer(yaw,0,4);look(1);if(m(MODET)>(p2?1.1:1.6)||hit)mode(4);return;}
  if(m(MODE)!=4)mode(4);
  steer(fleeHeading(R.GS_lairX,R.GS_lairZ,R.GS_leashRadius*0.55),7,3.2);look(0);
  if(m(MODET)>2.6+(fo(R.F_seed)%1)*1.4)mode(3);
}

// ---- the Imperial Bull (strikes charge, chargePhase2, rival; cues bugle, signature, call; acts rise, release, rally,
// height), for whichever of his bodies calls (`script.self`) ----
function rival():void{
  const self=fo(R.F_self);
  if((flag&ENGAGED)==0||(flag&LEASHING)!=0){
    set(CALL,fo(R.F_call));
    if(alive!=0){stop();act(5,1,0,0);}return;}
  if(alive==0){
    if(fo(R.F_call)<=m(CALL))return;
    set(CALL,fo(R.F_call));
    const side:f64=self==R.IB_rival0?1:-1,yaw=fo(R.F_callYaw)+side*Math.PI/2;
    let rx=px+Math.sin(yaw)*55,rz=pz+Math.cos(yaw)*55;
    if(Math.abs(rx)>R.IB_bound||Math.abs(rz)>R.IB_bound){rx=px-Math.sin(yaw)*40;rz=pz-Math.cos(yaw)*40;}
    act(4,3,rx,rz);cue(1);mode(0);return;}
  const yaw=heading(x,z,px,pz);
  if(m(MODE)==3){if(fo(R.F_attackPhase)==0)mode(0);return;}
  const d=fo(R.F_distance);
  steer(yaw,d>16?7:1.5,2.5);look(1);
  if(d<20&&Read.random()<dt*0.6){strike(2);mode(3);}
}
function bull(signal:i32):void{
  const p2=(flag&PHASE2)!=0;
  if(signal==R.E_begin){mode(0);set(WANDERT,0);set(BUGLED,-1);set(CALL,0);return;}
  if(signal==R.E_act){if(fo(R.F_arg)==1)mode(2);else{strike(p2?1:0);mode(3);}return;}
  if(fo(R.F_self)!=R.IB_main){rival();return;}
  if(alive==0||fo(R.F_target)==0)return;
  set(MODET,m(MODET)+dt);
  const d=distance(x,z,px,pz),yaw=heading(x,z,px,pz);
  if((flag&LEASHING)!=0){stop();set(BUGLED,-1);mode(1);homeward(R.IB_lairX,R.IB_lairZ);return;}
  if((flag&ENGAGED)==0){wander(R.IB_lairX,R.IB_lairZ,R.IB_lairRadius,R.IB_awareRadius,d);return;}
  look(1);
  if(m(MODE)==2){
    steer(yaw,0,2);act(7,2,12,0);
    if(m(MODET)>0.2&&m(MODET)-dt<=0.2)cue(1);
    if(m(MODET)>=1.8){act(6,3,yaw,m(CALL)+1);set(CALL,m(CALL)+1);mode(4);}
    return;}
  if(m(MODE)==3){if(fo(R.F_attackPhase)==0)mode(4);return;}
  if(m(MODE)!=4)mode(4);
  const phase:f64=p2?1:0;
  if(m(BUGLED)<phase&&fo(R.F_addsAlive)==1&&(fo(R.F_dusk)>0.45||fo(R.F_night)>0.45)){set(BUGLED,phase);mode(2);cue(2);return;}
  const back:f64=d<18?-1:d>26?1:0;
  const side:f64=Math.sin(fo(R.F_clock)*0.7+fo(R.F_seed)*9)>0?1:-1;
  steer(back==0?yaw+side*1.2:back>0?yaw:yaw+Math.PI,back==0?1.2:3.5,2.2);
  if(m(MODET)>(p2?2:3.2)){strike(p2?1:0);cue(3);mode(3);}
}

export function onSignal(signal:i32,value:f64,source:i32):void{
  if(signal!=R.E_begin&&signal!=R.E_act&&signal!=R.E_update)return;
  // the call's law: the one whose memory its frame carries
  let law:i32=-1;
  for(let k=0;k<R.LAWS;k++)if(Read.present(0,li(R.MEM_F,li(R.LAW_AT,k)))){law=k;break;}
  if(law<0)return;
  const at=li(R.LAW_AT,law),count=li(R.LAW_AT,law+1)-at;
  for(let s=0;s<count;s++){const id=li(R.MEM_F,at+s);set(s,Read.present(0,id)?Read.field(0,id):load<f64>(R.MEM_I+(<usize>(at+s)<<3)));}
  nv=0;
  flag=i32(fo(R.F_flag));dt=fo(R.F_dt);alive=fo(R.F_alive);
  x=fo(R.F_bodyX);z=fo(R.F_bodyZ);px=fo(R.F_playerX);pz=fo(R.F_playerZ);
  if(law==0)blackpaw(signal);else if(law==1)ironhide(signal);else if(law==2)ghost(signal);else bull(signal);
  for(let s=0;s<count;s++)Do.channel(li(R.MEM_C,at+s),m(s));
  for(let k=0;k<nv;k++){
    const p=VB+<usize>(k*6)*8,n=load<i32>(VN+(<usize>k<<2));
    Do.channel(li(R.VERB_C,k*6),load<f64>(p));
    for(let a=0;a<n;a++)Do.channel(li(R.VERB_C,k*6+1+a),load<f64>(p+8+<usize>a*8));}
}
