import {Read,Do,Field as F,Signal as E} from './generated/timedBrain';
import {onSignal as project} from './weather';
import {Field,Channel,fr,out,wrote,clearFrame} from './timedSub';
import * as R from './timedRows';
import {mem,setMem} from './timedRows';
// HOST-AUDIT HA18 (lane nal-fights): the night patrol's law, an in-step encounter brain with no body (format 0.115:
// `presence`, `day`, `arrows`, `variants`), the engine's reference (`timedReference`, the old PatrolLaw and its host's
// ordered effects) line for line. The cycle, the motion, each line and each rider live in the brain's memory; a sub-call
// writes its inputs into timedSub's frame and calls weather's own projection code (`weather.as`, verbatim), so the
// numbers stay Nalati's. Riders are adds steered by `addMark`, arrows are `loose` verbs aimed by the `shot` entry, the
// tear is a `seatView`. A presence call steps the law (stage 0) and writes as many verbs as fit its outputs; `again`
// carries the next verb's index (stage = index + 1) and the host calls on.

// ---- buffers (a v2 module allocates nothing) ----
const WAS:usize=memory.data(R.MEMORY*8);
const MAXV:i32=64;
const VB:usize=memory.data(MAXV*7*8);let nv:i32=0;
const RA:usize=memory.data(8*4),RB:usize=memory.data(8*4),RC:usize=memory.data(8*4),LA:usize=memory.data(4*4),ST:usize=memory.data(8*4);
@inline function ld(p:usize,i:i32):f64{return load<f64>(p+(<usize>i<<3));}
@inline function li(p:usize,i:i32):i32{return load<i32>(p+(<usize>i<<2));}
@inline function si(p:usize,i:i32,v:i32):void{store<i32>(p+(<usize>i<<2),v);}
function fo(id:i32):f64{return Read.present(0,id)?Read.field(0,id):0;}
const RETIRE:f64=1,SHOOT:f64=2;

// ---- verbs: [id, n, a..e] ----
function verbN(id:i32,n:i32,a:f64,b:f64,c:f64,d:f64,e:f64):void{
  if(nv>=MAXV)unreachable();
  const p=VB+<usize>(nv*7)*8;store<f64>(p,f64(id));store<f64>(p+8,f64(n));store<f64>(p+16,a);store<f64>(p+24,b);store<f64>(p+32,c);store<f64>(p+40,d);store<f64>(p+48,e);nv++;}

// ---- memory: the cycle, the motion, the lines and the riders ----
function set(slot:i32,v:f64):void{if(!isFinite<f64>(v))unreachable();setMem(slot,v);}
// HA18 (lane nal-fights-2): the columns the host never reads ride one word a rider (`w`: on, quiet, fx, group, slot,
// variant, steer, seq) and one a line (on, mode, dir, seq), so the brain folds into the weather module's frame. A packed
// name is `mul` times its code, the code below `size` (0: unbounded); a signed name's -1 is the top code.
const PACKED:i32=64;
const R_on:i32=64,R_quiet:i32=65,R_fx:i32=66,R_group:i32=67,R_slot:i32=68,R_variant:i32=69,R_steer:i32=70,R_seq:i32=71;
const G_on:i32=64,G_mode:i32=65,G_dir:i32=66,G_seq:i32=67;
const RP_MUL:usize=memory.data<f64>([1,2,4,16,64,512,4096,16384]),RP_SIZE:usize=memory.data<i32>([2,2,4,4,8,8,4,0]),RP_SIGN:usize=memory.data<i32>([0,0,0,1,0,0,1,0]);
const GP_MUL:usize=memory.data<f64>([1,2,4,16]),GP_SIZE:usize=memory.data<i32>([2,2,4,0]),GP_SIGN:usize=memory.data<i32>([0,0,1,0]);
function codeOf(word:f64,mul:f64,size:i32):f64{const q=Math.floor(word/mul);return size==0?q:q%f64(size);}
function unpack(word:f64,mul:f64,size:i32,signed:bool):f64{const c=codeOf(word,mul,size);return signed&&c==f64(size-1)?-1:c;}
function pack(word:f64,mul:f64,size:i32,signed:bool,v:f64):f64{
  const c=signed&&v==-1?f64(size-1):v;
  if(c!=Math.floor(c)||c<0||(size>0&&c>=f64(size))||(signed&&c==f64(size-1)&&v!=-1))unreachable();
  return word+(c-codeOf(word,mul,size))*mul;}
@inline function rs(k:i32,o:i32):i32{return R.R_BASE+k*R.R_STRIDE+o;}
function rg(k:i32,o:i32):f64{
  if(o<PACKED)return mem(rs(k,o));
  const i=o-PACKED;return unpack(mem(rs(k,R.R_w)),ld(RP_MUL,i),li(RP_SIZE,i),li(RP_SIGN,i)!=0);}
function rset(k:i32,o:i32,v:f64):void{
  if(o<PACKED){set(rs(k,o),v);return;}
  const i=o-PACKED;set(rs(k,R.R_w),pack(mem(rs(k,R.R_w)),ld(RP_MUL,i),li(RP_SIZE,i),li(RP_SIGN,i)!=0,v));}
@inline function gs(g:i32,o:i32):i32{return R.G_BASE+g*R.G_STRIDE+o;}
function gg(g:i32,o:i32):f64{
  if(o<PACKED)return mem(gs(g,o));
  const i=o-PACKED;return unpack(mem(gs(g,R.G_w)),ld(GP_MUL,i),li(GP_SIZE,i),li(GP_SIGN,i)!=0);}
function gset(g:i32,o:i32,v:f64):void{
  if(o<PACKED){set(gs(g,o),v);return;}
  const i=o-PACKED;set(gs(g,R.G_w),pack(mem(gs(g,R.G_w)),ld(GP_MUL,i),li(GP_SIZE,i),li(GP_SIGN,i)!=0,v));}
function addAlive(k:i32):f64{return fo(li(R.ADD_ALIVE,k));}
function addHidden(k:i32):f64{return fo(li(R.ADD_HIDDEN,k));}
function ax(k:i32):f64{return fo(li(R.ADD_X,k));}
function az(k:i32):f64{return fo(li(R.ADD_Z,k));}
/** The riders on, in spawn order (by `seq`, stable), into `buf`; their count. */
function riders(buf:usize):i32{
  let n=0;
  for(let k=0;k<R.RIDERS;k++){
    if(rg(k,R_on)!=1)continue;
    let j=n;const seq=rg(k,R_seq);
    while(j>0&&rg(li(buf,j-1),R_seq)>seq){si(buf,j,li(buf,j-1));j--;}
    si(buf,j,k);n++;}
  return n;}
function lines(buf:usize):i32{
  let n=0;
  for(let g=0;g<R.LINES;g++){
    if(gg(g,G_on)!=1)continue;
    let j=n;const seq=gg(g,G_seq);
    while(j>0&&gg(li(buf,j-1),G_seq)>seq){si(buf,j,li(buf,j-1));j--;}
    si(buf,j,g);n++;}
  return n;}
function living():i32{const n=riders(RC);let c=0;for(let i=0;i<n;i++)if(rg(li(RC,i),R.R_dead)!=1)c++;return c;}
/** Every rider of line `g` dead or hidden (a line with none is gone). */
function gone(g:i32):bool{
  const n=riders(RC);
  for(let i=0;i<n;i++){const k=li(RC,i);if(rg(k,R_group)==f64(g)&&rg(k,R.R_dead)!=1&&addHidden(k)!=1)return false;}
  return true;}
function nightOf(phase:f64):f64{
  if(!(phase>=0&&phase<31)||phase!=Math.floor(phase))return 0;
  return ((R.NIGHT_MASK>>i32(phase))&1)==1?1:0;}
/** V8's two-term Math.hypot (the old law's distance), so its bits. */
function hypot(a:f64,b:f64):f64{
  const sa=Math.abs(a),sb=Math.abs(b);let max=0.0;
  if(sa>max)max=sa;if(sb>max)max=sb;
  if(max==0)return 0;
  const na=Math.abs(a)/max,nb=Math.abs(b)/max;
  return Math.sqrt(na*na+nb*nb)*max;}

// ---- the projections' inputs and what they keep ----
let tHold:f64=0,tNight:f64=0,tPx:f64=0,tPy:f64=0,tPz:f64=0;
function tickIn():void{fr(0,Field.hold,tHold);fr(0,Field.night,tNight);fr(0,Field.px,tPx);fr(0,Field.py,tPy);fr(0,Field.pz,tPz);}
function lawIn(k:i32):void{
  fr(0,Field.dead,rg(k,R.R_dead));fr(0,Field.dying,rg(k,R.R_dying));fr(0,Field.fade,rg(k,R.R_fade));
  fr(0,Field.fadeTarget,rg(k,R.R_fadeTarget));fr(0,Field.quiet,rg(k,R_quiet));fr(0,Field.fireT,rg(k,R.R_fireT));}
function keepLaw(k:i32):void{
  if(wrote(Channel.dead))rset(k,R.R_dead,out(Channel.dead));
  if(wrote(Channel.dying))rset(k,R.R_dying,out(Channel.dying));
  if(wrote(Channel.fade))rset(k,R.R_fade,out(Channel.fade));
  if(wrote(Channel.fadeTarget))rset(k,R.R_fadeTarget,out(Channel.fadeTarget));
  if(wrote(Channel.quiet))rset(k,R_quiet,out(Channel.quiet));
  if(wrote(Channel.fireT))rset(k,R.R_fireT,out(Channel.fireT));}
function lineIn(g:i32):void{
  fr(0,Field.dir,gg(g,G_dir));fr(0,Field.mode,gg(g,G_mode));fr(0,Field.s,gg(g,R.G_s));fr(0,Field.t,gg(g,R.G_t));fr(0,Field.theta,gg(g,R.G_theta));}
function keepLine(g:i32):void{
  if(wrote(Channel.dir))gset(g,G_dir,out(Channel.dir));
  if(wrote(Channel.mode))gset(g,G_mode,out(Channel.mode));
  if(wrote(Channel.s))gset(g,R.G_s,out(Channel.s));
  if(wrote(Channel.t))gset(g,R.G_t,out(Channel.t));
  if(wrote(Channel.theta))gset(g,R.G_theta,out(Channel.theta));}
function cycleIn():void{fr(0,Field.respawn,mem(R.M_c_respawn));fr(0,Field.phase,mem(R.M_c_phase));fr(0,Field.kills,mem(R.M_kills));}
function keepCycle():void{
  if(wrote(Channel.respawn))set(R.M_c_respawn,out(Channel.respawn));
  if(wrote(Channel.phase))set(R.M_c_phase,out(Channel.phase));
  if(wrote(Channel.kills))set(R.M_kills,out(Channel.kills));}
@inline function said(id:i32):bool{return wrote(id)&&out(id)==1;}
@inline function or(id:i32,fallback:f64):f64{return wrote(id)?out(id):fallback;}

/** A rider stood at slot `k`: the rows' member, its `quiet`, its first retry's outputs (just called), then its own. */
function standRider(k:i32,quiet:f64,seq:f64,group:f64,slot:f64,variant:f64):void{
  for(let o=0;o<R.R_STRIDE;o++){
    let v=ld(R.MEMBER_I,o);
    const ch=li(R.RIDER_CH,o);if(ch>0&&wrote(ch))v=out(ch);
    rset(k,o,v);}
  rset(k,R_quiet,quiet);rset(k,R_on,1);rset(k,R_seq,seq);rset(k,R_group,group);rset(k,R_slot,slot);rset(k,R_steer,0);
  rset(k,R.R_tx,0);rset(k,R.R_tz,0);rset(k,R.R_v,0);rset(k,R.R_turn,0);rset(k,R_fx,0);rset(k,R_variant,variant);}
function maxRiderSeq():f64{let s=0.0;for(let k=0;k<R.RIDERS;k++)s=Math.max(s,rg(k,R_seq));return s;}

/** A new line: its start, each rider stood with its first retry (the old `spawnLine`); the riders stood go to ST. */
function line(px:f64,pz:f64,size:i32,captain:bool):i32{
  let free=-1;
  for(let g=0;g<R.LINES&&free<0;g++){
    if(gg(g,G_on)!=0)continue;
    let used=false;for(let k=0;k<R.RIDERS;k++)if(rg(k,R_on)==1&&rg(k,R_group)==f64(g))used=true;
    if(!used)free=g;}
  if(free<0)unreachable();
  clearFrame(1);R.in_params();fr(0,Field.at,-1);fr(0,Field.px,px);fr(0,Field.pz,pz);
  project(R.SIG_start,0,0);
  gset(free,G_dir,or(Channel.dir,R.GROUP_dir));gset(free,G_mode,or(Channel.mode,R.GROUP_mode));
  gset(free,R.G_s,or(Channel.s,R.GROUP_s));gset(free,R.G_t,or(Channel.t,R.GROUP_t));gset(free,R.G_theta,or(Channel.theta,R.GROUP_theta));
  gset(free,G_on,1);
  let lseq=0.0;for(let g=0;g<R.LINES;g++)lseq=Math.max(lseq,gg(g,G_seq));
  gset(free,G_seq,lseq+1);
  let seq=maxRiderSeq(),n=0;
  for(let slot=0;slot<size;slot++){
    let k=-1;
    for(let at=0;at<R.RIDERS&&k<0;at++)if(rg(at,R_on)==0&&rg(at,R_fx)!=RETIRE)k=at;
    if(k<0)unreachable();
    clearFrame(1);fr(0,Field.first,1);project(R.SIG_retry,0,0);
    seq+=1;
    standRider(k,0,seq,f64(free),f64(slot),slot==0&&captain?1:0);
    // stood this step: said by an `add`, flagged by `steer` -1 until then
    rset(k,R_steer,-1);
    si(ST,n,k);n++;}
  return n;}

/** Where a line's rider stands (the `slot` projection): its add verb. */
function addAt(k:i32):void{
  const g=i32(rg(k,R_group));
  clearFrame(1);R.in_params();lineIn(g);fr(0,Field.slot,rg(k,R_slot));
  project(R.SIG_slot,0,0);
  verbN(R.V_add,4,rg(k,R_variant),or(Channel.x,0),or(Channel.z,0),or(Channel.yaw,0),0);}

// ---- one step of the old law, then the host's ordered effects as flags (`fx`) ----
function step():void{
  for(let k=0;k<R.RIDERS;k++){rset(k,R_fx,0);if(rg(k,R_steer)==-1)rset(k,R_steer,0);}
  const px=fo(F.playerX),py=fo(F.playerY),pz=fo(F.playerZ),dt=fo(F.dt);
  tHold=mem(R.M_hold);tNight=nightOf(fo(F.dayPhase));tPx=px;tPy=py;tPz=pz;
  // the cycle's step: at most one each 100 ms
  const elapsed=mem(R.M_c_elapsed)+dt;
  let stepDt=0.0,spawn=false,dissolve=false;
  if(elapsed+1e-9<0.1)set(R.M_c_elapsed,elapsed);
  else{
    clearFrame(1);cycleIn();tickIn();fr(0,Field.living,f64(living()));fr(0,Field.dt,elapsed);
    project(R.SIG_cycle,0,0);
    spawn=said(Channel.spawn);dissolve=said(Channel.dissolve);
    keepCycle();
    set(R.M_c_elapsed,0);stepDt=elapsed;}
  if(stepDt>0){
    if(dissolve){const n=riders(RA);for(let i=0;i<n;i++){const k=li(RA,i);clearFrame(1);lawIn(k);project(R.SIG_dissolve,0,0);keepLaw(k);}}
    const nl=lines(LA);
    for(let i=0;i<nl;i++){
      const g=li(LA,i),n=riders(RA);let m=0,lead=-1;
      for(let j=0;j<n;j++){const k=li(RA,j);if(rg(k,R_group)!=f64(g))continue;si(RB,m,k);m++;if(lead<0&&rg(k,R.R_dead)!=1)lead=k;}
      if(lead<0)continue;
      clearFrame(1);R.in_params();lineIn(g);tickIn();fr(0,Field.dt,stepDt);fr(0,Field.ax,ax(lead));fr(0,Field.az,az(lead));
      project(R.SIG_group,0,0);keepLine(g);
      for(let j=0;j<m;j++){
        const k=li(RB,j);if(rg(k,R.R_dead)==1)continue;
        clearFrame(1);R.in_params();lineIn(g);tickIn();fr(0,Field.slot,rg(k,R_slot));fr(0,Field.ax,ax(k));fr(0,Field.az,az(k));
        project(R.SIG_target,0,0);
        rset(k,R.R_tx,or(Channel.x,ax(k)));rset(k,R.R_tz,or(Channel.z,az(k)));
        rset(k,R.R_v,or(Channel.speed,0));rset(k,R.R_turn,or(Channel.turn,0));rset(k,R_steer,1);}}
    let killed=0;
    const nr=riders(RA);
    for(let i=0;i<nr;i++){
      const k=li(RA,i);
      clearFrame(1);lawIn(k);fr(0,Field.dt,stepDt);fr(0,Field.alive,addAlive(k));
      project(R.SIG_member,0,0);
      const retire=said(Channel.retire);
      keepLaw(k);if(said(Channel.killed))killed++;
      const g=rg(k,R_group),engaged:f64=g<0||gg(i32(g),G_mode)==1?1:0;
      clearFrame(1);lawIn(k);fr(0,Field.dt,stepDt);fr(0,Field.hidden,addHidden(k));fr(0,Field.distance,hypot(px-ax(k),pz-az(k)));fr(0,Field.engaged,engaged);
      project(R.SIG_fire,0,0);
      const shoot=said(Channel.shoot);
      keepLaw(k);
      if(shoot){clearFrame(1);lawIn(k);fr(0,Field.first,0);project(R.SIG_retry,0,0);keepLaw(k);}
      rset(k,R_fx,retire?RETIRE:shoot?SHOOT:0);}
    const nl2=lines(LA);let empty=0.0;
    for(let i=0;i<nl2;i++)if(gone(li(LA,i))){empty=1;break;}
    clearFrame(1);cycleIn();tickIn();fr(0,Field.living,f64(living()));fr(0,Field.killed,f64(killed));fr(0,Field.empty,empty);
    project(R.SIG_empty,0,0);keepCycle();
    const nl3=lines(LA);
    for(let i=nl3-1;i>=0;i--){const g=li(LA,i);if(gone(g))gset(g,G_on,0);}
    clearFrame(1);R.in_motion();
    fr(0,Field.x,mem(R.M_m_x));fr(0,Field.z,mem(R.M_m_z));fr(0,Field.vx,mem(R.M_m_vx));fr(0,Field.vz,mem(R.M_m_vz));fr(0,Field.first,mem(R.M_m_first));
    fr(0,Field.dt,stepDt);fr(0,Field.px,px);fr(0,Field.pz,pz);
    project(R.SIG_motion,0,0);
    if(wrote(Channel.x))set(R.M_m_x,out(Channel.x));if(wrote(Channel.z))set(R.M_m_z,out(Channel.z));
    if(wrote(Channel.vx))set(R.M_m_vx,out(Channel.vx));if(wrote(Channel.vz))set(R.M_m_vz,out(Channel.vz));
    if(wrote(Channel.first))set(R.M_m_first,out(Channel.first));
    // a rider retiring this step leaves the roster now (its verb comes after the new line's, as the old host's did)
    for(let k=0;k<R.RIDERS;k++)if(rg(k,R_fx)==RETIRE)rset(k,R_on,0);}
  if(spawn)line(px,pz,R.COUNT,false);}

/** The step's verbs, in the old host's order: every rider's marks, the new line's riders, then the effects in reverse. */
function ordered():void{
  const n=riders(RA),plx=fo(F.playerX),plz=fo(F.playerZ);
  // the old (not stood this step) and the retiring (they hold their slot until their verb), by seq; then the fresh
  let m=0,f=0;
  for(let i=0;i<n;i++){const k=li(RA,i);if(rg(k,R_steer)!=-1){si(RB,m,k);m++;}}
  for(let k=0;k<R.RIDERS;k++)if(rg(k,R_fx)==RETIRE){si(RB,m,k);m++;}
  for(let i=1;i<m;i++){const k=li(RB,i),seq=rg(k,R_seq);let j=i;while(j>0&&rg(li(RB,j-1),R_seq)>seq){si(RB,j,li(RB,j-1));j--;}si(RB,j,k);}
  for(let i=0;i<n;i++){const k=li(RA,i);if(rg(k,R_steer)==-1){si(RC,f,k);f++;}}
  for(let i=0;i<m;i++){
    const k=li(RB,i);
    verbN(R.V_addMark,3,f64(k),0,plx,0,0);verbN(R.V_addMark,3,f64(k),1,plz,0,0);
    if(rg(k,R_group)>=0&&rg(k,R_steer)==1)for(let s=0;s<R.STEERS;s++)verbN(R.V_addMark,3,f64(k),f64(2+s),rg(k,li(R.STEER_R,s)),0,0);}
  for(let i=0;i<f;i++)addAt(li(RC,i));
  for(let i=m+f-1;i>=0;i--){
    const k=i<m?li(RB,i):li(RC,i-m),fx=rg(k,R_fx);
    if(fx==RETIRE){verbN(R.V_retire,1,f64(k),0,0,0,0);continue;}
    if(rg(k,R.R_dying)>0)verbN(R.V_seatView,2,1,f64(k),0,0,0);
    if(rg(k,R.R_dead)==1||addHidden(k)==1)continue;
    if(fx==SHOOT)verbN(R.V_loose,1,f64(k),0,0,0,0);}}

// ---- the host's asks (other fights borrow riders): one rider alone, a line, or a rider dissolved ----
function ask():void{
  const kind=fo(F.arg),flag=fo(F.flag);
  // an ask comes between steps: the last step's retired riders are gone, their slots free
  for(let k=0;k<R.RIDERS;k++)if(rg(k,R_fx)==RETIRE)rset(k,R_fx,0);
  if(kind==1){
    let k=-1;for(let at=0;at<R.RIDERS&&k<0;at++)if(rg(at,R_on)==0)k=at;
    if(k<0)unreachable();
    const bits=i32(flag),quiet:f64=(bits&8)!=0?1:0,variant=f64(bits&7);
    clearFrame(1);fr(0,Field.first,1);project(R.SIG_retry,0,0);
    standRider(k,quiet,maxRiderSeq()+1,-1,0,variant);
    verbN(R.V_add,5,variant,fo(F.hitX),fo(F.hitZ),fo(F.hitY),quiet);
  }else if(kind==2){
    const n=line(fo(F.playerX),fo(F.playerZ),flag>0?i32(flag):R.COUNT,fo(F.hitY)==1);
    for(let i=0;i<n;i++){const k=li(ST,i);addAt(k);rset(k,R_steer,0);}
  }else if(kind==3){
    if(flag>=0&&flag<f64(R.RIDERS)&&flag==Math.floor(flag)&&rg(i32(flag),R_on)==1){
      const k=i32(flag);clearFrame(1);lawIn(k);project(R.SIG_dissolve,0,0);keepLaw(k);}
  }else unreachable();}

/** An arrow's aim from the add's seat (`hit`) at the target, leading it by the motion's velocity. */
function shot():void{
  clearFrame(1);
  fr(0,Field.x,fo(F.hitX));fr(0,Field.y,fo(F.hitY));fr(0,Field.z,fo(F.hitZ));
  fr(0,Field.px,fo(F.playerX));fr(0,Field.py,fo(F.playerY));fr(0,Field.pz,fo(F.playerZ));
  fr(0,Field.vx,mem(R.M_m_vx));fr(0,Field.vz,mem(R.M_m_vz));
  project(R.SIG_aim,0,0);
  verbN(R.V_aim,3,or(Channel.dx,0),or(Channel.dy,0),or(Channel.dz,0),0,0);}

@inline function cost(k:i32):i32{return 1+i32(load<f64>(VB+<usize>(k*7)*8+8));}
function writeVerb(slot:i32,k:i32):void{
  const p=VB+<usize>(k*7)*8,n=i32(load<f64>(p+8));
  Do.channel(li(R.VERB_C,slot*6),load<f64>(p));
  for(let a=0;a<n;a++)Do.channel(li(R.VERB_C,slot*6+1+a),load<f64>(p+16+<usize>a*8));}

export function onSignal(signal:i32,value:f64,source:i32):void{
  if(signal!=E.presence&&signal!=E.shot&&signal!=E.ask)return;
  for(let s=0;s<R.MEMORY;s++){const x=Read.present(0,li(R.MEM_F,s))?Read.field(0,li(R.MEM_F,s)):ld(R.MEM_I,s);setMem(s,x);store<f64>(WAS+(<usize>s<<3),x);}
  nv=0;
  let from=0;
  if(signal==E.shot)shot();
  else if(signal==E.ask)ask();
  else{const stage=i32(fo(F.stage));if(stage==0)step();else from=stage-1;ordered();}
  // the call's memory that moved, then as many verbs as its outputs and verb slots hold; `again` asks for the rest
  let used=0;
  for(let s=0;s<R.MEMORY;s++)if(reinterpret<u64>(mem(s))!=reinterpret<u64>(load<f64>(WAS+(<usize>s<<3)))){Do.channel(li(R.MEM_C,s),mem(s));used++;}
  let slot=0,k=from;
  while(k<nv){
    const c=cost(k),last=k==nv-1;
    if(last?(slot<R.VERBS&&used+c<=R.OUT_CAP):(slot<R.VERBS-1&&used+c+2<=R.OUT_CAP)){writeVerb(slot,k);slot++;used+=c;k++;}
    else break;}
  if(k<nv){
    if(signal!=E.presence)unreachable();
    Do.channel(li(R.VERB_C,slot*6),f64(R.V_again));Do.channel(li(R.VERB_C,slot*6+1),f64(k+1));}}
