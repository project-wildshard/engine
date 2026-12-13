import {Read,Do,Field,Channel,Signal,Params} from './generated/goldenKing';
// HOST-AUDIT HA18: the Golden King's law, an in-step encounter brain (format 0.113). Each call reads the memory, the
// body's marks and the frame; it writes the memory that changed and its verbs, in the law's order, and draws the host's
// shared stream through Read.random. The fight's numbers are the King's own; the arena's origin is the row's Params.
// Math that rounds (sin, cos, atan2, hypot) is the sim's portable math, line for line, never AssemblyScript's own.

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
function clamp(x:f64,lo:f64,hi:f64):f64{return Math.max(lo,Math.min(hi,x));}
function smoothstep(x:f64,lo:f64,hi:f64):f64{if(x<=lo)return 0;if(x>=hi)return 1;const k=(x-lo)/(hi-lo);return k*k*(3-2*k);}

// ---- static tables and buffers (a v2 module allocates nothing: no heap, no bulk memory) ----
@unmanaged class F64s{
  @inline @operator('[]') get(i:i32):f64{return load<f64>(changetype<usize>(this)+(<usize>i<<3));}
  @inline @operator('[]=') set(i:i32,value:f64):void{store<f64>(changetype<usize>(this)+(<usize>i<<3),value);}}
@unmanaged class I32s{
  @inline @operator('[]') get(i:i32):i32{return load<i32>(changetype<usize>(this)+(<usize>i<<2));}
  @inline @operator('[]=') set(i:i32,value:i32):void{store<i32>(changetype<usize>(this)+(<usize>i<<2),value);}}

// ---- the brain row: verbs (format BRAIN_VERBS), marks, views and lines by index ----
const V_STEER:i32=1,V_ATTACK:i32=2,V_CANCEL:i32=3,V_MARK:i32=4,V_YAW:i32=5,V_PLACE:i32=6,V_HP:i32=7,V_LOOK:i32=8,V_VIEW:i32=9,V_LINE:i32=10,
  V_ADD:i32=11,V_RETIRE:i32=12,V_CONTACT:i32=13,V_HAZARD:i32=14,V_HAZARD_OFF:i32=15,V_PILE:i32=17,V_CLEAR:i32=18,V_DRAIN:i32=19,
  V_WOUND:i32=21,V_MULTIPLIER:i32=22,V_AGAIN:i32=24,V_FOCUS:i32=25,V_SHIELD:i32=26,V_READY:i32=27,V_BODY:i32=28,V_POSITION:i32=29,V_MORE:i32=30;
const VERBS:i32=24;
// marks, sorted by name
const K_ACT:i32=0,K_CAPE:i32=1,K_CROWN:i32=2,K_DEAD_T:i32=3,K_FLOOR_S:i32=4,K_FLOOR_Y:i32=5,K_HIT_DONE:i32=6,K_INIT:i32=7,K_KNEEL:i32=8,
  K_LIFT:i32=9,K_NO_HEAD_BAR:i32=10,K_POSE:i32=11,K_RAISE:i32=12,K_RISE:i32=13,K_STRIKE:i32=14,MARKS:i32=15;
const W_LID:i32=0,W_SHAFT:i32=1,W_FX_HIDE:i32=2,W_SHIELD:i32=3,W_SHIELD_AT:i32=4,W_ADDS_SPOT:i32=5,W_GLOW:i32=6,W_ARC:i32=7,W_ARC_OFF:i32=8,
  W_RING:i32=9,W_RING_OFF:i32=10,W_RING_TELL:i32=11,W_POUR_OFF:i32=12,W_POUR_TELL:i32=13,W_POUR_FALL:i32=14,W_SWEEP:i32=15,W_SWEEP_OFF:i32=16,W_HEAP:i32=17;
const L_SUNBURST:i32=0,L_SUNBURST_DOUBLE:i32=1,L_PLAQUES:i32=2,L_BEAM_SEARS:i32=3,L_HEADDRESS:i32=4,L_DOME_BREAKS:i32=5,L_WAKES:i32=6,L_CLOAK:i32=7;
// the memory, in the row's order: the scalars, two rings (r, delay, active, cx, cz), eight pours (state, t), six add slots
const MODE:i32=0,PHASE:i32=1,INVULN:i32=2,LOCK_HP:i32=3,MODE_T:i32=4,COMBO_LEFT:i32=5,COMBO_CD:i32=6,BURST_CD:i32=7,GLOW:i32=8,GLINT:i32=9,
  PLAQUES:i32=10,CHEST_OPEN:i32=11,HEAD_HP:i32=12,LAST_HP:i32=13,LAST_HEAD_HIT:i32=14,WAVES:i32=15,WAVE_T:i32=16,STREAM_T:i32=17,BEAM_ON:i32=18,
  BEAM_A:i32=19,BEAM_DIR:i32=20,BEAM_KING_CD:i32=21,BEAM_K:i32=22,VICTORY_T:i32=23,SHIELD_SHOWN:i32=24,ADD_SEQ:i32=25;
const RING:i32=26,R_R:i32=0,R_DELAY:i32=1,R_ACTIVE:i32=2,R_CX:i32=3,R_CZ:i32=4,POUR:i32=36,P_ST:i32=0,P_T:i32=1,SLOT:i32=52,S_SEQ:i32=0,S_NICHE:i32=1,S_DEAD:i32=2,MEMORY:i32=70;
const MEM_F=changetype<I32s>(memory.data<i32>([Field.m0,Field.m1,Field.m2,Field.m3,Field.m4,Field.m5,Field.m6,Field.m7,Field.m8,Field.m9,Field.m10,Field.m11,Field.m12,
  Field.m13,Field.m14,Field.m15,Field.m16,Field.m17,Field.m18,Field.m19,Field.m20,Field.m21,Field.m22,Field.m23,Field.m24,Field.m25,Field.m26,Field.m27,
  Field.m28,Field.m29,Field.m30,Field.m31,Field.m32,Field.m33,Field.m34,Field.m35,Field.m36,Field.m37,Field.m38,Field.m39,Field.m40,Field.m41,Field.m42,
  Field.m43,Field.m44,Field.m45,Field.m46,Field.m47,Field.m48,Field.m49,Field.m50,Field.m51,Field.m52,Field.m53,Field.m54,Field.m55,Field.m56,Field.m57,
  Field.m58,Field.m59,Field.m60,Field.m61,Field.m62,Field.m63,Field.m64,Field.m65,Field.m66,Field.m67,Field.m68,Field.m69]));
const MEM_C=changetype<I32s>(memory.data<i32>([Channel.m0,Channel.m1,Channel.m2,Channel.m3,Channel.m4,Channel.m5,Channel.m6,Channel.m7,Channel.m8,Channel.m9,Channel.m10,
  Channel.m11,Channel.m12,Channel.m13,Channel.m14,Channel.m15,Channel.m16,Channel.m17,Channel.m18,Channel.m19,Channel.m20,Channel.m21,Channel.m22,
  Channel.m23,Channel.m24,Channel.m25,Channel.m26,Channel.m27,Channel.m28,Channel.m29,Channel.m30,Channel.m31,Channel.m32,Channel.m33,Channel.m34,
  Channel.m35,Channel.m36,Channel.m37,Channel.m38,Channel.m39,Channel.m40,Channel.m41,Channel.m42,Channel.m43,Channel.m44,Channel.m45,Channel.m46,
  Channel.m47,Channel.m48,Channel.m49,Channel.m50,Channel.m51,Channel.m52,Channel.m53,Channel.m54,Channel.m55,Channel.m56,Channel.m57,Channel.m58,
  Channel.m59,Channel.m60,Channel.m61,Channel.m62,Channel.m63,Channel.m64,Channel.m65,Channel.m66,Channel.m67,Channel.m68,Channel.m69]));
const MARK_F=changetype<I32s>(memory.data<i32>([Field.mark0,Field.mark1,Field.mark2,Field.mark3,Field.mark4,Field.mark5,Field.mark6,Field.mark7,Field.mark8,Field.mark9,
  Field.mark10,Field.mark11,Field.mark12,Field.mark13,Field.mark14]));
const ADD_ALIVE=changetype<I32s>(memory.data<i32>([Field.add0Alive,Field.add1Alive,Field.add2Alive,Field.add3Alive,Field.add4Alive,Field.add5Alive]));
const ADD_HIDDEN=changetype<I32s>(memory.data<i32>([Field.add0Hidden,Field.add1Hidden,Field.add2Hidden,Field.add3Hidden,Field.add4Hidden,Field.add5Hidden]));
// verb i is channel v<i>, its arguments v<i>a to v<i>e
const VCH=changetype<I32s>(memory.data<i32>([
  Channel.v0,Channel.v0a,Channel.v0b,Channel.v0c,Channel.v0d,Channel.v0e,Channel.v1,Channel.v1a,Channel.v1b,Channel.v1c,Channel.v1d,Channel.v1e,
  Channel.v2,Channel.v2a,Channel.v2b,Channel.v2c,Channel.v2d,Channel.v2e,Channel.v3,Channel.v3a,Channel.v3b,Channel.v3c,Channel.v3d,Channel.v3e,
  Channel.v4,Channel.v4a,Channel.v4b,Channel.v4c,Channel.v4d,Channel.v4e,Channel.v5,Channel.v5a,Channel.v5b,Channel.v5c,Channel.v5d,Channel.v5e,
  Channel.v6,Channel.v6a,Channel.v6b,Channel.v6c,Channel.v6d,Channel.v6e,Channel.v7,Channel.v7a,Channel.v7b,Channel.v7c,Channel.v7d,Channel.v7e,
  Channel.v8,Channel.v8a,Channel.v8b,Channel.v8c,Channel.v8d,Channel.v8e,Channel.v9,Channel.v9a,Channel.v9b,Channel.v9c,Channel.v9d,Channel.v9e,
  Channel.v10,Channel.v10a,Channel.v10b,Channel.v10c,Channel.v10d,Channel.v10e,Channel.v11,Channel.v11a,Channel.v11b,Channel.v11c,Channel.v11d,Channel.v11e,
  Channel.v12,Channel.v12a,Channel.v12b,Channel.v12c,Channel.v12d,Channel.v12e,Channel.v13,Channel.v13a,Channel.v13b,Channel.v13c,Channel.v13d,Channel.v13e,
  Channel.v14,Channel.v14a,Channel.v14b,Channel.v14c,Channel.v14d,Channel.v14e,Channel.v15,Channel.v15a,Channel.v15b,Channel.v15c,Channel.v15d,Channel.v15e,
  Channel.v16,Channel.v16a,Channel.v16b,Channel.v16c,Channel.v16d,Channel.v16e,Channel.v17,Channel.v17a,Channel.v17b,Channel.v17c,Channel.v17d,Channel.v17e,
  Channel.v18,Channel.v18a,Channel.v18b,Channel.v18c,Channel.v18d,Channel.v18e,Channel.v19,Channel.v19a,Channel.v19b,Channel.v19c,Channel.v19d,Channel.v19e,
  Channel.v20,Channel.v20a,Channel.v20b,Channel.v20c,Channel.v20d,Channel.v20e,Channel.v21,Channel.v21a,Channel.v21b,Channel.v21c,Channel.v21d,Channel.v21e,
  Channel.v22,Channel.v22a,Channel.v22b,Channel.v22c,Channel.v22d,Channel.v22e,Channel.v23,Channel.v23a,Channel.v23b,Channel.v23c,Channel.v23d,Channel.v23e]));

// ---- the King's numbers ----
// modes, sorted by name
const M_COFFIN:i32=0,M_DEAD:i32=1,M_FIGHT:i32=2,M_KNEEL:i32=3,M_RISING:i32=4,M_SHIELD:i32=5,M_STUN:i32=6,M_TO_COFFIN:i32=7;
const MODE_DAMAGE=changetype<F64s>(memory.data<f64>([0,1,1,1.25,0,0,1.25,0])),MODE_LOOK=changetype<F64s>(memory.data<f64>([0,1,1,1,1,1,1,1]));
const MODE_SHIELDED=changetype<F64s>(memory.data<f64>([0,0,0,0,0,1,0,1])),MODE_GLOWS=changetype<F64s>(memory.data<f64>([0,1,1,1,0,1,1,1]));
const BOUNDS:f64=9.1,ENRAGED_FROM:f64=2;
const REST_X:f64=0,REST_Z:f64=-0.6,REST_PLINTH:f64=0.45,REST_LIFT:f64=0.12,REST_HALF_W:f64=0.65,REST_HALF_L:f64=1.6,REST_INSET:f64=0.05,REST_FOCUS_Y:f64=1.5;
const SHIELD_X:f64=0,SHIELD_Z:f64=1.7;
const PHASE_AT=changetype<F64s>(memory.data<f64>([1,0.6,0.3])),PHASE_CAPE=changetype<F64s>(memory.data<f64>([1,1,0]));
// the toCoffin walk, the face turn, the fight's timeout to the coffin (phase II), the kneel's and the stun's
const GOTO_SPEED:f64=2.4,GOTO_TURN:f64=4,GOTO_ARRIVE:f64=0.5,GOTO_ROAR_TURN:f64=2,FACE_TURN:f64=1.5,FIGHT_TIMEOUT:f64=16,KNEEL_TIMEOUT:f64=3,STUN_TIMEOUT:f64=4;
const BURST_ACT:f64=2,BURST_MIN:f64=2.2,BURST_MAX:f64=13,BURST_FIRE_AT:f64=0.72,BURST_COMBO_FLOOR:f64=0.6;
const COMBO_ACT:f64=1,REACH:f64=3,ENGAGE:f64=0.2,HIT_AT:f64=0.62,CHAIN:f64=2.5,ABOVE:f64=2.6;
const COMMIT_WINDUP:f64=0.45,CHASE_STOP:f64=2.3,CHASE_TURN:f64=2.8;
const CUT_DAMAGE=changetype<F64s>(memory.data<f64>([14,14,22,22])),CUT_REACH=changetype<F64s>(memory.data<f64>([1,1,1.1,1.1])),CUT_ARC=changetype<F64s>(memory.data<f64>([0.95,0.95,1.35,1.35]));
const CUT_SHOVE=changetype<F64s>(memory.data<f64>([3,3,5,5])),CUT_PAINTED=changetype<F64s>(memory.data<f64>([0,0,1,1]));
const ROAR_WAKES:f64=3,ROAR_WAKES_S:f64=1.3,ROAR_CLOAK:f64=4,ROAR_CLOAK_S:f64=1.4,SHED_FROM:f64=0.45,SHED_RATE:f64=4;
const RESET_COMBO:f64=1.2,RESET_BURST:f64=5,RESET_BURST_SPREAD:f64=2,RESET_POUR:f64=2,RESET_GLOW:f64=0.01;
const DRIFT_FROM:f64=2,DRIFT_HEIGHT:f64=0.6,DRIFT_CAP:f64=0.8;
const DRIFTS=changetype<F64s>(memory.data<f64>([-5.2,3.4,2.6,4.8,4.6,2.4,-3.6,-5,2.2,5.6,-3.2,2.5,1.8,6.6,2]));
const BEGIN_COMBO:f64=0.8,BEGIN_BURST:f64=4,BEGIN_BURST_SPREAD:f64=3;
const GLOW_BASE:f64=0.035,GLOW_GLINT:f64=0.22,GLOW_CHARGE:f64=0.45,GLINT_FADE:f64=3,CHARGE_FADE:f64=2,BURN_0:f64=0.07,BURN_1:f64=0.04,BURN_2:f64=6;
const HEAD_0:f64=0.16,HEAD_1:f64=0.14,MELEE:f64=3.8,BREAKS:f64=6,RANGED:f64=0.5;
const CROWN_HP:f64=200,CROWN_FROM:f64=2;
const RINGS:i32=2,RING_START:f64=0.8,RING_GAP:f64=0.95,RING_SPEED:f64=8.5,RING_MAX:f64=17;
const SPOTS:i32=8,POUR_PHASE:f64=1,POUR_EVERY:f64=3.2,POUR_SPREAD:f64=1.6,TELL:f64=1,POUR_S:f64=6,FADE_IN:f64=3,FADE_OUT_0:f64=5.2,FADE_OUT_1:f64=6;
const PILE_R:f64=2.4,PILE_RATE:f64=0.2,PILE_CAP:f64=0.95,POUR_HIT:f64=0.55;
const SPOT_X=changetype<F64s>(memory.data<f64>([-5.2,4.8,-3.6,5.6,-7,1.8,7.2,-1.6])),SPOT_Z=changetype<F64s>(memory.data<f64>([3.4,4.6,-5,-3.2,-0.6,6.6,1.2,-6.8]));
const SWEEP_R:f64=6.2,SQUASH:f64=0.85,SWEEP_OFFSET:f64=-0.5,SWEEP_SPEED:f64=0.24,SWEEP_LIMIT:f64=2.4,SWEEP_START:f64=-2.2,EASE:f64=1.2,SWEEP_HIT:f64=1.15;
const SEAR:f64=50,SEAR_EVERY:f64=3,SEAR_EXTRA:f64=0.3;
const ADD_SLOTS:i32=6,ADD_PUSH:f64=0.55,REINFORCE:f64=25,RETIRE_AFTER:f64=2.4;
const NICHE_X=changetype<F64s>(memory.data<f64>([-9.8,9.8,-9.8,9.8])),NICHE_Z=changetype<F64s>(memory.data<f64>([4.6,4.6,-4.2,-4.2]));
const NICHE_YAW=changetype<F64s>(memory.data<f64>([1.5707963267948966,-1.5707963267948966,1.5707963267948966,-1.5707963267948966]));
const LID_0:f64=0.25,LID_1:f64=1.35,RISE_0:f64=1.25,RISE_1:f64=3.55,PULSE:f64=3.8,LID_0S:f64=0,LID_1S:f64=0.3,RISE_0S:f64=0.15,RISE_1S:f64=1.15,PULSE_S:f64=1.2;
const SHAFT_BASE:f64=0.38,SHAFT_AMP:f64=0.45,INTRO_GLOW:f64=0.01,INTRO_PEAK:f64=0.2,INTRO_LEAD:f64=0.8,INTRO_FADE:f64=0.6;
const CRUMBLE:f64=1.6,DRAIN:f64=0.3;

// ---- one call's state ----
const mem=changetype<F64s>(memory.data(70*8,8)),was=changetype<F64s>(memory.data(70*8,8)),marks=changetype<F64s>(memory.data(15*8,8));
let nv:i32=0,present=false,bx:f64=0,bz:f64=0,byaw:f64=0,bhp:f64=0,bap:f64=-1;
@inline function fld(id:i32):f64{return Read.field(0,id);}
@inline function oX():f64{return Params.originX;}
@inline function oY():f64{return Params.originY;}
@inline function oZ():f64{return Params.originZ;}
function arg(at:i32,x:f64):void{if(reinterpret<u64>(x)!=0)Do.channel(VCH[at],x);}
function verb(id:i32,a:f64=0,b:f64=0,c:f64=0,d:f64=0,e:f64=0):void{
  if(nv>=VERBS)unreachable();
  const at=nv*6;Do.channel(VCH[at],f64(id));arg(at+1,a);arg(at+2,b);arg(at+3,c);arg(at+4,d);arg(at+5,e);nv++;}
function view(index:i32,n:i32,a:f64=0,b:f64=0,c:f64=0,d:f64=0,e:f64=0):void{verb(V_VIEW,f64(index),f64(n),a,b,c);if(n>3)verb(V_MORE,d,e);}
function mark(k:i32,value:f64):void{marks[k]=value;verb(V_MARK,f64(k),value);}
function line(i:i32):void{verb(V_LINE,f64(i));}
function steer(yaw:f64,speed:f64,turn:f64):void{verb(V_STEER,yaw,speed,turn);}
function cancel():void{bap=-1;verb(V_CANCEL);}
function attack(seconds:f64):void{bap=0;verb(V_ATTACK,seconds);}
@inline function mode():i32{return i32(mem[MODE]);}
@inline function enraged():bool{return mem[PHASE]>=ENRAGED_FROM;}
@inline function pick(calm:f64,wild:f64):f64{return enraged()?wild:calm;}
@inline function ring(i:i32,k:i32):i32{return RING+i*5+k;}
@inline function pour(i:i32,k:i32):i32{return POUR+i*2+k;}
@inline function slot(h:i32,k:i32):i32{return SLOT+h*3+k;}

/** The used add slots in the order they stood. */
const used=changetype<I32s>(memory.data(6*4,4));
function slots():i32{
  let n=0;
  for(let h=0;h<ADD_SLOTS;h++)if(mem[slot(h,S_SEQ)]>0){
    let at=n;while(at>0&&mem[slot(used[at-1],S_SEQ)]>mem[slot(h,S_SEQ)]){used[at]=used[at-1];at--;}
    used[at]=h;n++;}
  return n;}
function free(h:i32):void{mem[slot(h,S_SEQ)]=0;mem[slot(h,S_NICHE)]=0;mem[slot(h,S_DEAD)]=0;}

function spawnWave():void{
  const first=mem[WAVES]%2==0?0:2;
  for(let i=first;i<first+2;i++){
    const nx=NICHE_X[i],sx:f64=nx>0?1:nx<0?-1:0;
    verb(V_ADD,f64(i),oX()+(nx+sx*ADD_PUSH),oZ()+NICHE_Z[i],NICHE_YAW[i]);
    view(W_ADDS_SPOT,2,f64(i),0);
    let h=0;while(h<ADD_SLOTS&&mem[slot(h,S_SEQ)]>0)h++;
    if(h==ADD_SLOTS)unreachable();
    mem[ADD_SEQ]=mem[ADD_SEQ]+1;mem[slot(h,S_SEQ)]=mem[ADD_SEQ];mem[slot(h,S_NICHE)]=f64(i);mem[slot(h,S_DEAD)]=0;
  }
  mem[WAVES]=mem[WAVES]+1;mem[WAVE_T]=0;}

/** A mode change and its effect, the law's `apply`: modeT, then cancel, marks, yaw, motion, lock, views, wave, cooldowns, line. */
function applyMode(to:i32):void{
  mem[MODE]=f64(to);mem[MODE_T]=0;
  if(to==M_SHIELD){
    cancel();mark(K_ACT,0);mark(K_KNEEL,1);mark(K_RAISE,1);
    byaw=0;verb(V_YAW,0);steer(0,0,3);mem[LOCK_HP]=bhp;
    view(W_SHIELD,1,1);spawnWave();
  }}
function enter(to:i32):void{if(present)applyMode(to);}

function startStrike(i:i32):void{
  mark(K_ACT,COMBO_ACT);mark(K_STRIKE,f64(i));mark(K_HIT_DONE,0);
  mem[COMBO_LEFT]=mem[COMBO_LEFT]-1;
  attack(pick(0.95,0.78));
  mem[GLINT]=1;
  if(i>=0&&i<4&&(CUT_PAINTED[i]!=0))view(W_ARC,4,bx,marks[K_FLOOR_Y],bz,byaw);}

function fightTick(dist:f64,toPlayer:f64):void{
  if(bap>=0)return;
  if(mem[BURST_CD]<=0&&dist<BURST_MAX&&dist>BURST_MIN){mark(K_ACT,BURST_ACT);mark(K_HIT_DONE,0);attack(pick(2.4,2));return;}
  if(dist<=REACH+ENGAGE&&mem[COMBO_CD]<=0){mem[COMBO_LEFT]=pick(3,4);startStrike(0);return;}
  steer(toPlayer,dist>CHASE_STOP?pick(1.75,2.6):0,CHASE_TURN);}

function fireRings(n:i32):void{
  for(let i=0;i<n;i++){
    if(i>=RINGS)continue;
    mem[ring(i,R_ACTIVE)]=1;mem[ring(i,R_R)]=RING_START;mem[ring(i,R_DELAY)]=f64(i)*RING_GAP;
    mem[ring(i,R_CX)]=bx;mem[ring(i,R_CZ)]=bz;
    verb(V_HAZARD_OFF,f64(i),1);
  }
  line(n>1?L_SUNBURST_DOUBLE:L_SUNBURST);}

function think():void{
  if(!present)return;
  const dt=fld(Field.dt),m=mode();
  const lx=bx-oX(),lz=bz-oZ();
  const inRest=Math.abs(lx-REST_X)<REST_HALF_W-REST_INSET&&Math.abs(lz-REST_Z)<REST_HALF_L-REST_INSET;
  mark(K_FLOOR_Y,inRest?oY()+REST_PLINTH+REST_LIFT:fld(Field.floorBody));
  verb(V_LOOK,MODE_LOOK[m],1);
  const dx=fld(Field.playerX)-bx,dz=fld(Field.playerZ)-bz,dist=hypot(dx,dz),toPlayer=atan2(dx,dz);
  mem[COMBO_CD]=mem[COMBO_CD]-dt;mem[BURST_CD]=mem[BURST_CD]-dt;
  if(m==M_COFFIN||m==M_DEAD||m==M_RISING)steer(byaw,0,1);
  else if(m==M_FIGHT)fightTick(dist,toPlayer);
  else if(m==M_TO_COFFIN){
    if(bap>=0&&bap<1)steer(toPlayer,0,GOTO_ROAR_TURN);
    else{
      if(bap>=1)cancel();
      const sx=oX()+SHIELD_X,sz=oZ()+SHIELD_Z;
      const hx=sx-bx,hz=sz-bz,hd=hypot(hx,hz);
      if(hd<GOTO_ARRIVE||mem[MODE_T]>2*Math.SQRT2*BOUNDS/GOTO_SPEED)enter(M_SHIELD);
      else steer(atan2(hx,hz),GOTO_SPEED,GOTO_TURN);
    }
  } else if(m==M_SHIELD)steer(0,0,FACE_TURN);
  else steer(toPlayer,0,FACE_TURN);
  const x=clamp(bx,oX()-BOUNDS,oX()+BOUNDS),z=clamp(bz,oZ()-BOUNDS,oZ()+BOUNDS);
  if(x!=bx||z!=bz){bx=x;bz=z;verb(V_POSITION,x,z);}}

function act():void{
  if(!present||mode()!=M_FIGHT||bap<0)return;
  const which=marks[K_ACT],phase=bap;
  const dx=fld(Field.playerX)-bx,dz=fld(Field.playerZ)-bz,dist=hypot(dx,dz),toPlayer=atan2(dx,dz);
  steer(toPlayer,0,phase<COMMIT_WINDUP?1.8:0.2);
  if(which==COMBO_ACT){
    const fi=marks[K_STRIKE],i=i32(fi),known=fi==f64(i)&&i>=0&&i<4,c=known?i:0;
    if(phase>=HIT_AT&&marks[K_HIT_DONE]!=1){
      mark(K_HIT_DONE,1);
      view(W_ARC_OFF,0);
      let off=toPlayer-byaw;off=atan2(sin(off),cos(off));
      if(dist<=REACH*CUT_REACH[c]&&Math.abs(off)<CUT_ARC[c]&&fld(Field.playerY)<fld(Field.bodyY)+ABOVE)verb(V_CONTACT,fi,CUT_DAMAGE[c],CUT_SHOVE[c]);
    }
    if(phase>=1){
      cancel();
      if(mem[COMBO_LEFT]>0&&dist<REACH+CHAIN)startStrike(i32(fi+1));
      else{mem[COMBO_LEFT]=0;mem[COMBO_CD]=pick(1.8,1.1);mark(K_ACT,0);}
    }
  } else if(which==BURST_ACT){
    mem[GLOW]=Math.min(1,phase/BURST_FIRE_AT);
    if(phase>=BURST_FIRE_AT&&marks[K_HIT_DONE]!=1){mark(K_HIT_DONE,1);fireRings(enraged()?2:1);}
    if(phase>=1){
      cancel();mark(K_ACT,0);
      const base=pick(9,6.5),spread=pick(3,2);
      mem[BURST_CD]=base+Read.random()*spread;mem[COMBO_CD]=Math.max(mem[COMBO_CD],BURST_COMBO_FLOOR);
    }
  } else {
    // the roars: phase II's (act 3) sheds nothing, phase III's (act 4) sheds the cape
    const shed=which==ROAR_CLOAK;
    if(phase>=1){if(shed)mark(K_CAPE,0);cancel();mark(K_ACT,0);}
    else if(shed&&phase>SHED_FROM)mark(K_CAPE,Math.max(0,1-(phase-SHED_FROM)*SHED_RATE));
  }}

function hit():void{
  const m=mode();
  if(mem[INVULN]==1||MODE_DAMAGE[m]==0){verb(V_MULTIPLIER,0);return;}
  const soft=MODE_DAMAGE[m];
  const dx=fld(Field.headX)-fld(Field.hitX),dy=fld(Field.headY)-fld(Field.hitY),dz=fld(Field.headZ)-fld(Field.hitZ);
  if(Math.sqrt(dx*dx+dy*dy+dz*dz)<HEAD_0*fld(Field.scale)+HEAD_1){mem[LAST_HEAD_HIT]=1;verb(V_MULTIPLIER,soft);return;}
  if(hypot(fld(Field.hitX)-fld(Field.playerX),fld(Field.hitZ)-fld(Field.playerZ))<MELEE){
    mem[PLAQUES]=mem[PLAQUES]+1;
    if(mem[PLAQUES]==BREAKS&&mem[CHEST_OPEN]!=1){mem[CHEST_OPEN]=1;line(L_PLAQUES);}
    verb(V_MULTIPLIER,soft);return;
  }
  verb(V_MULTIPLIER,(mem[CHEST_OPEN]==1?1:RANGED)*soft);}

function updateRings(dt:f64):void{
  for(let i=0;i<RINGS;i++){
    if(mem[ring(i,R_ACTIVE)]!=1)continue;
    if(mem[ring(i,R_DELAY)]>0){mem[ring(i,R_DELAY)]=mem[ring(i,R_DELAY)]-dt;view(W_RING_OFF,1,f64(i));continue;}
    const r=mem[ring(i,R_R)]=mem[ring(i,R_R)]+RING_SPEED*dt;
    const cx=mem[ring(i,R_CX)],cz=mem[ring(i,R_CZ)];
    verb(V_HAZARD,f64(i),cx,cz,r);
    view(W_RING,4,f64(i),cx,cz,r);
    if(r>=RING_MAX){mem[ring(i,R_ACTIVE)]=0;view(W_RING_OFF,1,f64(i));}
  }}

function updateAdds(dt:f64):void{
  const n=slots(),hadAdds=n>0;
  let alive=0;
  for(let at=0;at<n;at++){
    const h=used[at];
    if(fld(ADD_ALIVE[h])==1){alive++;continue;}
    mem[slot(h,S_DEAD)]=mem[slot(h,S_DEAD)]+dt;
    if(mem[slot(h,S_DEAD)]>RETIRE_AFTER){verb(V_RETIRE,f64(h),fld(ADD_HIDDEN[h])==1?1:0);free(h);}
  }
  if(mode()==M_SHIELD&&present){
    mem[WAVE_T]=mem[WAVE_T]+dt;
    if(mem[WAVES]%2==1&&mem[WAVE_T]>REINFORCE&&alive>0)spawnWave();
    if(alive==0&&hadAdds){
      view(W_SHIELD,1,0);
      mem[MODE]=f64(M_STUN);mem[MODE_T]=0;
      mark(K_KNEEL,1);mark(K_RAISE,0);
      const left=slots();
      for(let at=0;at<left;at++){const h=used[at];if(fld(ADD_HIDDEN[h])==1){verb(V_RETIRE,f64(h),1);free(h);}}
      line(L_DOME_BREAKS);
    }
  }}

function resetStreams(all:bool):void{
  for(let i=0;i<SPOTS;i++)if(all||mem[pour(i,P_ST)]!=0){mem[pour(i,P_ST)]=0;mem[pour(i,P_T)]=0;}}

const freeSpots=changetype<I32s>(memory.data(8*4,4));
function updatePour(dt:f64):void{
  const pouring=mem[PHASE]==POUR_PHASE&&mode()!=M_DEAD;
  if(pouring){
    mem[STREAM_T]=mem[STREAM_T]-dt;
    if(mem[STREAM_T]<=0){
      mem[STREAM_T]=POUR_EVERY+Read.random()*POUR_SPREAD;
      let n=0;for(let i=0;i<SPOTS;i++)if(mem[pour(i,P_ST)]==0){freeSpots[n]=i;n++;}
      const at=i32(Math.floor(Read.random()*f64(n)));
      if(at<n){const i=freeSpots[at];mem[pour(i,P_ST)]=1;mem[pour(i,P_T)]=0;}
    }
  }
  for(let i=0;i<SPOTS;i++){
    const st=mem[pour(i,P_ST)];
    if(st==0){view(W_POUR_OFF,1,f64(i));continue;}
    const t=mem[pour(i,P_T)]=mem[pour(i,P_T)]+dt;
    if(st==1){
      view(W_POUR_TELL,2,f64(i),t);
      if(t>TELL){mem[pour(i,P_ST)]=2;mem[pour(i,P_T)]=0;}
    } else {
      const k=Math.min(1,t*FADE_IN)*(1-smoothstep(t,FADE_OUT_0,FADE_OUT_1));
      view(W_POUR_FALL,2,f64(i),k);
      verb(V_PILE,SPOT_X[i],SPOT_Z[i],PILE_R,PILE_RATE*dt*k,PILE_CAP);
      verb(V_HAZARD,f64(RINGS),oX()+SPOT_X[i],oZ()+SPOT_Z[i],POUR_HIT);
      if(t>POUR_S||!pouring){mem[pour(i,P_ST)]=0;mem[pour(i,P_T)]=0;}
    }
  }}

function updateSweep(dt:f64):void{
  mem[BEAM_K]=mem[BEAM_K]+((mem[BEAM_ON]==1&&mode()!=M_DEAD?1:0)-mem[BEAM_K])*Math.min(1,dt*EASE);
  if(mem[BEAM_K]<0.01){view(W_SWEEP_OFF,0);return;}
  mem[BEAM_A]=mem[BEAM_A]+mem[BEAM_DIR]*SWEEP_SPEED*dt;
  if(mem[BEAM_A]>SWEEP_LIMIT||mem[BEAM_A]< -SWEEP_LIMIT)mem[BEAM_DIR]=mem[BEAM_DIR]*-1;
  const a=mem[BEAM_A],cx=sin(a)*SWEEP_R,cz=cos(a)*SWEEP_R*SQUASH+SWEEP_OFFSET;
  view(W_SWEEP,5,cx,cz,a,mem[BEAM_DIR],mem[BEAM_K]);
  verb(V_HAZARD,f64(RINGS+1),oX()+cx,oZ()+cz,SWEEP_HIT);
  mem[BEAM_KING_CD]=mem[BEAM_KING_CD]-dt;
  if(present&&fld(Field.alive)==1&&mem[BEAM_KING_CD]<=0&&mem[INVULN]!=1&&hypot(bx-oX()-cx,bz-oZ()-cz)<SWEEP_HIT+SEAR_EXTRA){
    mem[BEAM_KING_CD]=SEAR_EVERY;
    verb(V_WOUND,SEAR);
    line(L_BEAM_SEARS);
  }}

function startSweep():void{mem[BEAM_ON]=1;mem[BEAM_A]=SWEEP_START;mem[BEAM_DIR]=1;}

/** Stage 0: the body and the modes; the rings and adds. Stage 1: the pour, the sweep, the victory clock (2: the clock only). */
function update(stage:i32):void{
  const dt=fld(Field.dt),t=fld(Field.arg),fighting=fld(Field.flag)==1;
  if(stage==0){
    if(present){
      if((mem[INVULN]==1||(MODE_SHIELDED[mode()]!=0))&&fld(Field.alive)==1&&bhp<mem[LOCK_HP]){bhp=mem[LOCK_HP];verb(V_HP,bhp);}
      if(mem[LAST_HEAD_HIT]==1){
        const lost=mem[LAST_HP]-bhp;
        if(lost>0&&fld(Field.alive)==1&&mode()!=M_DEAD&&mem[PHASE]>=CROWN_FROM&&marks[K_CROWN]>0){
          mem[HEAD_HP]=mem[HEAD_HP]-lost;
          if(mem[HEAD_HP]<=0){mark(K_CROWN,0);mem[MODE]=f64(M_KNEEL);mem[MODE_T]=0;cancel();mark(K_ACT,0);mark(K_KNEEL,1);line(L_HEADDRESS);}
        }
        mem[LAST_HEAD_HIT]=0;
      }
      mem[LAST_HP]=bhp;
      mem[GLINT]=Math.max(0,mem[GLINT]-dt*GLINT_FADE);
      if(marks[K_ACT]!=BURST_ACT)mem[GLOW]=Math.max(0,mem[GLOW]-dt*CHARGE_FADE);
      const burn=enraged()&&mode()!=M_DEAD?BURN_0+BURN_1*sin(t*BURN_2):0;
      if((MODE_GLOWS[mode()]!=0))view(W_GLOW,1,GLOW_BASE+GLOW_GLINT*mem[GLINT]+GLOW_CHARGE*mem[GLOW]+burn);
      if(RINGS>1&&mem[ring(1,R_ACTIVE)]!=1){
        if(marks[K_ACT]==BURST_ACT&&bap>=0&&bap<BURST_FIRE_AT)view(W_RING_TELL,4,bx,marks[K_FLOOR_S],bz,bap/BURST_FIRE_AT);
        else view(W_RING_OFF,1,1);
      }
      mem[MODE_T]=mem[MODE_T]+dt;
      const m=mode();
      if(m==M_FIGHT&&mem[PHASE]==1&&mem[MODE_T]>FIGHT_TIMEOUT)applyMode(M_TO_COFFIN);
      else if(m==M_KNEEL&&mem[MODE_T]>KNEEL_TIMEOUT){mem[MODE]=f64(M_FIGHT);mem[MODE_T]=0;mark(K_KNEEL,0);mem[COMBO_CD]=0.6;}
      else if(m==M_STUN&&mem[MODE_T]>STUN_TIMEOUT){mem[MODE]=f64(M_FIGHT);mem[MODE_T]=0;mark(K_KNEEL,0);mark(K_RAISE,0);mem[COMBO_CD]=0.8;}
      if(mode()==M_SHIELD)view(W_SHIELD_AT,3,bx,marks[K_FLOOR_S],bz);
    }
    const run=fighting||mode()==M_DEAD;
    if(run){updateRings(dt);updateAdds(dt);}
    verb(V_AGAIN,run?1:2);
    return;
  }
  if(stage==1){updatePour(dt);updateSweep(dt);}
  if(mem[VICTORY_T]>=0&&present){
    mem[VICTORY_T]=mem[VICTORY_T]+dt;
    if(mem[VICTORY_T]>CRUMBLE&&fld(Field.hidden)!=1){view(W_HEAP,3,1,bx,bz);verb(V_RETIRE,-1,0);}
    verb(V_DRAIN,dt,DRAIN);
  }}

/** Stage 0 stands the body (the host's spawn may draw); 1 sets and shows it; 2 draws and clears; 3 lays the drifts and the views. */
function reset(stage:i32):void{
  if(stage==0){mem[PHASE]=fld(Field.arg);verb(V_BODY,oX()+REST_X,oZ()+REST_Z);verb(V_AGAIN,1);return;}
  const phase=i32(mem[PHASE]),known=mem[PHASE]==f64(phase)&&phase>=0&&phase<3;
  if(stage==1){
    bhp=round(fld(Field.maxHp)*(known?PHASE_AT[phase]:1));verb(V_HP,bhp);mem[LAST_HP]=bhp;mem[LOCK_HP]=bhp;
    verb(V_PLACE,oX()+REST_X,oZ()+REST_Z,0);
    cancel();steer(0,0,1);verb(V_LOOK,0,0);
    mark(K_ACT,0);mark(K_CROWN,1);mark(K_DEAD_T,0);mark(K_INIT,1);mark(K_KNEEL,0);mark(K_LIFT,0);mark(K_NO_HEAD_BAR,1);mark(K_POSE,0);
    mark(K_RAISE,0);mark(K_RISE,0);mark(K_STRIKE,0);
    if(known)mark(K_CAPE,PHASE_CAPE[phase]);
    const floorY=oY()+REST_PLINTH+REST_LIFT;
    mark(K_FLOOR_Y,floorY);mark(K_FLOOR_S,floorY);
    verb(V_READY,floorY);
    verb(V_AGAIN,2);
    return;
  }
  if(stage==2){
    mem[MODE]=f64(M_COFFIN);mem[MODE_T]=0;mem[INVULN]=0;
    mem[COMBO_LEFT]=0;mem[COMBO_CD]=RESET_COMBO;mem[BURST_CD]=RESET_BURST+Read.random()*RESET_BURST_SPREAD;
    mem[PLAQUES]=0;mem[CHEST_OPEN]=0;mem[HEAD_HP]=CROWN_HP;mem[GLOW]=0;mem[GLINT]=0;
    const n=slots();for(let at=0;at<n;at++){verb(V_RETIRE,f64(used[at]),0);free(used[at]);}
    mem[WAVES]=0;mem[WAVE_T]=0;
    for(let i=0;i<4;i++)view(W_ADDS_SPOT,2,f64(i),1);
    for(let i=0;i<RINGS;i++)mem[ring(i,R_ACTIVE)]=0;
    resetStreams(true);
    mem[STREAM_T]=RESET_POUR;mem[BEAM_ON]=0;mem[BEAM_K]=0;mem[VICTORY_T]=-1;
    view(W_FX_HIDE,0);
    verb(V_CLEAR);
    verb(V_AGAIN,3);
    return;
  }
  if(mem[PHASE]>=DRIFT_FROM)for(let d=0;d<5;d++)verb(V_PILE,DRIFTS[d*3],DRIFTS[d*3+1],DRIFTS[d*3+2],DRIFT_HEIGHT,DRIFT_CAP);
  view(W_LID,1,0);view(W_SHAFT,2,0,0.38);view(W_SHAFT,2,1,0);view(W_HEAP,1,0);
  view(W_GLOW,1,RESET_GLOW);}

function intro():void{
  const t=fld(Field.arg),short=fld(Field.flag)==1;
  const lid0=short?LID_0S:LID_0,lid1=short?LID_1S:LID_1,r0=short?RISE_0S:RISE_0,r1=short?RISE_1S:RISE_1,pulse=short?PULSE_S:PULSE;
  view(W_LID,1,clamp((t-lid0)/(lid1-lid0),0,1));
  view(W_SHAFT,2,0,SHAFT_BASE+SHAFT_AMP*sin(Math.min(1,t/pulse)*Math.PI));
  if(present){
    mem[MODE]=f64(M_RISING);
    mark(K_RISE,clamp((t-r0)/(r1-r0),0,1));
    view(W_GLOW,1,INTRO_GLOW+INTRO_PEAK*smoothstep(t,r1-INTRO_LEAD,r1)*(1-smoothstep(t,r1,r1+INTRO_FADE)));
    return;
  }
  verb(V_FOCUS,oX()+REST_X,oY()+REST_FOCUS_Y,oZ()+REST_Z);}

function begin():void{
  const phase=fld(Field.arg);
  if(!present)return;
  view(W_LID,1,1);
  mark(K_POSE,1);mark(K_RISE,1);
  mem[MODE]=f64(M_FIGHT);mem[MODE_T]=0;
  mem[COMBO_CD]=BEGIN_COMBO;mem[BURST_CD]=BEGIN_BURST+Read.random()*BEGIN_BURST_SPREAD;
  view(W_GLOW,1,GLOW_BASE);
  if(phase==1){
    bx=oX()+SHIELD_X;bz=oZ()+SHIELD_Z;byaw=0;verb(V_PLACE,bx,bz,0);
    enter(M_SHIELD);
  } else if(phase==2){mark(K_CAPE,0);startSweep();}}

function enterPhase():void{
  const phase=fld(Field.arg);
  mem[PHASE]=phase;
  if(!present)return;
  cancel();mem[COMBO_LEFT]=0;view(W_ARC_OFF,0);
  if(phase==1){
    mark(K_ACT,ROAR_WAKES);attack(ROAR_WAKES_S);
    line(L_WAKES);
    mem[MODE]=f64(M_TO_COFFIN);mem[MODE_T]=-1.3;
    mem[STREAM_T]=2.5;
  } else if(phase==2){
    mark(K_ACT,ROAR_CLOAK);attack(ROAR_CLOAK_S);
    mem[MODE]=f64(M_FIGHT);mem[MODE_T]=0;
    view(W_SHIELD,1,0);
    resetStreams(false);
    startSweep();mem[BEAM_K]=0;
    mem[HEAD_HP]=CROWN_HP;
    line(L_CLOAK);
    mem[BURST_CD]=3.5;mem[COMBO_CD]=1.6;
  }}

function victory():void{
  mem[MODE]=f64(M_DEAD);mem[VICTORY_T]=0;
  mem[BEAM_ON]=0;
  for(let i=0;i<RINGS;i++)mem[ring(i,R_ACTIVE)]=0;
  resetStreams(true);
  const n=slots();for(let at=0;at<n;at++){verb(V_RETIRE,f64(used[at]),0);free(used[at]);}
  view(W_SHIELD,1,0);view(W_ARC_OFF,0);view(W_SHAFT,2,0,0.35);view(W_SHAFT,2,1,1.4);}

function clampHp():void{
  if(!present)return;
  bhp=Math.max(1,round(fld(Field.maxHp)*fld(Field.arg)));
  verb(V_HP,bhp);mem[LOCK_HP]=bhp;mem[LAST_HP]=bhp;}

function guard():void{
  const on=fld(Field.arg)==1;
  mem[INVULN]=on?1:0;
  if(on&&present)mem[LOCK_HP]=bhp;}

export function onSignal(signal:i32,value:f64,source:i32):void{
  // the King shares Nalati's admission module and its `begin`: only his calls carry his frame (`present` among it)
  if(!Read.present(0,Field.present))return;
  for(let s=0;s<MEMORY;s++){const x=fld(MEM_F[s]);mem[s]=x;was[s]=x;}
  // a frame carries the body's fields and marks only while the encounter has its body (an absent field traps)
  nv=0;present=fld(Field.present)==1;
  for(let k=0;k<MARKS;k++)marks[k]=present?fld(MARK_F[k]):0;
  bx=present?fld(Field.bodyX):0;bz=present?fld(Field.bodyZ):0;byaw=present?fld(Field.bodyYaw):0;bhp=present?fld(Field.hp):0;bap=present?fld(Field.attackPhase):-1;
  const stage=i32(fld(Field.stage));
  if(signal==Signal.think)think();
  else if(signal==Signal.act)act();
  else if(signal==Signal.hit)hit();
  else if(signal==Signal.update)update(stage);
  else if(signal==Signal.reset)reset(stage);
  else if(signal==Signal.intro)intro();
  else if(signal==Signal.begin)begin();
  else if(signal==Signal.phase)enterPhase();
  else if(signal==Signal.victory)victory();
  else if(signal==Signal.clamp)clampHp();
  else if(signal==Signal.guard)guard();
  else unreachable();
  // the bar shimmers while the mode is shielded; the host keeps the flag between calls
  const shielded:f64=(MODE_SHIELDED[mode()]!=0)?1:0;
  if(shielded!=mem[SHIELD_SHOWN]){verb(V_SHIELD,shielded);mem[SHIELD_SHOWN]=shielded;}
  for(let s=0;s<MEMORY;s++)if(reinterpret<u64>(mem[s])!=reinterpret<u64>(was[s]))Do.channel(MEM_C[s],mem[s]);}
