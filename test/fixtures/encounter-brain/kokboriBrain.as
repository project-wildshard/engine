import {Read,Do} from './generated/kokboriBrain';
import * as R from './kokboriRows';
// HOST-AUDIT HA18 (lane elites-3): Kokbori's law (the engine's StalkerBrain howler pattern and her kernel's ordered
// effects), an in-step encounter brain over the body her roster stands (format 0.116 `elite`, `howler`), the engine's
// reference (`howlerReference`) line for line. Her memory is the old law's state, clocks, the last hit before her howl,
// her bite and her phase; her three marks her pose (howl, low, snarl); her views the howl's rings, the moments, and the
// host's effects on her pack and her body. No call is cut. The rows' numbers and the frame's ids are `kokboriRows.as`,
// generated from the rows. Math that rounds (sin, cos, atan2, hypot) is the sim's portable math.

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
function view0(index:i32):void{verbN(R.V_view,2,f64(index),0,0,0,0);}
function view1(index:i32,a:f64):void{verbN(R.V_view,3,f64(index),1,a,0,0);}
function view2(index:i32,a:f64,b:f64):void{verbN(R.V_view,4,f64(index),2,a,b,0);}
function view3(index:i32,a:f64,b:f64,c:f64):void{verbN(R.V_view,5,f64(index),3,a,b,c);}
function view5(index:i32,a:f64,b:f64,c:f64,d:f64,e:f64):void{verbN(R.V_view,5,f64(index),5,a,b,c);verbN(R.V_more,2,d,e,0,0,0);}
const HOWLED:i32=0,LOW:i32=1,SNARL:i32=2;
const W_RING:i32=0,W_HIDE:i32=1,W_REGROUPED:i32=2,W_INTERRUPTED:i32=3,W_CLOSED:i32=4,W_HOWL:i32=5,W_SIGNATURE:i32=6,W_REGROUP:i32=7,W_SCARE:i32=8,W_ENCIRCLE:i32=9,W_STAGGER:i32=10;
const DEN:f64=0,HOLD:f64=1,HOWL:f64=2,HUNT:f64=3,HOME:f64=4;
const BITE:f64=0;

let t:f64=0,dt:f64=0,px:f64=0,pz:f64=0,bx:f64=0,by:f64=0,bz:f64=0;
@inline function p2():bool{return mem(R.M_p2)==1;}
@inline function st():f64{return mem(R.M_st);}

function think():void{
  const tdx=px-bx,tdz=pz-bz,d=hypot(tdx,tdz),yaw=atan2(tdx,tdz);
  verbN(R.V_look,2,1,1,0,0,0);
  set(R.M_cd,mem(R.M_cd)-dt);
  const s=st();
  if(s==DEN)verbN(R.V_steer,3,yaw,0,R.S_turns_den,0,0);
  else if(s==HOME){
    verbN(R.V_path,5,R.LAIR_X,R.LAIR_Z,R.S_homePathSeconds,hypot(R.LAIR_X-bx,R.LAIR_Z-bz)>R.S_homeStop?R.S_speeds_home:0,R.S_turns_home);
    if(hypot(bx-R.LAIR_X,bz-R.LAIR_Z)<R.S_homeReset)set(R.M_st,DEN);
  }else if(s==HOLD){
    // 24-32 m out, sliding round the target, and off its line of sight when it looks at her
    const ux=(bx-px)/Math.max(1,d),uz=(bz-pz)/Math.max(1,d);
    const watched=fo(R.F_lookX)*ux+fo(R.F_lookZ)*uz>R.S_hold_watchedDot;
    const r=Math.max(R.S_hold_minRadius,Math.min(R.S_hold_maxRadius,d)),ang=atan2(ux,uz)+(watched?1.0:0.0)*R.S_hold_sidestep;
    const gx=px+sin(ang)*r,gz=pz+cos(ang)*r,gd=hypot(gx-bx,gz-bz);
    verbN(R.V_steer,3,gd>R.S_hold_arrival?atan2(gx-bx,gz-bz):yaw,gd>R.S_hold_arrival?(watched?R.S_speeds_watched:R.S_speeds_hold):0,R.S_turns_hold,0,0);
    setMark(LOW,watched?R.S_hold_watchedLow:R.S_hold_low);
  }else if(s==HOWL)verbN(R.V_steer,4,0,0,R.S_turns_howl,1,0);
  else if(s==HUNT){
    setMark(LOW,0);setMark(SNARL,d<R.S_hunt_snarlDistance?1:0);
    if(fo(R.F_attackPhase)>=0)return;
    if(d<R.S_hunt_attackDistance&&mem(R.M_cd)<=0){set(R.M_bit,0);verbN(R.V_attack,1,R.S_bite_seconds,0,0,0,0);return;}
    const speed=d>R.S_hunt_moveDistance?R.S_speeds_hunt:0;
    if(d>R.S_pathNear)verbN(R.V_path,5,px,pz,R.S_pathSeconds,speed,R.S_turns_hunt);
    else verbN(R.V_steer,3,yaw,speed,R.S_turns_hunt,0,0);}}

function act():void{
  const k=fo(R.F_attackPhase);
  if(st()!=HUNT||k<0)return;
  const tdx=px-bx,tdz=pz-bz,d=hypot(tdx,tdz),yaw=atan2(tdx,tdz);
  verbN(R.V_steer,3,yaw,R.S_speeds_bite,R.S_turns_bite,0,0);
  if(k>=R.S_bite_phase&&mem(R.M_bit)==0){set(R.M_bit,1);if(d<R.S_bite_range)verbN(R.V_touch,5,BITE,0,0,R.S_bite_damage,0);}
  if(k>=1){verbN(R.V_cancel,0,0,0,0,0,0);set(R.M_cd,R.S_bite_cooldown);}}

function update():void{
  const flag=i32(fo(R.F_flag)),engaged=(flag&1)!=0,leashing=(flag&2)!=0;
  if(leashing&&st()!=HOME)set(R.M_st,HOME);
  if(engaged&&(st()==DEN||st()==HOME)){set(R.M_st,p2()?HUNT:HOLD);set(R.M_howlT,R.S_engagedHowl);}
  set(R.M_stT,mem(R.M_stT)+dt);
  if(st()==HOLD&&!p2()){
    set(R.M_howlT,mem(R.M_howlT)-dt);
    if(mem(R.M_howlT)<=0){set(R.M_st,HOWL);set(R.M_stT,0);set(R.M_howlHit,fo(R.F_struck));view0(W_SIGNATURE);view3(W_HOWL,bx,by,bz);}}
  if(st()==HOWL){
    const stT=mem(R.M_stT),wave=(stT*R.S_howl_speed)%R.S_howl_span;
    setMark(HOWLED,Math.min(1,stT/R.S_howl_growSeconds));
    // pale rings ripple out from her
    view5(W_RING,bx,bz,R.S_howl_radius+wave,R.S_howl_strength*(1-wave/R.S_howl_span),t);
    if(fo(R.F_struck)>mem(R.M_howlHit)){
      // hit mid-howl: it breaks; she staggers, the pack scatters
      setMark(HOWLED,0);view0(W_HIDE);view1(W_STAGGER,R.S_howl_stagger);view3(W_SCARE,bx,bz,R.S_howl_scare);view0(W_INTERRUPTED);
      set(R.M_st,HOLD);set(R.M_howlT,R.S_interruptedHowl);
    }else if(stT>R.S_howl_seconds){
      setMark(HOWLED,0);view0(W_HIDE);view0(W_ENCIRCLE);view0(W_CLOSED);
      set(R.M_st,HOLD);set(R.M_howlT,R.S_nextHowl+Read.random()*R.S_randomHowl);}
  }else if(fo(R.F_mark0)!=0)setMark(HOWLED,0);}

export function onSignal(signal:i32,value:f64,source:i32):void{
  if(signal!=R.E_begin&&signal!=R.E_reset&&signal!=R.E_phase&&signal!=R.E_think&&signal!=R.E_act&&signal!=R.E_hit&&signal!=R.E_update)return;
  for(let s=0;s<R.MEMORY;s++){const id=load<i32>(R.MEM_F+(<usize>s<<2));set(s,Read.present(0,id)?Read.field(0,id):load<f64>(R.MEM_I+(<usize>s<<3)));}
  nv=0;
  t=fo(R.F_arg);dt=fo(R.F_dt);px=fo(R.F_playerX);pz=fo(R.F_playerZ);bx=fo(R.F_bodyX);by=fo(R.F_bodyY);bz=fo(R.F_bodyZ);
  if(signal==R.E_begin){setMark(HOWLED,0);set(R.M_st,DEN);set(R.M_howlT,R.S_initialHowl);}
  else if(signal==R.E_reset){set(R.M_st,HOME);view0(W_HIDE);if(fo(R.F_present)==1)setMark(HOWLED,0);}
  else if(signal==R.E_phase){
    set(R.M_p2,1);
    if(fo(R.F_present)==1)view2(W_REGROUP,bx,bz);
    set(R.M_st,HUNT);set(R.M_cd,R.S_phaseCooldown);view0(W_REGROUPED);
  }else if(signal==R.E_hit){
    // the weak point: an arrow from hidden (crouched in tall grass), never in her melee
    const melee=hypot(fo(R.F_hitX)-px,fo(R.F_hitZ)-pz)<R.S_meleeRadius,hidden=fo(R.F_crouched)==1&&fo(R.F_grass)>R.S_grassHeight;
    verbN(R.V_multiplier,1,!melee&&hidden?R.S_hiddenDamage:1,0,0,0,0);
  }else if(signal==R.E_think)think();
  else if(signal==R.E_act)act();
  else update();
  if(nv>R.VERBS)unreachable();
  for(let s=0;s<R.MEMORY;s++)Do.channel(load<i32>(R.MEM_C+(<usize>s<<2)),mem(s));
  for(let k=0;k<nv;k++){
    const p=VB+<usize>(k*7)*8,n=i32(load<f64>(p+8));
    Do.channel(load<i32>(R.VERB_C+(<usize>(k*6)<<2)),load<f64>(p));
    for(let a=0;a<n;a++)Do.channel(load<i32>(R.VERB_C+(<usize>(k*6+1+a)<<2)),load<f64>(p+16+<usize>a*8));}}
