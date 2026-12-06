// WASM-HOST H13: the TE-ENG1 boss-tell guests on ABI v2, replacing the raw v1 and v0 builds. The decision is a rows-only
// boss: start raises the tell, shuts the guard, slams the player and sets a timer; the first timer drops
// the tell, opens the core, sets the declared guard and a second timer; the second shuts the core and the guard. The scene
// is the same empty numeric lane script.
import { decisionGuest } from '../decisionHarness';
import { numericGuest } from '../sdk-built/scriptGuests';

/** The boss decision with its declared guard (`melee` 2, `open` 0), built for an abi '2.0' row. */
export function bossTellDecision(guard: 'melee' | 'open'): Promise<Uint8Array> {
  const value = guard === 'melee' ? 2 : 0;
  return decisionGuest(`const step=state(0);let timer=false;
for(let i=0;i<events();i++)if(ev(i,0)==3)timer=true;
if(step==0){emit(4,0,110,1,0);emit(15,0,4,1,0);emit(2,1,1,2147483647,0);emit(8,0,1,1.2,0);setState(0,1);return;}
if(!timer)return;
if(step==1){emit(4,0,110,0,0);emit(4,0,111,1,0);emit(15,0,4,${value},0);emit(8,0,1,1.5,0);setState(0,2);return;}
if(step==2){emit(4,0,111,0,0);emit(15,0,4,1,0);setState(0,3);}`);
}
/** The scene's empty lane script. */
export function bossTellScene(): Promise<Uint8Array> {
  return numericGuest('scene', { 'scene.ts': "import * as n from './sdk/as/wsNumeric';\nexport function onTick(): void { n.state(0); }" });
}
