import {Read,Do,List} from './generated/aqbarsBrain';
import * as R from './aqbarsRows';
// HOST-AUDIT HA18 (lane elites-2): Aqbars' law (the engine's StalkerBrain pouncer pattern and its kernel's ordered
// effects), an in-step encounter brain over the body his roster stands (format 0.116 `elite`), the engine's reference
// (`pouncerReference`) line for line. Its memory is the old law's state, clocks, leap ends and goal; the body's three
// marks its pose (low, leap, snarl); its views the tell's ring and the moments. The update is cut once with `again`:
// the leap writes his place, and stage 1 reads the ground there for his height. The rows' numbers, ledges and the
// frame's ids are `aqbarsRows.as`, generated from the rows. Math that rounds (sin, atan2, hypot) is the sim's portable
// math.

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
/** the ground under a point: the host's groundHeight query (a missed round is answered and run again) */
function ground(x:f64,z:f64):f64{Read.groundHeight(x,z);return List.at(0);}

// ---- verbs: [id, n, a..e] ----
function verbN(id:i32,n:i32,a:f64,b:f64,c:f64,d:f64,e:f64):void{
  if(nv>=MAXV)unreachable();
  const p=VB+<usize>(nv*7)*8;store<f64>(p,f64(id));store<f64>(p+8,f64(n));store<f64>(p+16,a);store<f64>(p+24,b);store<f64>(p+32,c);store<f64>(p+40,d);store<f64>(p+48,e);nv++;}
function setMark(i:i32,v:f64):void{verbN(R.V_mark,2,f64(i),v,0,0,0);}
function view0(index:i32):void{verbN(R.V_view,2,f64(index),0,0,0,0);}
function view3(index:i32,a:f64,b:f64,c:f64):void{verbN(R.V_view,5,f64(index),3,a,b,c);}
function view5(index:i32,a:f64,b:f64,c:f64,d:f64,e:f64):void{verbN(R.V_view,5,f64(index),5,a,b,c);verbN(R.V_more,2,d,e,0,0,0);}
const LOW:i32=0,LEAPING:i32=1,SNARL:i32=2;
const W_RING:i32=0,W_HIDE:i32=1,W_OPENED:i32=2,W_GROWL:i32=3,W_SIGNATURE:i32=4;
const LURK:f64=0,STALK:f64=1,TELL:f64=2,LEAP:f64=3,OPEN:f64=4,SWIPE:f64=5,PERCH:f64=6,HOME:f64=7;
const SWIPE_STRIKE:f64=0,POUNCE_STRIKE:f64=1;
// three's MathUtils.lerp
@inline function lerp(x:f64,y:f64,t:f64):f64{return (1-t)*x+t*y;}

// ---- the law ----
let t:f64=0,dt:f64=0,px:f64=0,py:f64=0,pz:f64=0,bx:f64=0,by:f64=0,bz:f64=0;
@inline function p2():bool{return mem(R.M_p2)==1;}
@inline function st():f64{return mem(R.M_st);}
function lx(i:i32):f64{return load<f64>(R.LEDGES+(<usize>(i*4))*8);}
function ly(i:i32):f64{return load<f64>(R.LEDGES+(<usize>(i*4+1))*8);}
function lz(i:i32):f64{return load<f64>(R.LEDGES+(<usize>(i*4+2))*8);}
function lr(i:i32):f64{return load<f64>(R.LEDGES+(<usize>(i*4+3))*8);}
/** the height it stands at: the ground under it, or a ledge it is on */
function standY(x:f64,z:f64,under:f64):f64{
  let y=under;
  for(let i=0;i<R.LEDGE_N;i++)if(hypot(x-lx(i),z-lz(i))<lr(i)+R.S_ledgeMargin)y=Math.max(y,ly(i));
  return y;}
/** the ledge to perch on to pounce at the target, or -1 */
function perchFor():i32{
  let best:i32=-1,bd:f64=Infinity;
  for(let i=0;i<R.LEDGE_N;i++){
    const up=ly(i)-py,d=hypot(lx(i)-px,lz(i)-pz);
    if(up<R.S_perch_minHeight||up>R.S_perch_maxHeight||d<R.S_perch_minDistance||d>R.S_perch_maxDistance)continue;
    if(d<bd){bd=d;best=i;}}
  return best;}
function startTell():void{
  set(R.M_st,TELL);set(R.M_stT,0);set(R.M_fx,bx);set(R.M_fy,by);set(R.M_fz,bz);set(R.M_tx,px);set(R.M_ty,fo(R.F_floorPlayer));set(R.M_tz,pz);
  setMark(LOW,1);setMark(SNARL,1);view0(W_SIGNATURE);view3(W_GROWL,bx,by,bz);}
function retreat():void{
  let best:i32=-1,bd:f64=-1;
  for(let i=0;i<R.LEDGE_N;i++){const up=ly(i)-ground(lx(i),lz(i)),d=hypot(lx(i)-bx,lz(i)-bz);if(up>R.S_perch_retreatHeight&&d<R.S_perch_retreatDistance&&d>bd){bd=d;best=i;}}
  if(best>=0){set(R.M_fx,bx);set(R.M_fy,by);set(R.M_fz,bz);set(R.M_tx,lx(best));set(R.M_ty,ly(best));set(R.M_tz,lz(best));set(R.M_st,LEAP);set(R.M_stT,0);set(R.M_goal,1);}}
function hurt(strike:f64,damage:f64):void{verbN(R.V_touch,5,strike,0,0,damage,0);}
/** the rest of the step after the leap's place: its height, heading and pose, its landing, then the open and the perch */
function afterLeap():void{
  if(st()==LEAP){
    const k=Math.min(1,mem(R.M_stT)/R.S_pounce_seconds),fx=mem(R.M_fx),fz=mem(R.M_fz),tx=mem(R.M_tx),tz=mem(R.M_tz);
    const y=lerp(mem(R.M_fy),mem(R.M_ty),k)+sin(k*Math.PI)*R.S_pounce_arcHeight;
    verbN(R.V_offset,2,y-fo(R.F_floorBody),-1,0,0,0);
    verbN(R.V_yaw,2,atan2(tx-fx,tz-fz),1,0,0,0);
    setMark(LEAPING,sin(k*Math.PI)*R.S_pose_leapSwing+R.S_pose_leapBase);setMark(LOW,0);
    if(k>=1){
      setMark(LEAPING,0);setMark(SNARL,0);
      view0(W_HIDE);
      if(mem(R.M_goal)==1){set(R.M_st,PERCH);set(R.M_cd,R.S_perch_cooldown);return;}
      if(hypot(px-tx,pz-tz)<R.S_pounce_range){
        hurt(POUNCE_STRIKE,R.S_pounce_damage);
        const dx=px-fx,dz=pz-fz;let d=hypot(dx,dz);if(d==0||isNaN(d))d=1;
        const x=dx/d,z=dz/d;let length=hypot(x,z);if(length==0||isNaN(length))length=1;
        verbN(R.V_dash,3,x/length*R.KNOCK_V,z/length*R.KNOCK_V,R.KNOCK_S,0,0);
        set(R.M_st,p2()?PERCH:STALK);set(R.M_cd,R.S_pounce_cooldown);
        if(p2())retreat();
      }else{set(R.M_st,OPEN);set(R.M_stT,0);view0(W_OPENED);}}}
  if(st()==OPEN){setMark(LOW,R.S_pose_open);if(mem(R.M_stT)>R.S_openSeconds){set(R.M_st,STALK);set(R.M_cd,R.S_openCooldown);}}
  if(st()==PERCH&&p2()&&mem(R.M_stT)>R.S_perch_waitSeconds&&mem(R.M_cd)<=0)set(R.M_st,STALK);}

function think():void{
  const tdx=px-bx,tdz=pz-bz,d=hypot(tdx,tdz),yaw=atan2(tdx,tdz);
  set(R.M_cd,mem(R.M_cd)-dt);
  verbN(R.V_look,2,st()==LURK?R.S_lookIdle:1,1,0,0,0);
  const s=st();
  if(s==LURK)verbN(R.V_steer,4,0,0,R.S_turns_idle,1,0);
  else if(s==HOME){
    verbN(R.V_path,5,R.LAIR_X,R.LAIR_Z,2,hypot(R.LAIR_X-bx,R.LAIR_Z-bz)>R.S_homeRadius?R.S_speeds_home:0,R.S_turns_home);
    if(hypot(bx-R.LAIR_X,bz-R.LAIR_Z)<R.S_homeRadius)set(R.M_st,LURK);
  }else if(s==STALK||s==PERCH){
    setMark(LOW,s==STALK?R.S_pose_stalk:R.S_pose_perch);
    if(d<R.S_swipe_from&&mem(R.M_cd)<=0){set(R.M_st,SWIPE);set(R.M_hit,0);verbN(R.V_attack,1,R.S_swipe_seconds,0,0,0,0);verbN(R.V_steer,3,yaw,0,R.S_turns_swipeStart,0,0);return;}
    const perch=perchFor();
    if(perch>=0&&mem(R.M_cd)<=0){
      const dp=hypot(lx(perch)-bx,lz(perch)-bz);
      if(dp<R.S_perch_arrival){startTell();return;}
      verbN(R.V_steer,3,atan2(lx(perch)-bx,lz(perch)-bz),R.S_speeds_perch,R.S_turns_perch,0,0);
    }else if(d>R.S_pounce_minDistance&&d<R.S_pounce_maxDistance&&mem(R.M_cd)<=0)startTell();
    else if(d>R.S_stalk_far)verbN(R.V_path,5,px,pz,R.S_pathSeconds,R.S_speeds_stalk,R.S_turns_stalk);
    else verbN(R.V_steer,3,yaw,d<R.S_stalk_near?R.S_speeds_back:0,R.S_turns_stalk,0,0);
  }else if(s==TELL)verbN(R.V_steer,3,atan2(mem(R.M_tx)-bx,mem(R.M_tz)-bz),0,R.S_turns_tell,0,0);
  else if(s==LEAP||s==OPEN)verbN(R.V_steer,4,0,0,R.S_turns_open,1,0);}

function act():void{
  if(st()!=SWIPE)return;
  const tdx=px-bx,tdz=pz-bz,d=hypot(tdx,tdz),yaw=atan2(tdx,tdz);
  verbN(R.V_steer,3,yaw,0,R.S_turns_swipe,0,0);
  const k=fo(R.F_attackPhase);
  if(k>=R.S_swipe_first&&mem(R.M_hit)==0){set(R.M_hit,1);if(d<R.S_swipe_range)hurt(SWIPE_STRIKE,R.S_swipe_damage);}
  if(k>=R.S_swipe_second&&mem(R.M_hit)==1){set(R.M_hit,2);if(d<R.S_swipe_range)hurt(SWIPE_STRIKE,R.S_swipe_damage);}
  if(k>=1||k<0){verbN(R.V_cancel,0,0,0,0,0,0);set(R.M_st,p2()?PERCH:STALK);set(R.M_cd,R.S_swipe_cooldown);if(p2())retreat();}}

function update(stage:i32):void{
  if(stage==1){afterLeap();return;}
  const flag=i32(fo(R.F_flag)),engaged=(flag&1)!=0,leashing=(flag&2)!=0;
  if(leashing&&st()!=HOME)set(R.M_st,HOME);
  const dx=bx-px,dy=by-py,dz=bz-pz;
  if((st()==LURK||(st()==HOME&&!leashing))&&(engaged||Math.sqrt(dx*dx+dy*dy+dz*dz)<R.AWARE_R*R.AGGRO)){set(R.M_st,STALK);set(R.M_cd,R.S_awareCooldown);}
  set(R.M_stT,mem(R.M_stT)+dt);
  // it stands on the declared solid ledge, whose top need not be the terrain's height
  const floor=fo(R.F_floorBody);
  if(st()!=LEAP)verbN(R.V_offset,2,standY(bx,bz,floor)-floor,Math.min(1,dt*R.S_standRate),0,0,0);
  if(st()==TELL){
    view5(W_RING,mem(R.M_tx),mem(R.M_tz),R.S_tell_radius,R.S_tell_strength+R.S_tell_growth*Math.min(1,mem(R.M_stT)/R.S_tell_growSeconds),t);
    if(mem(R.M_stT)>R.S_tell_seconds){set(R.M_st,LEAP);set(R.M_stT,0);set(R.M_goal,0);set(R.M_fx,bx);set(R.M_fy,standY(bx,bz,floor));set(R.M_fz,bz);}
  }else if(st()!=LEAP)view0(W_HIDE);
  if(st()==LEAP){
    // a ballistic arc from its stand to the ring (or up to a retreat ledge): the place first, its height over the ground
    // there after
    const k=Math.min(1,mem(R.M_stT)/R.S_pounce_seconds);
    verbN(R.V_position,2,lerp(mem(R.M_fx),mem(R.M_tx),k),lerp(mem(R.M_fz),mem(R.M_tz),k),0,0,0);
    verbN(R.V_again,1,1,0,0,0,0);
    return;}
  afterLeap();}

export function onSignal(signal:i32,value:f64,source:i32):void{
  if(signal!=R.E_begin&&signal!=R.E_reset&&signal!=R.E_phase&&signal!=R.E_think&&signal!=R.E_act&&signal!=R.E_hit&&signal!=R.E_update)return;
  for(let s=0;s<R.MEMORY;s++){const id=load<i32>(R.MEM_F+(<usize>s<<2));set(s,Read.present(0,id)?Read.field(0,id):load<f64>(R.MEM_I+(<usize>s<<3)));}
  nv=0;
  t=fo(R.F_arg);dt=fo(R.F_dt);px=fo(R.F_playerX);py=fo(R.F_playerY);pz=fo(R.F_playerZ);bx=fo(R.F_bodyX);by=fo(R.F_bodyY);bz=fo(R.F_bodyZ);
  const stage=i32(fo(R.F_stage));
  if(signal==R.E_begin){set(R.M_st,LURK);set(R.M_cd,R.S_initialCooldown);}
  else if(signal==R.E_reset){set(R.M_st,HOME);view0(W_HIDE);if(fo(R.F_present)==1){setMark(LEAPING,0);setMark(LOW,0);}}
  else if(signal==R.E_phase)set(R.M_p2,1);
  else if(signal==R.E_hit){
    const dx=fo(R.F_headX)-fo(R.F_hitX),dy=fo(R.F_headY)-fo(R.F_hitY),dz=fo(R.F_headZ)-fo(R.F_hitZ),s=st();
    const head=Math.sqrt(dx*dx+dy*dy+dz*dz)<R.HEAD_R*fo(R.F_scale)+.12;
    verbN(R.V_multiplier,1,s==LEAP?R.S_damage_airborne:s==OPEN?(head?R.S_damage_openHead:1):p2()&&s==PERCH?R.S_damage_perched:1,0,0,0,0);
  }else if(signal==R.E_think)think();
  else if(signal==R.E_act)act();
  else update(stage);
  if(nv>R.VERBS)unreachable();
  // the memory, then the verbs in order
  for(let s=0;s<R.MEMORY;s++)Do.channel(load<i32>(R.MEM_C+(<usize>s<<2)),mem(s));
  for(let k=0;k<nv;k++){
    const p=VB+<usize>(k*7)*8,n=i32(load<f64>(p+8));
    Do.channel(load<i32>(R.VERB_C+(<usize>(k*6)<<2)),load<f64>(p));
    for(let a=0;a<n;a++)Do.channel(load<i32>(R.VERB_C+(<usize>(k*6+1+a)<<2)),load<f64>(p+16+<usize>a*8));}}
