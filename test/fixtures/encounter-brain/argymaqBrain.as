import {Read,Do} from './generated/argymaqBrain';
import * as R from './argymaqRows';
// HOST-AUDIT HA18 (lane elites-4): argymaq's law (the roster's projection of the admission program's `argymaqTick`), an
// in-step encounter brain over the herd leader its group keeps (format 0.116 `elite`), the engine's reference
// (`herdReference`) line for line. Its memory is the projection's ten-hertz clock, lane and run clocks, last state and
// the lane's ends; its views the roster's effects (signature, lead, adopt). Its one entry is `update`: `arg` the leader's
// state (display 1, charge 2, beaten 3), `flag` 1 engaged + 4 bonded + 8 the same leader + 16 phase two. The frame's
// ids are `argymaqRows.as`, generated from the brain row. No math rounds.

// ---- buffers (a v2 module allocates nothing) ----
const MAXV:i32=4;
const VB:usize=memory.data(MAXV*7*8);let nv:i32=0;
const MEM:usize=memory.data(R.MEMORY*8);
@inline function mem(i:i32):f64{return load<f64>(MEM+(<usize>i<<3));}
function set(i:i32,v:f64):void{if(!isFinite<f64>(v))unreachable();store<f64>(MEM+(<usize>i<<3),v);}
function fo(id:i32):f64{return Read.present(0,id)?Read.field(0,id):0;}
function view0(index:i32):void{
  if(nv>=MAXV)unreachable();
  const p=VB+<usize>(nv*7)*8;store<f64>(p,f64(R.V_view));store<f64>(p+8,2);store<f64>(p+16,f64(index));store<f64>(p+24,0);nv++;}

const W_SIGNATURE:i32=0,W_LEAD:i32=1,W_ADOPT:i32=2;
const DISPLAY:f64=1,CHARGE:f64=2,BEATEN:f64=3;
const ENGAGED:i32=1,BONDED:i32=4,SAME:i32=8,PHASE2:i32=16;

function update():void{
  // the projection samples at ten hertz: the elapsed time is its tick's dt
  const elapsed=mem(R.M_el)+fo(R.F_dt);
  if(elapsed+1e-9<.1){set(R.M_el,elapsed);return;}
  const dt=elapsed,state=fo(R.F_arg),flag=i32(fo(R.F_flag));
  let lane=mem(R.M_lane),run=mem(R.M_run),capture=false,signature=false,lead=false;
  if(state!=mem(R.M_last)){
    if(state==DISPLAY){lane=1.2;capture=true;signature=true;}
    if(state==CHARGE)lane=Math.max(lane,1.4);
  }
  if(lane>0)lane-=dt;
  if((flag&PHASE2)!=0&&(flag&ENGAGED)!=0&&state!=BEATEN){
    run-=dt;if(run<=0){run=8;lead=true;}
  }
  const adopt=(flag&BONDED)!=0&&(flag&SAME)==0;
  set(R.M_el,0);set(R.M_last,state);set(R.M_lane,lane);set(R.M_run,run);
  if(capture){set(R.M_fx,fo(R.F_bodyX));set(R.M_fy,fo(R.F_bodyY));set(R.M_fz,fo(R.F_bodyZ));set(R.M_tx,fo(R.F_playerX));set(R.M_ty,fo(R.F_playerY));set(R.M_tz,fo(R.F_playerZ));}
  if(signature)view0(W_SIGNATURE);
  if(lead)view0(W_LEAD);
  if(adopt)view0(W_ADOPT);
}

export function onSignal(signal:i32,value:f64,source:i32):void{
  if(signal!=R.E_update)return;
  for(let s=0;s<R.MEMORY;s++){const id=load<i32>(R.MEM_F+(<usize>s<<2));set(s,Read.present(0,id)?Read.field(0,id):load<f64>(R.MEM_I+(<usize>s<<3)));}
  nv=0;
  update();
  if(nv>R.VERBS)unreachable();
  for(let s=0;s<R.MEMORY;s++)Do.channel(load<i32>(R.MEM_C+(<usize>s<<2)),mem(s));
  for(let k=0;k<nv;k++){
    const p=VB+<usize>(k*7)*8,n=i32(load<f64>(p+8));
    Do.channel(load<i32>(R.VERB_C+(<usize>(k*6)<<2)),load<f64>(p));
    for(let a=0;a<n;a++)Do.channel(load<i32>(R.VERB_C+(<usize>(k*6+1+a)<<2)),load<f64>(p+16+<usize>a*8));}}
