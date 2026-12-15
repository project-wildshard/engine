import {Read,Do} from './generated/windBrain';
import * as R from './windRows';
// HOST-AUDIT HA18 (lane elites): the wind elite's law (the engine's DiverBrain wind pattern and its host's ordered
// effects), an in-step encounter brain over a creature body (format 0.115 `wind`), the engine's reference
// (`windReference`) line for line. Its memory is the old law's clocks and targets, the body's six marks its height and
// wings, its views the tell's line and the moments. A step is cut with `again` where the old law read the world after
// moving the body (the ground under his new place, his head after a turn) or where a host effect lands before a draw
// (a stoop's blow and throw before the cooldown's draw): stage 1 goes on with the mode's step, 2 is a stoop that
// struck, 3 one that grounded. The rows' numbers and the frame's ids are `windRows.as`, generated from the rows. Math
// that rounds (sin, cos, atan2, hypot) is the sim's portable math.

// ---- the sim's portable math (portableMath.ts) ----
function portableAtan(x:f64):f64{
  if(!isFinite(x)||x==0)return Math.atan(x);
  const neg=x<0,a=neg?-x:x;let t:f64=0,base:f64=0;
  if(a>1){t=1/a;base=Math.PI/2;}else t=a;
  for(let i=0;i<3;i++)t/=1+Math.sqrt(1+t*t);
  const t2=t*t;let term=t,sum:f64=0;
  for(let i=1;i<=27;i+=2){sum+=(((i-1)/2)%2==0?term:-term)/f64(i);term*=t2;}
  const small=8*sum,r=base==0?small:(base-small)+6.123233995736766e-17;
  return neg?-r:r;}
function atan2(y:f64,x:f64):f64{
  if(!isFinite(x)||!isFinite(y)||x==0||y==0)return Math.atan2(y,x);
  if(x>0)return portableAtan(y/x);
  const r=portableAtan(y/x);
  return y>=0?(r+3.14159265358979311600e+00)+1.2246467991473532e-16:(r-3.14159265358979311600e+00)-1.2246467991473532e-16;}
function hypot(a:f64,b:f64):f64{
  const sa=Math.abs(a),sb=Math.abs(b);
  if(sa==Infinity||sb==Infinity)return Infinity;
  if(isNaN(sa)||isNaN(sb))return NaN;
  const max=Math.max(sa,sb);if(max==0)return 0;
  const na=sa/max,nb=sb/max;return Math.sqrt(na*na+nb*nb)*max;}
function kSin(x:f64,y:f64):f64{
  const z=x*x,v=z*x;
  const r=8.33333333332248946124e-03+z*(-1.98412698298579493134e-04+z*(2.75573137070700676789e-06+z*(-2.50507602534068634195e-08+z*1.58969099521155010221e-10)));
  return x-((z*(0.5*y-v*r)-y)-v*-1.66666666666666324348e-01);}
function kCos(x:f64,y:f64):f64{
  const z=x*x;
  const r=z*(4.16666666666666019037e-02+z*(-1.38888888888741095749e-03+z*(2.48015872894767294178e-05+z*(-2.75573143513906633035e-07+z*(2.08757232129817482790e-09+z*-1.13596475577881948265e-11)))));
  const hz=0.5*z,w=1-hz;
  return w+(((1-w)-hz)+(z*r-x*y));}
let redHi:f64=0,redLo:f64=0;
function reduced(x:f64):i32{
  const v=x*6.36619772367581382433e-01,c=Math.ceil(v),n=c-0.5<=v?c:c-1;
  const r0=x-n*1.57079632673412561417e+00,w0=n*6.07710050650619224932e-11,y0=r0-w0;
  if(Math.abs(n)<32){redHi=y0;redLo=(r0-y0)-w0;return i32(n);}
  const w=n*6.07710050630396597660e-11,r=r0-w,w2=n*2.02226624879595063154e-21-((r0-r)-w),y=r-w2;
  redHi=y;redLo=(r-y)-w2;return i32(n);}
function sin(x:f64):f64{
  if(!isFinite(x)||x==0||Math.abs(x)>=268435456)return Math.sin(x);
  if(Math.abs(x)<=Math.PI/4)return kSin(x,0);
  const q=((reduced(x)%4)+4)%4;
  return q==0?kSin(redHi,redLo):q==1?kCos(redHi,redLo):q==2?-kSin(redHi,redLo):-kCos(redHi,redLo);}
function cos(x:f64):f64{
  if(!isFinite(x)||Math.abs(x)>=268435456)return Math.cos(x);
  if(Math.abs(x)<=Math.PI/4)return kCos(x,0);
  const q=((reduced(x)%4)+4)%4;
  return q==0?kCos(redHi,redLo):q==1?-kSin(redHi,redLo):q==2?-kCos(redHi,redLo):kSin(redHi,redLo);}

// ---- buffers (a v2 module allocates nothing) ----
const MAXV:i32=16;
const VB:usize=memory.data(MAXV*7*8);let nv:i32=0;
const MEM:usize=memory.data(R.MEMORY*8);
@inline function mem(i:i32):f64{return load<f64>(MEM+(<usize>i<<3));}
function set(i:i32,v:f64):void{if(!isFinite<f64>(v))unreachable();store<f64>(MEM+(<usize>i<<3),v);}
function fo(id:i32):f64{return Read.present(0,id)?Read.field(0,id):0;}

// ---- verbs: [id, n, a..e] ----
function verbN(id:i32,n:i32,a:f64,b:f64,c:f64,d:f64,e:f64):void{
  if(nv>=MAXV)unreachable();
  const p=VB+<usize>(nv*7)*8;store<f64>(p,f64(id));store<f64>(p+8,f64(n));store<f64>(p+16,a);store<f64>(p+24,b);store<f64>(p+32,c);store<f64>(p+40,d);store<f64>(p+48,e);nv++;}
function setMark(i:i32,v:f64):void{verbN(R.V_mark,2,f64(i),v,0,0,0);}
function mark(i:i32):f64{return fo(i==0?R.F_mark0:i==1?R.F_mark1:i==2?R.F_mark2:i==3?R.F_mark3:i==4?R.F_mark4:R.F_mark5);}
function view0(index:i32):void{verbN(R.V_view,2,f64(index),0,0,0,0);}
function view3(index:i32,a:f64,b:f64,c:f64):void{verbN(R.V_view,5,f64(index),3,a,b,c);}
function view8(index:i32,a:f64,b:f64,c:f64,d:f64,e:f64,f:f64,g:f64,h:f64):void{verbN(R.V_view,5,f64(index),8,a,b,c);verbN(R.V_more,5,d,e,f,g,h);}
const ALT:i32=0,SMOOTH:i32=1,FLAP:i32=2,FOLD:i32=3,GROUNDED:i32=4,BANK:i32=5;
const W_WIND:i32=0,W_HIDE:i32=1,W_CRY:i32=2,W_GROUNDED:i32=3,W_SIGNATURE:i32=4;
const SOAR:f64=0,TELL:f64=1,STOOP:f64=2,GROUND:f64=3,CLIMB:f64=4;

// ---- the law ----
let t:f64=0,dt:f64=0,px:f64=0,py:f64=0,pz:f64=0;
@inline function p2():bool{return mem(R.M_p2)==1;}
function cruise():f64{
  if(mem(R.M_over)!=1)return R.ROCK_TOP+(p2()?R.S_cruise_homePhase2:R.S_cruise_home);
  return Math.max(py+(p2()?R.S_cruise_playerPhase2:R.S_cruise_player),fo(R.F_floorBody)+R.S_cruise_clearance);}
function cooldown():void{
  set(R.M_stoopT,p2()?R.S_stoop_phaseCooldown+Read.random()*R.S_stoop_phaseRandom:R.S_stoop_cooldown+Read.random()*R.S_stoop_randomCooldown);}
function done():void{const m=mem(R.M_mode);if(m!=TELL&&m!=STOOP)view0(W_HIDE);}
@inline function tellPeriod():f64{return p2()?R.S_tell_phase2Seconds:R.S_tell_seconds;}
/** soar and climb after the body moved (to ax, az): its height, its wings, the tell's start */
function soar(ax:f64,az:f64,engaged:bool):void{
  const climb=mem(R.M_mode)==CLIMB,top=cruise(),alt=mark(ALT);
  const next=climb?Math.min(top,alt+R.S_orbit_climbSpeed*dt):alt+(top+R.S_cruise_wave*sin(t*R.S_cruise_waveFrequency)-alt)*Math.min(1,dt*R.S_cruise_ease);
  setMark(ALT,next);
  setMark(FLAP,climb?R.S_pose_climbFlap:R.S_pose_soarFlap+R.S_pose_waveFlap*Math.max(0,sin(t*R.S_pose_flapFrequency)));
  setMark(FOLD,0);setMark(GROUNDED,0);setMark(BANK,R.S_pose_bank);
  if(climb&&next>=top-R.S_orbit_arrival)set(R.M_mode,SOAR);
  if(engaged&&mem(R.M_mode)==SOAR){
    set(R.M_stoopT,mem(R.M_stoopT)-dt);
    if(mem(R.M_stoopT)<=0){set(R.M_mode,TELL);set(R.M_stT,0);view0(W_SIGNATURE);view3(W_CRY,ax,fo(R.F_bodyY),az);}}
  done();}

function update(stage:i32):void{
  const flag=i32(fo(R.F_flag)),engaged=(flag&1)!=0,leashing=(flag&2)!=0,mode=mem(R.M_mode);
  if(stage==1&&(mode==SOAR||mode==CLIMB)){soar(fo(R.F_bodyX),fo(R.F_bodyZ),engaged);return;}
  if(stage==1&&mode==TELL){
    const T=tellPeriod(),stT=mem(R.M_stT);
    view8(W_WIND,fo(R.F_headX),fo(R.F_headY),fo(R.F_headZ),px,py+R.S_tell_targetHeight,pz,R.S_tell_alpha+R.S_tell_alphaGrowth*(stT/T),t);
    if(stT>=T){set(R.M_mode,STOOP);set(R.M_stT,0);set(R.M_tx,px);set(R.M_ty,py+R.S_stoop_targetHeight);set(R.M_tz,pz);}
    return;}
  if(stage==2){set(R.M_mode,CLIMB);setMark(ALT,mem(R.M_ty)+R.S_stoop_climbHeight);cooldown();done();return;}
  if(stage==3){
    set(R.M_mode,GROUND);set(R.M_stT,0);setMark(ALT,fo(R.F_floorBody)+R.S_ground_onScale*fo(R.F_scale));view0(W_GROUNDED);
    cooldown();done();return;}
  // stage 0: the step as the old law ran it, to the first read of what the host moves
  const wx=fo(R.F_windX),wz=fo(R.F_windZ);
  set(R.M_stT,mem(R.M_stT)+dt);
  const home=leashing||!engaged;
  set(R.M_over,home?0:1);
  const cx=home?R.ROCK_X:px,cz=home?R.ROCK_Z:pz;
  set(R.M_cx,mem(R.M_cx)+(cx+wx*R.S_orbit_windScale-mem(R.M_cx))*Math.min(1,dt*R.S_orbit_ease));
  set(R.M_cz,mem(R.M_cz)+(cz+wz*R.S_orbit_windScale-mem(R.M_cz))*Math.min(1,dt*R.S_orbit_ease));
  const rad=R.S_orbit_radius,bx=fo(R.F_bodyX),bz=fo(R.F_bodyZ);
  if(mode==SOAR||mode==CLIMB){
    const ang=mem(R.M_ang)+dt*R.S_orbit_speed/rad;
    set(R.M_ang,ang);
    const tx=mem(R.M_cx)+cos(ang)*rad,tz=mem(R.M_cz)+sin(ang)*rad;
    const k=mode==CLIMB?R.S_orbit_climbEase:R.S_orbit_soarEase;
    const ax=bx+(tx-bx)*Math.min(1,dt*k),az=bz+(tz-bz)*Math.min(1,dt*k);
    verbN(R.V_position,2,ax,az,0,0,0);verbN(R.V_yaw,2,atan2(-sin(ang),cos(ang)),1,0,0,0);
    // over the player his height reads the ground under his new place: the host stands him there first
    if(mem(R.M_over)==1)verbN(R.V_again,1,1,0,0,0,0);else soar(ax,az,engaged);
  }else if(mode==TELL){
    const T=tellPeriod(),stT=mem(R.M_stT);
    setMark(FLAP,R.S_pose_tellFlap);setMark(FOLD,R.S_pose_tellFold*(stT/T));setMark(BANK,0);
    // the line leaves his head as he turns to you: the host turns him first
    verbN(R.V_yaw,2,atan2(px-bx,pz-bz),1,0,0,0);verbN(R.V_again,1,1,0,0,0,0);
  }else if(mode==STOOP){
    setMark(FOLD,1);setMark(FLAP,0);
    const fx=bx,fy=mark(ALT),fz=bz,tx=mem(R.M_tx),ty=mem(R.M_ty),tz=mem(R.M_tz);
    let dx=tx-fx,dy=ty-fy,dz=tz-fz;
    const L=Math.sqrt(dx*dx+dy*dy+dz*dz),step=R.S_stoop_speed*dt;
    view8(W_WIND,fx,fy,fz,tx,ty,tz,R.S_stoop_alpha,t);
    if(L<=step+R.S_stoop_arrival){
      view0(W_HIDE);
      verbN(R.V_position,2,tx,tz,0,0,0);
      if(hypot(px-tx,pz-tz)<R.S_stoop_range&&py-fo(R.F_floorPlayer)<R.S_stoop_playerHeight){
        const kx=px-fx,kz=pz-fz;let length=hypot(kx,kz);if(length==0||isNaN(length))length=1;
        verbN(R.V_touch,5,0,0,0,R.S_stoop_damage,0);verbN(R.V_dash,3,kx/length*R.KNOCK_V,kz/length*R.KNOCK_V,R.KNOCK_S,0,0);
        verbN(R.V_again,1,2,0,0,0,0);
      }else verbN(R.V_again,1,3,0,0,0,0);
    }else{
      const scale=step/L;
      dx*=scale;dy*=scale;dz*=scale;
      const altitude=mark(ALT)+dy;
      verbN(R.V_position,2,bx+dx,bz+dz,0,0,0);setMark(ALT,altitude);setMark(SMOOTH,altitude);verbN(R.V_yaw,2,atan2(dx,dz),1,0,0,0);
    }
  }else if(mode==GROUND){
    setMark(GROUNDED,1);setMark(FOLD,0);setMark(FLAP,0);
    setMark(ALT,fo(R.F_floorBody)+R.S_ground_idleScale*fo(R.F_scale));
    if(mem(R.M_stT)>R.S_ground_seconds){set(R.M_mode,CLIMB);setMark(GROUNDED,0);}
    done();
  }else unreachable();}

export function onSignal(signal:i32,value:f64,source:i32):void{
  if(signal!=R.E_begin&&signal!=R.E_reset&&signal!=R.E_phase&&signal!=R.E_think&&signal!=R.E_hit&&signal!=R.E_update)return;
  for(let s=0;s<R.MEMORY;s++){const id=load<i32>(R.MEM_F+(<usize>s<<2));set(s,Read.present(0,id)?Read.field(0,id):load<f64>(R.MEM_I+(<usize>s<<3)));}
  nv=0;
  t=fo(R.F_arg);dt=fo(R.F_dt);px=fo(R.F_playerX);py=fo(R.F_playerY);pz=fo(R.F_playerZ);
  const stage=i32(fo(R.F_stage));
  if(signal==R.E_begin){
    if(stage==0){verbN(R.V_body,2,R.SPAWN_X,R.SPAWN_Z,0,0,0);verbN(R.V_again,1,1,0,0,0,0);}
    else{set(R.M_cx,R.ROCK_X);set(R.M_cz,R.ROCK_Z);setMark(ALT,cruise());setMark(FLAP,R.S_pose_initialFlap);set(R.M_mode,SOAR);set(R.M_stoopT,R.S_initialCooldown);}
  }else if(signal==R.E_reset){set(R.M_p2,0);set(R.M_mode,CLIMB);view0(W_HIDE);}
  else if(signal==R.E_phase)set(R.M_p2,1);
  else if(signal==R.E_think){verbN(R.V_look,2,1,1,0,0,0);verbN(R.V_steer,4,0,0,R.S_lookTurn,1,0);}
  else if(signal==R.E_hit){
    const dx=fo(R.F_headX)-fo(R.F_hitX),dy=fo(R.F_headY)-fo(R.F_hitY),dz=fo(R.F_headZ)-fo(R.F_hitZ);
    verbN(R.V_multiplier,1,mem(R.M_mode)==GROUND?(Math.sqrt(dx*dx+dy*dy+dz*dz)<R.HEAD_R*fo(R.F_scale)+.12?1:R.S_ground_damage):1,0,0,0,0);
  }else update(stage);
  if(nv>R.VERBS)unreachable();
  // the memory, then the verbs in order
  for(let s=0;s<R.MEMORY;s++)Do.channel(load<i32>(R.MEM_C+(<usize>s<<2)),mem(s));
  for(let k=0;k<nv;k++){
    const p=VB+<usize>(k*7)*8,n=i32(load<f64>(p+8));
    Do.channel(load<i32>(R.VERB_C+(<usize>(k*6)<<2)),load<f64>(p));
    for(let a=0;a<n;a++)Do.channel(load<i32>(R.VERB_C+(<usize>(k*6+1+a)<<2)),load<f64>(p+16+<usize>a*8));}}
