import {Read,Do,List,Field,Signal} from './generated/kingLaw';
import * as R from './kingLawRows';
// HOST-AUDIT HA18 (lane pine-boss-2): the Antler King's ground law, an in-step encounter brain (format 0.115): the old
// `boss.ground` host (phasedBossRoaming's goals and core, the lane runner, the two seeded streams, the presence bands)
// written as the engine's reference program `groundLawReference` is, line for line. Each call reads the memory, the
// marks and the frame; it writes the memory that moved, then its verbs in order. The row's numbers and the brain's
// slots are `kingLawRows.as`, generated from the rows. A step is cut into rounds (`again`), each a fixed stretch of the
// old update, so no call writes past its verbs. Math that rounds (sin, cos, atan2, hypot) is the sim's portable math.

// ---- the sim's portable math (portableMath.ts) ----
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
/** JavaScript's Math.round: halves go up. */
function round(x:f64):f64{const c=Math.ceil(x);return c-0.5<=x?c:c-1;}
/** Math.hypot of three, V8's Kahan summation over the largest term (portableMath's hypot3). */
function hypot3(a:f64,b:f64,c:f64):f64{
  const sa=Math.abs(a),sb=Math.abs(b),sc=Math.abs(c);
  if(sa==Infinity||sb==Infinity||sc==Infinity)return Infinity;
  if(isNaN(sa)||isNaN(sb)||isNaN(sc))return NaN;
  const max=Math.max(sa,Math.max(sb,sc));if(max==0)return 0;
  let sum:f64=0,comp:f64=0;
  let n=sa/max,s=n*n-comp,p=sum+s;comp=(p-sum)-s;sum=p;
  n=sb/max;s=n*n-comp;p=sum+s;comp=(p-sum)-s;sum=p;
  n=sc/max;s=n*n-comp;p=sum+s;comp=(p-sum)-s;sum=p;
  return Math.sqrt(sum)*max;}
function clamp01(x:f64):f64{return Math.min(1,Math.max(0,x));}
function smoothstep(x:f64,lo:f64,hi:f64):f64{if(x<=lo)return 0;if(x>=hi)return 1;const u=(x-lo)/(hi-lo);return u*u*(3-2*u);}
function headingTo(ax:f64,az:f64,bx:f64,bz:f64):f64{return atan2(bx-ax,bz-az);}

// ---- tables (a v2 module allocates nothing) ----
@inline function ld(p:usize,i:i32):f64{return load<f64>(p+(<usize>i<<3));}
@inline function li(p:usize,i:i32):i32{return load<i32>(p+(<usize>i<<2));}

// the views, in the brain row's order
const W_LIGHT:f64=0,W_ROAR:f64=1,W_BURST:f64=2,W_HAZARD:f64=3,W_ADD:f64=4,W_RING:f64=5,W_TELL:f64=6,W_TELL_OFF:f64=7,W_LANE:f64=8,W_ROOM:f64=9,W_RIG:f64=10;
// a hazard's events (ROAMING_HAZARD_EVENTS)
const H_DROP:f64=0,H_FALLS:f64=1,H_LAND:f64=2,H_BURN:f64=3,H_OUT:f64=4,H_PLACED:f64=5;
// a lane runner's states; a lane's slots (lane.<j>.phase .. tell); a ring's; a hazard's; an add's
const IDLE:f64=0,WINDUP:f64=1,ACTIVE:f64=2,RECOVER:f64=3,COOLDOWN:f64=4;
const LP:i32=0,LE:i32=1,LH:i32=2,LX0:i32=3,LZ0:i32=4,LX1:i32=5,LZ1:i32=6,LYAW:i32=7,LLEN:i32=8,LTELL:i32=9;
const RR:i32=0,RON:i32=1,RHIT:i32=2,RDELAY:i32=3,RRINGING:i32=4;
const HX:i32=0,HZ:i32=1,HY:i32=2,HFALL:i32=3,HACC:i32=4,HIN:i32=5;
const AH:i32=0,AL:i32=1,AM:i32=2;

// ---- one call's state ----
const MEM:usize=memory.data(256*8,8),WAS:usize=memory.data(256*8,8),VB:usize=memory.data(64*6*8,8),VN:usize=memory.data(64*4,4),NUM:usize=memory.data(16*8,8);
const KEPT:usize=memory.data(8*3*8,8);
let nv:i32=0,body=false,alive1=false,px:f64=0,py:f64=0,pz:f64=0,dt:f64=0,t:f64=0,stage:i32=0,fighting=false,born:i32=0;
@inline function mem(i:i32):f64{return load<f64>(MEM+(<usize>i<<3));}
/** a memory write, as the reference's (`!==`: an equal value, -0 for 0 among them, leaves the slot) */
@inline function set(i:i32,v:f64):void{if(mem(i)!=v)store<f64>(MEM+(<usize>i<<3),v);}
/** an optional frame field (absent reads 0); `fld` traps on an absent one, as the reference throws */
function fo(id:i32):f64{return Read.present(0,id)?Read.field(0,id):0;}
@inline function fld(id:i32):f64{return Read.field(0,id);}
function verb(id:i32,n:i32,a:f64=0,b:f64=0,c:f64=0,d:f64=0,e:f64=0):void{
  if(nv>=R.VERBS)unreachable();
  const p=VB+<usize>(nv*6)*8;store<f64>(p,f64(id));store<f64>(p+8,a);store<f64>(p+16,b);store<f64>(p+24,c);store<f64>(p+32,d);store<f64>(p+40,e);
  store<i32>(VN+(<usize>nv<<2),n);nv++;}
@inline function num(i:i32,v:f64):void{store<f64>(NUM+(<usize>i<<3),v);}
/** a view of n numbers (NUM): three in the view verb, five in each `more` after it */
function view(index:f64,n:i32):void{
  verb(R.V_view,5,index,f64(n),n>0?ld(NUM,0):0,n>1?ld(NUM,1):0,n>2?ld(NUM,2):0);
  for(let at=3;at<n;at+=5)verb(R.V_more,5,ld(NUM,at),at+1<n?ld(NUM,at+1):0,at+2<n?ld(NUM,at+2):0,at+3<n?ld(NUM,at+3):0,at+4<n?ld(NUM,at+4):0);}
function view3(index:f64,a:f64,b:f64,c:f64):void{num(0,a);num(1,b);num(2,c);view(index,3);}
@inline function mark(k:i32):f64{return fo(li(R.MARK_F,k));}
function setMark(k:i32,v:f64):void{verb(R.V_mark,2,f64(k),v);}
function action(v:f64):void{setMark(R.K_ACTION,v);}
@inline function mode():f64{return mem(R.M_mode);}
function setMode(m:f64):void{set(R.M_mode,m);set(R.M_modeT,0);}
function draw(slot:i32):f64{
  let s=<u32>mem(slot);s=s+0x6d2b79f5;let x:u32=s;
  x=(x^(x>>>15))*(x|1);x^=x+(x^(x>>>7))*(x|61);
  set(slot,f64(s));return f64(x^(x>>>14))/4294967296.0;}
/** the ground under a point: the host's groundHeight query (a missed round is answered and run again) */
function ground(x:f64,z:f64):f64{Read.groundHeight(x,z);return List.at(0);}
@inline function ringAt(i:i32,k:i32):i32{return R.RING_M+i*R.RING_S+k;}
@inline function hazAt(i:i32,k:i32):i32{return R.HAZ_M+i*R.HAZ_S+k;}
@inline function laneAt(j:i32,k:i32):i32{return R.LANE_M+j*R.LANE_S+k;}
@inline function addAt(k:i32,f:i32):i32{return R.ADD_M+k*R.ADD_S+f;}

// ---- views ----
function tellHide():void{if(mem(R.M_telling)==1)verb(R.V_view,2,W_TELL_OFF,0);set(R.M_telling,0);}
function ringView(i:i32,at:bool,ax:f64,az:f64):void{
  const ringing=ringAt(i,RRINGING);
  if(!at&&mem(ringing)!=1)return;
  set(ringing,at?1:0);
  num(0,f64(i));num(1,t);num(2,at?1:0);num(3,at?ax:0);num(4,at?az:0);num(5,mem(ringAt(i,RR)));view(W_RING,6);}
function ringViewT(i:i32,tt:f64,at:bool,ax:f64,az:f64):void{const was=t;t=tt;ringView(i,at,ax,az);t=was;}
function hazardView(i:i32,tt:f64,event:f64):void{
  const x=mem(hazAt(i,HX)),y=mem(hazAt(i,HY)),z=mem(hazAt(i,HZ));
  num(0,f64(i));num(1,event);num(2,tt);num(3,x);num(4,y);num(5,z);num(6,mem(hazAt(i,HFALL)));
  num(7,body?fld(Field.bodyX):x);num(8,body?fld(Field.bodyY):y);num(9,body?fld(Field.bodyZ):z);view(W_HAZARD,10);}
function lightOn():void{set(R.M_light,1);}
function lightOff():void{if(mem(R.M_light)==1){num(0,0);view(W_LIGHT,1);}set(R.M_light,0);}
function hideTells():void{tellHide();for(let i=0;i<R.RINGS;i++){set(ringAt(i,RON),0);ringViewT(i,0,false,0,0);}laneCancel(0);}

// ---- the lane runners (StrikeRunner's lane law) ----
@inline function spec(j:i32):i32{return j==0?0:1;}
function laneBusy(j:i32):bool{return mem(laneAt(j,LP))!=IDLE;}
function laneState(j:i32):f64{const p=mem(laneAt(j,LP));return p==WINDUP?1:p==ACTIVE?2:p==RECOVER?3:0;}
function laneCancel(j:i32):void{set(laneAt(j,LP),IDLE);set(laneAt(j,LE),0);}
function lanePhase(j:i32,p:f64):void{set(laneAt(j,LP),p);set(laneAt(j,LE),0);}
/** who: 0 the body, h + 1 the add with handle h */
function laneStart(j:i32,who:f64,ax:f64,az:f64,tx:f64,tz:f64,tell:f64):void{
  const s=spec(j);
  set(laneAt(j,LTELL),tell);set(laneAt(j,LE),0);set(laneAt(j,LH),0);
  set(laneAt(j,LX0),ax);set(laneAt(j,LZ0),az);
  const dx=tx-ax,dz=tz-az;let d=hypot(dx,dz);if(d==0||isNaN(d))d=1;
  const length=(ld(R.L_LEAD,s)!=0?d:ld(R.L_LENGTH,s))+ld(R.L_OVER,s);
  set(laneAt(j,LLEN),length);set(laneAt(j,LX1),ax+dx/d*length);set(laneAt(j,LZ1),az+dz/d*length);
  set(laneAt(j,LYAW),atan2(dx,dz));set(laneAt(j,LP),WINDUP);
  verb(R.V_who,1,who);verb(R.V_attack,1,tell);verb(R.V_who,1,0);}
function laneRecoverNow(j:i32):void{if(mem(laneAt(j,LP))==ACTIVE)lanePhase(j,RECOVER);}
/** one body-clock step of lane j on the body `who` (alive, at x, z) */
function laneUpdate(j:i32,who:f64,alive:bool,ax:f64,az:f64,step:f64):void{
  if(mem(laneAt(j,LP))==IDLE)return;
  const s=spec(j),elapsed=mem(laneAt(j,LE))+step;set(laneAt(j,LE),elapsed);
  verb(R.V_who,1,who);
  const phase=mem(laneAt(j,LP)),yaw=mem(laneAt(j,LYAW)),length=mem(laneAt(j,LLEN));
  if(!alive){laneCancel(j);verb(R.V_cancel,0);verb(R.V_who,1,0);return;}
  if(phase==WINDUP){
    verb(R.V_steer,3,yaw,0,6);
    if(elapsed>=mem(laneAt(j,LTELL))){lanePhase(j,ACTIVE);verb(R.V_cancel,0);}
  }else if(phase==ACTIVE){
    const speed=ld(R.L_SPEED,s);
    verb(R.V_steer,3,yaw,speed,0.35);
    if(mem(laneAt(j,LH))!=1&&elapsed>=ld(R.L_DELAY,s)){
      verb(R.V_touch,5,j==0?R.S_LANE_BOSS:R.S_LANE_ADD,who,f64(laneAt(j,LH)+1),-1,0);
      verb(R.V_more,4,mem(laneAt(j,LX0)),mem(laneAt(j,LZ0)),mem(laneAt(j,LX1)),mem(laneAt(j,LZ1)));}
    if(speed>0){
      const x0=mem(laneAt(j,LX0)),z0=mem(laneAt(j,LZ0)),along=((ax-x0)*(mem(laneAt(j,LX1))-x0)+(az-z0)*(mem(laneAt(j,LZ1))-z0))/(length*length);
      if(along>=1||elapsed>length/Math.max(1,speed)+1.2)lanePhase(j,RECOVER);
    }else if(elapsed>=ld(R.L_ACTIVE,s))lanePhase(j,RECOVER);
  }else if(phase==RECOVER){
    verb(R.V_steer,4,0,0,1.5,1);
    if(elapsed>=ld(R.L_SKID,s)){if(ld(R.L_COOLS,s)!=0)lanePhase(j,COOLDOWN);else laneCancel(j);}
  }else if(elapsed>=ld(R.L_COOL,s))laneCancel(j);
  verb(R.V_who,1,0);}

// ---- the adds (by list order; each holds its handle, its lane 1..n and its mode) ----
@inline function addsN():i32{return i32(mem(R.M_adds_n));}
@inline function addHandle(k:i32):i32{return i32(mem(addAt(k,AH)));}
@inline function addLane(k:i32):i32{return i32(mem(addAt(k,AL)));}
function addAlive(h:i32):bool{return h>=0&&h<R.ADDS&&fo(li(R.ADD_ALIVE,h))==1;}
@inline function addX(h:i32):f64{return h>=0&&h<R.ADDS?fo(li(R.ADD_X,h)):0;}
@inline function addY(h:i32):f64{return h>=0&&h<R.ADDS?fo(li(R.ADD_Y,h)):0;}
@inline function addZ(h:i32):f64{return h>=0&&h<R.ADDS?fo(li(R.ADD_Z,h)):0;}
function aliveAdds():i32{let n=0;for(let k=0;k<addsN();k++)if(addAlive(addHandle(k)))n++;return n;}
/** the list from KEPT (n rows of handle, lane, mode) */
function setAdds(n:i32):void{
  for(let k=0;k<R.ADDS;k++){const p=KEPT+<usize>(k*3)*8;set(addAt(k,AH),k<n?load<f64>(p):0);set(addAt(k,AL),k<n?load<f64>(p+8):0);set(addAt(k,AM),k<n?load<f64>(p+16):0);}
  set(R.M_adds_n,f64(n));}
function clearAdds():void{for(let k=0;k<addsN();k++){laneCancel(addLane(k));verb(R.V_retire,1,f64(addHandle(k)));}setAdds(0);}

// ---- the hazards ----
function placeHazards(on:bool,fall:bool,yaw:f64):void{
  for(let i=0;i<R.HAZARDS;i++){
    if(on){
      const ang=(fall?yaw:0)+(f64(i)-R.H_START)*R.H_STEP+R.H_OFFSET,r=R.H_RADIUS+f64(i)*R.H_RSTEP;
      const x=R.OX+sin(ang)*r,z=R.OZ+cos(ang)*r;
      set(hazAt(i,HX),x);set(hazAt(i,HZ),z);set(hazAt(i,HY),ground(x,z));
      if(fall){set(hazAt(i,HFALL),0);set(hazAt(i,HACC),0);hazardView(i,0,H_DROP);}
      else{set(hazAt(i,HFALL),1);hazardView(i,0,H_PLACED);}
    }else{set(hazAt(i,HFALL),-1);hazardView(i,0,H_OUT);}}}
function writeDecision():void{
  if(!body)return;
  setMark(R.K_MODE,mem(R.M_mode));setMark(R.K_MODE_T,mem(R.M_modeT));setMark(R.K_STRIKE_CD,mem(R.M_strikeCd));setMark(R.K_BURST_CD,mem(R.M_burstCd));
  setMark(R.K_SUMMON_CD,mem(R.M_summonCd));setMark(R.K_CHAIN,mem(R.M_chain));setMark(R.K_PHASE,mem(R.M_phase));}
/** setPresent(true): stand a missing or fallen body, or show the parked one */
function presentOn():void{set(R.M_here,1);if(!body||!alive1)verb(R.V_body,2,R.OX,R.OZ);else verb(R.V_hidden,1,0);}
function presentOff():void{
  set(R.M_here,0);
  if(body){if(alive1)verb(R.V_hidden,1,1);else{verb(R.V_retire,1,-1);body=false;}}
  clearAdds();hideTells();placeHazards(false,false,0);
  set(R.M_sealed,0);set(R.M_mode,R.MODE_IDLE);
  lightOff();}
@inline function again(next:f64):void{verb(R.V_again,1,next);}

// ---- the entries ----
function presence():void{
  const d=hypot(px-R.OX,pz-R.OZ),state=fo(Field.boss),available=fo(Field.night)>0.5;
  if(state==0){if(available&&d<R.ENTER_D){if(mem(R.M_here)!=1)presentOn();verb(R.V_arm,2,1,0);}}
  else if((state==1||state==5)&&(d>R.LEAVE_D||!available)){verb(R.V_arm,2,0,0);if(mem(R.M_here)==1)presentOff();}}
function hit():void{
  let mul:f64;
  const m=mode();
  if(mem(R.M_invuln)==1||m==R.MODE_IDLE)mul=R.D_INVULN;
  else{
    set(R.M_rib_x,fld(Field.headX));set(R.M_rib_y,fld(Field.headY));set(R.M_rib_z,fld(Field.headZ));
    const near=hypot3(fld(Field.hitX)-fld(Field.headX),fld(Field.hitY)-fld(Field.headY),fld(Field.hitZ)-fld(Field.headZ))<R.WEAK*fld(Field.scale);
    const i=i32(m);
    mul=near?(mem(R.M_open)>R.D_OPENING?R.D_WEAK_OPEN:R.D_WEAK_CLOSED):(i>=0&&i<R.MODES&&f64(i)==m?ld(R.MODE_DAMAGE,i):1);}
  verb(R.V_multiplier,1,mul);}
function reset():void{
  const phase=t,p=i32(phase);
  if(stage==0){
    set(R.M_phase,phase);set(R.M_won,0);
    if(mem(R.M_here)!=1)presentOn();
    else if(!body||!alive1)verb(R.V_body,2,R.OX,R.OZ);
    again(1);
  }else if(stage==1){
    verb(R.V_decide,2,1,0);verb(R.V_decide,2,0,0);verb(R.V_decide,2,2,phase);
    verb(R.V_hp,1,Math.max(1,round(fld(Field.maxHp)*(p>=0&&p<R.PHASES?ld(R.PHASE_AT,p):1))));
    verb(R.V_steer,3,0,0,1);verb(R.V_look,2,0,0);verb(R.V_cancel,0);
    clearAdds();hideTells();
    again(2);
  }else{
    placeHazards(phase>=R.H_FROM,false,0);
    set(R.M_glow,R.R_GLOW);set(R.M_open,0);set(R.M_darkK,0);set(R.M_mode,R.MODE_IDLE);
    set(R.M_strikeCd,R.R_STRIKE);set(R.M_burstCd,R.R_BURST);set(R.M_summonCd,R.R_SUMMON);
    writeDecision();}}
function intro():void{
  const short=fo(Field.flag)==1;
  if(!body){verb(R.V_focus,3,R.OX,ground(R.OX,R.OZ)+R.I_ABSENT,R.OZ);return;}
  const len=short?R.I_SHORT:R.I_LONG;
  if(mode()!=R.MODE_INTRO){set(R.M_mode,R.MODE_INTRO);set(R.M_modeT,0);}
  set(R.M_modeT,t);
  set(R.M_glow,Math.max(R.R_GLOW,smoothstep(t,R.I_GLOW0,len*R.I_GLOW1)));
  verb(R.V_look,2,Math.min(1,t/(len*R.I_LOOK)),1);
  if(t>len*R.I_ROAR&&t-R.I_CROSS<=len*R.I_ROAR)view3(W_ROAR,fld(Field.bodyX),fld(Field.bodyY),fld(Field.bodyZ));
  lightOn();}
function begin():void{
  const phase=t;
  set(R.M_phase,phase);set(R.M_glow,R.B_GLOW);
  writeDecision();if(body){verb(R.V_decide,2,2,phase);verb(R.V_decide,2,1,1);}
  lightOn();
  if(phase>=R.H_FROM&&addsN()==0)set(R.M_summonCd,R.B_SUMMON);}
function enterPhase():void{
  const phase=t,p=i32(phase);
  set(R.M_phase,phase);if(body)verb(R.V_decide,2,2,phase);
  hideTells();laneCancel(0);
  if(p>=0&&p<R.PHASES&&li(R.ENTER,p)!=0){
    if(li(R.ENTER_DROP,p)!=0&&body)placeHazards(true,true,fld(Field.bodyYaw));
    if(li(R.ENTER_SUMMON,p)!=0)set(R.M_summonCd,ld(R.ENTER_SUMMON_T,p));
    setMode(ld(R.ENTER_MODE,p));
    if(li(R.ENTER_RESET,p)!=0)set(R.M_chain,0);}}
function victory():void{
  if(stage==0){
    set(R.M_won,1);set(R.M_mode,R.MODE_DEAD);
    hideTells();laneCancel(0);
    for(let k=0;k<addsN();k++){
      const h=addHandle(k);
      if(addAlive(h)){num(0,0);num(1,addX(h));num(2,addY(h));num(3,addZ(h));view(W_ADD,4);verb(R.V_retire,1,f64(h));}
      else verb(R.V_retire,2,f64(h),1);
      laneCancel(addLane(k));}
    setAdds(0);
    again(1);
  }else{placeHazards(false,false,0);set(R.M_glow,R.V_GLOW);lightOff();}}

// ---- the step (RoamingCore.update and RoamingGoals.fight), in rounds ----
function update():void{
  const phase=mem(R.M_phase),p=i32(phase);
  if(stage==0){
    if(body){verb(R.V_decide,2,1,fighting?1:0);verb(R.V_decide,2,2,phase);}
    set(R.M_sealK,clamp01(mem(R.M_sealK)+(mem(R.M_sealed)==1?dt/R.SEAL_IN:-dt/R.SEAL_OUT)));
    const dark=p>=0&&p<R.PHASES&&f64(p)==phase&&li(R.PHASE_DARK,p)!=0;
    set(R.M_darkK,clamp01(mem(R.M_darkK)+((dark&&mem(R.M_won)!=1&&mem(R.M_sealed)==1)?dt/R.DARK_IN:-dt/R.DARK_OUT)));
    // the room's views (native.ts views.room)
    if(mem(R.M_light)==1&&body){
      if(mem(R.M_darkK)<=0.5){set(R.M_rib_x,fld(Field.headX));set(R.M_rib_y,fld(Field.headY));set(R.M_rib_z,fld(Field.headZ));}
      num(0,1);num(1,mem(R.M_rib_x));num(2,mem(R.M_rib_y));num(3,mem(R.M_rib_z));num(4,mem(R.M_glow));num(5,mem(R.M_open));view(W_LIGHT,6);}
    if(mem(R.M_sealK)!=mem(R.M_sealWas)||mem(R.M_darkK)!=mem(R.M_darkWas)){
      set(R.M_sealWas,mem(R.M_sealK));set(R.M_darkWas,mem(R.M_darkK));num(0,mem(R.M_sealK));num(1,mem(R.M_darkK));view(W_ROOM,2);}
    for(let j=0;j<=R.ADDS;j++){
      const state=laneState(j);if(state==0)continue;
      num(0,f64(j));num(1,state);num(2,mem(laneAt(j,LE)));num(3,mem(laneAt(j,LTELL)));num(4,mem(laneAt(j,LX0)));num(5,mem(laneAt(j,LZ0)));
      num(6,mem(laneAt(j,LX1)));num(7,mem(laneAt(j,LZ1)));num(8,ld(R.L_WIDTH,spec(j)));num(9,t);view(W_LANE,10);}
    if(mem(R.M_here)==1&&body){num(0,mem(R.M_glow));num(1,mem(R.M_open));num(2,phase<R.H_FROM?1:0);view(W_RIG,3);}
    again(1);
    return;}
  if(stage==1){
    // the hazards' fall and burn: each burning one asks its contact (an answer the next round reads)
    let asked=false;
    for(let i=0;i<R.HAZARDS;i++){
      const fallT=mem(hazAt(i,HFALL));
      if(fallT<0)continue;
      if(fallT<1){const next=Math.min(1,fallT+dt/R.H_FALL);set(hazAt(i,HFALL),next);hazardView(i,t,next>=1?H_LAND:H_FALLS);continue;}
      hazardView(i,t,H_BURN);
      set(hazAt(i,HIN),-1);
      if(fighting&&mem(R.M_won)!=1&&body){
        verb(R.V_touch,5,R.S_LANTERN,0,f64(hazAt(i,HIN)+1),-1,12);verb(R.V_more,3,mem(hazAt(i,HX)),mem(hazAt(i,HY)),mem(hazAt(i,HZ)));asked=true;}}
    if(asked||body)again(2);
    return;}
  if(stage==2){
    for(let i=0;i<R.HAZARDS;i++){
      const inside=mem(hazAt(i,HIN));
      if(inside==-1||mem(hazAt(i,HFALL))<1)continue;
      set(hazAt(i,HIN),0);
      if(inside!=1){set(hazAt(i,HACC),0);continue;}
      let acc=mem(hazAt(i,HACC))+dt,bites=0;while(acc>=R.H_EVERY){acc-=R.H_EVERY;bites++;}
      set(hazAt(i,HACC),acc);
      if(bites>0)verb(R.V_touch,5,-1,0,0,R.H_DAMAGE*f64(bites),1);}
    if(!body)return;
    if(mem(R.M_invuln)==1&&fld(Field.hp)<mem(R.M_lockHp))verb(R.V_hp,1,mem(R.M_lockHp));
    if(mem(R.M_sealed)==1)softWall();
    if(!fighting||!alive1){set(R.M_open,Math.max(0,mem(R.M_open)-dt*R.O_INACTIVE));return;}
    fightA();
    again(3);
    return;}
  if(stage==3){fightB();again(4);return;}
  if(stage==4){tickAdds(0,2);again(5);return;}
  tickAdds(2,R.ADDS);
  const kx=fld(Field.bodyX),kz=fld(Field.bodyZ),kd=hypot(kx-R.OX,kz-R.OZ);
  if(kd>R.LEASH){verb(R.V_position,2,R.OX+(kx-R.OX)/kd*R.LEASH,R.OZ+(kz-R.OZ)/kd*R.LEASH);laneRecoverNow(0);}}
function softWall():void{
  const dx=px-R.OX,dz=pz-R.OZ,d=hypot(dx,dz);
  const push=d<=R.WALL?0:R.SHOVE_BASE+R.SHOVE_GAIN*Math.min(1,(d-R.WALL)/R.SHOVE_SPAN);
  if(push>0&&d>R.EPS)verb(R.V_player,4,1,R.OX+dx/d*(d+R.SHOVE_D),R.OZ+dz/d*(d+R.SHOVE_D),push);
  // the clamp moves the target now: the rest of this call reads it where it was put
  if(d>R.FOG-R.WALL_PAD){px=R.OX+dx/d*(R.FOG-R.CLAMP_PAD);pz=R.OZ+dz/d*(R.FOG-R.CLAMP_PAD);verb(R.V_player,3,2,px,pz);}}
/** fight(), up to the waves: the guest's mode and request, the look, the opening */
function fightA():void{
  const next=mark(R.K_MODE);
  if(!(next>=0&&next<f64(R.MODES)&&Math.floor(next)==next))unreachable();
  if(next!=mode()){
    setMode(next);
    if(next==R.MODE_STRIKE){action(R.ACT_STRIKE);verb(R.V_attack,1,R.ST_CLIP);}
    if(next==R.MODE_BURST){action(R.ACT_BURST);verb(R.V_attack,1,R.BU_CLIP);}
    if(next==R.MODE_SUMMON){action(R.ACT_SUMMON);verb(R.V_attack,1,R.SU_CLIP);}}
  set(R.M_modeT,mark(R.K_MODE_T));set(R.M_strikeCd,mark(R.K_STRIKE_CD));set(R.M_burstCd,mark(R.K_BURST_CD));set(R.M_summonCd,mark(R.K_SUMMON_CD));set(R.M_chain,mark(R.K_CHAIN));
  const request=mark(R.K_REQUEST);
  if(!(Math.floor(request)==request&&request>=0&&request<=4))unreachable();
  setMark(R.K_REQUEST,0);
  if(request==1){tellHide();verb(R.V_touch,5,R.S_SWEEP,0,0,-1,0);}
  if(request==2){
    tellHide();
    view3(W_BURST,fld(Field.bodyX),fld(Field.bodyY),fld(Field.bodyZ));
    const p=i32(mem(R.M_phase)),n=p>=0&&p<R.PHASES?ld(R.PHASE_RINGS,p):1;
    for(let i=0;i<R.RINGS;i++){set(ringAt(i,RON),f64(i)<n?1:0);set(ringAt(i,RR),R.BU_RADIUS);set(ringAt(i,RHIT),0);set(ringAt(i,RDELAY),f64(i)*R.RG_GAP);}}
  if(request==3)callAdds(i32(R.SU_COUNT));
  if(request==4&&!laneBusy(0)){
    action(R.ACT_LANES);laneStart(0,0,fld(Field.bodyX),fld(Field.bodyZ),px,pz,R.LN_TELL);
    view3(W_ROAR,fld(Field.bodyX),fld(Field.bodyY),fld(Field.bodyZ));}
  set(R.M_tellTime,t);verb(R.V_look,2,1,1);
  const m=mode(),wantOpen:f64=m==R.MODE_OPEN||(m==R.MODE_LANES_OPEN&&laneState(0)==3)?1:0;
  set(R.M_open,clamp01(mem(R.M_open)+(wantOpen>mem(R.M_open)?dt*R.O_IN:-dt*R.O_OUT)));}
/** fight(), the waves on: the rings, the boss's lane, the tell, the guest's fields written back */
function fightB():void{
  const kx=fld(Field.bodyX),kz=fld(Field.bodyZ);
  const pd=hypot(px-R.OX,pz-R.OZ)<R.FOG?hypot(px-kx,pz-kz):Infinity;
  for(let i=0;i<R.RINGS;i++){
    if(mem(ringAt(i,RON))!=1){ringView(i,false,0,0);continue;}
    const delay=mem(ringAt(i,RDELAY));
    if(delay>0){set(ringAt(i,RDELAY),delay-dt);continue;}
    const r=mem(ringAt(i,RR))+dt*R.RG_SPEED;set(ringAt(i,RR),r);
    ringView(i,true,kx,kz);
    if(mem(ringAt(i,RHIT))!=1&&pd!=Infinity){verb(R.V_touch,5,R.S_ROOTS,0,f64(ringAt(i,RHIT)+1),-1,3);verb(R.V_more,1,r);}
    if(r>R.FOG){set(ringAt(i,RON),0);ringView(i,false,0,0);}}
  if(laneBusy(0))laneUpdate(0,0,alive1,kx,kz,dt);
  const m=mode();
  if(m==R.MODE_STRIKE||m==R.MODE_BURST){
    const strike=m==R.MODE_STRIKE,clip=strike?R.ST_CLIP:R.BU_CLIP,tell=strike?R.ST_TELL:R.BU_TELL;
    const u=Math.min(1,mem(R.M_modeT)/clip);
    set(R.M_telling,1);
    num(0,kx);num(1,kz);num(2,strike?R.ST_RADIUS:R.BU_RADIUS);num(3,ld(tell,0)+ld(tell,1)*u*(ld(tell,2)+ld(tell,3)*sin(t*ld(tell,4))));num(4,mem(R.M_tellTime));view(W_TELL,5);}
  let ringsOn:f64=0;for(let i=0;i<R.RINGS;i++)if(mem(ringAt(i,RON))==1)ringsOn=1;
  setMark(R.K_RINGS,ringsOn);setMark(R.K_ADDS,f64(aliveAdds()));setMark(R.K_LANE,laneBusy(0)?1:0);}
function callAdds(n:i32):void{
  // an add stood this call is alive, though the frame (read before the call) does not know it yet
  born=0;
  for(let i=0;i<n;i++){
    const len=addsN();
    let free=-1;
    for(let j=1;j<=R.ADDS;j++){let taken=false;for(let k=0;k<len;k++){const h=addHandle(k);if(addLane(k)==j&&(((born>>h)&1)!=0||addAlive(h))){taken=true;break;}}if(!taken){free=j;break;}}
    if(free<0)break;
    const ang=draw(R.M_rng_call)*Math.PI*2,x=R.OX+sin(ang)*R.A_RADIUS,z=R.OZ+cos(ang)*R.A_RADIUS;
    // the lane's fallen add is forgotten first, so the new one takes the lowest handle
    let kept=0;
    for(let k=0;k<len;k++){
      if(addLane(k)==free){verb(R.V_retire,2,f64(addHandle(k)),1);continue;}
      const p=KEPT+<usize>(kept*3)*8;store<f64>(p,mem(addAt(k,AH)));store<f64>(p+8,mem(addAt(k,AL)));store<f64>(p+16,mem(addAt(k,AM)));kept++;}
    let handle=0;
    for(;;){let used=false;for(let k=0;k<kept;k++)if(load<f64>(KEPT+<usize>(k*3)*8)==f64(handle))used=true;if(!used)break;handle++;}
    verb(R.V_add,4,f64(i),x,z,headingTo(x,z,px,pz));
    const p=KEPT+<usize>(kept*3)*8;store<f64>(p,f64(handle));store<f64>(p+8,f64(free));store<f64>(p+16,0);
    setAdds(kept+1);born|=1<<handle;
    num(0,1);num(1,x);num(2,ground(x,z));num(3,z);view(W_ADD,4);}}
/** tickAdds over the list's adds [from, to) */
function tickAdds(from:i32,to:i32):void{
  const len=addsN();
  for(let k=from;k<min(to,len);k++){
    const h=addHandle(k),ln=addLane(k),who=f64(h+1),am=mem(addAt(k,AM));
    if(!addAlive(h)){laneCancel(ln);continue;}
    const ax=addX(h),az=addZ(h);
    verb(R.V_who,1,who);verb(R.V_look,2,1,1);verb(R.V_who,1,0);
    if(am==1){laneUpdate(ln,who,true,ax,az,dt);if(!laneBusy(ln))set(addAt(k,AM),0);}
    else{
      const d=hypot(px-ax,pz-az);
      verb(R.V_who,1,who);verb(R.V_steer,3,headingTo(ax,az,px,pz),d>R.A_FAR?R.A_FAST:d>R.A_NEAR?R.A_SLOW:0,R.A_TURN);verb(R.V_who,1,0);
      if(d<R.A_RANGE&&draw(R.M_rng_charge)<dt*R.A_RATE){laneStart(ln,who,ax,az,px,pz,R.A_TELL);set(addAt(k,AM),1);}}
    const ad=hypot(ax-R.OX,az-R.OZ),leash=R.WALL+R.A_LEASH;
    if(ad>leash){verb(R.V_who,1,who);verb(R.V_position,2,R.OX+(ax-R.OX)/ad*leash,R.OZ+(az-R.OZ)/ad*leash);verb(R.V_who,1,0);}}}

export function onSignal(signal:i32,value:f64,source:i32):void{
  for(let s=0;s<R.MEMORY;s++){const x=fo(li(R.MEM_F,s));store<f64>(MEM+(<usize>s<<3),x);store<f64>(WAS+(<usize>s<<3),x);}
  nv=0;body=fo(Field.present)==1;alive1=fo(Field.alive)==1;
  px=fo(Field.playerX);py=fo(Field.playerY);pz=fo(Field.playerZ);
  dt=fo(Field.dt);t=fo(Field.arg);stage=i32(fo(Field.stage));fighting=fo(Field.flag)==1;
  if(signal==Signal.presence)presence();
  else if(signal==Signal.seal)set(R.M_sealed,t==1?1:0);
  else if(signal==Signal.guard){const on=t==1;set(R.M_invuln,on?1:0);verb(R.V_shield,1,on?1:0);if(on&&body)set(R.M_lockHp,fld(Field.hp));}
  else if(signal==Signal.clamp){if(body){const hp=Math.max(1,round(fld(Field.maxHp)*t));verb(R.V_hp,1,hp);set(R.M_lockHp,hp);}}
  else if(signal==Signal.hit)hit();
  else if(signal==Signal.reset)reset();
  else if(signal==Signal.intro)intro();
  else if(signal==Signal.begin)begin();
  else if(signal==Signal.phase)enterPhase();
  else if(signal==Signal.victory)victory();
  else if(signal==Signal.update)update();
  // the call's memory that moved, then its verbs (an argument of 0 is not written)
  for(let s=0;s<R.MEMORY;s++){const x=mem(s);if(reinterpret<u64>(x)!=reinterpret<u64>(load<f64>(WAS+(<usize>s<<3))))Do.channel(li(R.MEM_C,s),x);}
  for(let k=0;k<nv;k++){
    const p=VB+<usize>(k*6)*8,n=load<i32>(VN+(<usize>k<<2));
    Do.channel(li(R.VERB_C,k*6),load<f64>(p));
    for(let a=0;a<n;a++){const x=load<f64>(p+8+<usize>a*8);if(x!=0)Do.channel(li(R.VERB_C,k*6+1+a),x);}}}
