import {expect,test} from 'vitest';
import {Rng} from '@wildshard/format/seededRng';
import {SCRIPT_V2_REVISIONS} from '@wildshard/format/scriptAdmissionV2';
import {parseReturnProjectionV2} from '@wildshard/format/returnProjectionV2';
import {ReturnProgram} from '../src/shared/game/population/returnProgram';
import {Scope} from '../src/shared/engine/app/scope';
import {portableMath} from '../src/shared/engine/core/portableMath';
import type {SimHost} from '@wildshard/engine/sim';
import {pinnedReturnProjection} from './fixtures/sdk-built/scriptGuests';

// HOST-AUDIT HA18: a brain written in AssemblyScript runs the King's law only if its Math rounds as the sim's does.
// The sim runs on portableMath (installed on every realm that steps it); a guest's Math is the AssemblyScript library's.
// This twin feeds both the same inputs (the King's angles, distances and hypot arguments) and wants the same bits.
// AssemblyScript's sqrt matches; its sin, cos, atan2 and hypot round differently (an ulp, often). The `portable*`
// functions below are portableMath.ts's sin, cos (Cody-Waite reduction, fdlibm kernels), atan2 and hypot2 line for line,
// and match bit for bit. Beyond 2^28 radians both defer to their own native sin and cos, which may differ: a brain never
// turns that far. Math.round is spelled out (JS rounds halves up); the reduced parts are module globals.
const registry=(values:readonly string[])=>new Map(values.map((name,index)=>[name,index+1] as const));
const FIELDS=['x','y'],CHANNELS=['atan2','cos','hypot','sin','sqrt'],SIGNALS=['run'];
export const PORTABLE_AS=`function portableAtan(x:f64):f64{
    if(!isFinite(x)||x==0)return Math.atan(x);
    const neg=x<0,a=neg?-x:x;let t:f64=0,base:f64=0;
    if(a>1){t=1/a;base=Math.PI/2;}else t=a;
    for(let i=0;i<3;i++)t/=1+Math.sqrt(1+t*t);
    const t2=t*t;let term=t,sum:f64=0;
    for(let i=1;i<=27;i+=2){sum+=(((i-1)/2)%2==0?term:-term)/f64(i);term*=t2;}
    const small=8*sum,r=base==0?small:(base-small)+6.123233995736766e-17;
    return neg?-r:r;}
  function portableAtan2(y:f64,x:f64):f64{
    if(!isFinite(x)||!isFinite(y)||x==0||y==0)return Math.atan2(y,x);
    if(x>0)return portableAtan(y/x);
    const r=portableAtan(y/x);
    return y>=0?(r+3.14159265358979311600e+00)+1.2246467991473532e-16:(r-3.14159265358979311600e+00)-1.2246467991473532e-16;}
  function portableHypot(a:f64,b:f64):f64{
    const sa=Math.abs(a),sb=Math.abs(b);
    if(sa==Infinity||sb==Infinity)return Infinity;
    if(isNaN(sa)||isNaN(sb))return NaN;
    const max=Math.max(sa,sb);if(max==0)return 0;
    const na=sa/max,nb=sb/max;return Math.sqrt(na*na+nb*nb)*max;}
  function portableKSin(x:f64,y:f64):f64{
    const z=x*x,v=z*x;
    const r=8.33333333332248946124e-03+z*(-1.98412698298579493134e-04+z*(2.75573137070700676789e-06+z*(-2.50507602534068634195e-08+z*1.58969099521155010221e-10)));
    return x-((z*(0.5*y-v*r)-y)-v*-1.66666666666666324348e-01);}
  function portableKCos(x:f64,y:f64):f64{
    const z=x*x;
    const r=z*(4.16666666666666019037e-02+z*(-1.38888888888741095749e-03+z*(2.48015872894767294178e-05+z*(-2.75573143513906633035e-07+z*(2.08757232129817482790e-09+z*-1.13596475577881948265e-11)))));
    const hz=0.5*z,w=1-hz;
    return w+(((1-w)-hz)+(z*r-x*y));}
  let portableHi:f64=0,portableLo:f64=0;
  function portableReduced(x:f64):i32{
    const v=x*6.36619772367581382433e-01,c=Math.ceil(v),n=c-0.5<=v?c:c-1;
    const r0=x-n*1.57079632673412561417e+00,w0=n*6.07710050650619224932e-11,y0=r0-w0;
    if(Math.abs(n)<32){portableHi=y0;portableLo=(r0-y0)-w0;return i32(n);}
    const w=n*6.07710050630396597660e-11,r=r0-w,w2=n*2.02226624879595063154e-21-((r0-r)-w),y=r-w2;
    portableHi=y;portableLo=(r-y)-w2;return i32(n);}
  function portableSin(x:f64):f64{
    if(!isFinite(x)||x==0||Math.abs(x)>=268435456)return Math.sin(x);
    if(Math.abs(x)<=Math.PI/4)return portableKSin(x,0);
    const q=((portableReduced(x)%4)+4)%4;
    return q==0?portableKSin(portableHi,portableLo):q==1?portableKCos(portableHi,portableLo):q==2?-portableKSin(portableHi,portableLo):-portableKCos(portableHi,portableLo);}
  function portableCos(x:f64):f64{
    if(!isFinite(x)||Math.abs(x)>=268435456)return Math.cos(x);
    if(Math.abs(x)<=Math.PI/4)return portableKCos(x,0);
    const q=((portableReduced(x)%4)+4)%4;
    return q==0?portableKCos(portableHi,portableLo):q==1?-portableKSin(portableHi,portableLo):q==2?-portableKCos(portableHi,portableLo):portableKSin(portableHi,portableLo);}`;
const source=`import {Read,Do,Field,Channel,Signal} from './generated/mathTwin';
  ${PORTABLE_AS}
  export function onSignal(signal:i32,value:f64,source:i32):void{
    const x=Read.field(0,Field.x),y=Read.field(0,Field.y);
    Do.channel(Channel.sin,portableSin(x));Do.channel(Channel.cos,portableCos(x));Do.channel(Channel.atan2,portableAtan2(x,y));
    Do.channel(Channel.hypot,portableHypot(x,y));Do.channel(Channel.sqrt,Math.sqrt(x*x+y*y));}`;
const built=await pinnedReturnProjection({id:'mathTwin',abi:'2.0',side:'sim',module:`blobs/wasm/${'0'.repeat(64)}.wasm`,source:'behaviour/twin.as',
  binding:{shard:true},pages:1,onFail:'hold',on:['signal'],tick:null,reads:['field'],commands:['channel'],
  fields:{x:'x',y:'y'},signals:{run:'run'},channels:{atan2:'atan2',cos:'cos',hypot:'hypot',sin:'sin',sqrt:'sqrt'},stateVersion:1,state:[],params:{}},
  {fields:registry(FIELDS),signals:registry(SIGNALS),channels:registry(CHANNELS)},new Map([['behaviour/twin.as',source]]),{asLineCeiling:80});
const candidate=parseReturnProjectionV2({...(built.candidate as object),bytes:''}),hash=candidate.artifact.hash;

function misses(names:readonly string[]):string[] {
  const scope=new Scope('math-twin'),out:string[]=[];
  try {
    ReturnProgram.lendModules(scope,new Map([[hash,built.binary]]),[{id:'twin.projection',module:`blobs/wasm/${hash}.wasm`,side:'sim',abi:2,lane:'project',
      pages:1,ioBytes:candidate.artifact.ioBytes,compilerRevision:SCRIPT_V2_REVISIONS.compiler,admissionRevision:SCRIPT_V2_REVISIONS.admission}]);
    const program=ReturnProgram.native({scope,groundHeightAt:()=>0} as unknown as SimHost,{script:{...(built.script as object),module:`blobs/wasm/${hash}.wasm`},bytes:'',v2:candidate});
    const draw=new Rng(5);
    for(let i=0;i<4000;i++){
      // angles to a few turns, arena offsets to tens of metres, and the near-zero steps a body takes in one tick
      const scale=i%4===0?0.01:i%4===1?Math.PI*4:i%4===2?60:2;
      const x=(draw.next()*2-1)*scale,y=(draw.next()*2-1)*scale;
      const got=program.project('run',{x,y});
      const want:Record<string,number>={sin:portableMath.sin(x),cos:portableMath.cos(x),atan2:portableMath.atan2(x,y),hypot:portableMath.hypot(x,y),sqrt:Math.sqrt(x*x+y*y)};
      for(const name of names)if(!Object.is(got[name],want[name])&&out.length<12)out.push(`${name}(${x},${y}) guest ${got[name]} sim ${want[name]}`);
    }
  } finally { scope.dispose(); }
  return out;
}

test('HA18: a brain\'s portable sin, cos, atan2 and hypot round as the sim\'s do',()=>{
  expect(misses(['sin','cos','atan2','hypot','sqrt'])).toEqual([]);
});
