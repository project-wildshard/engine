// DEV-SPEED DS9 (J222): the queue's pre-push runs static checks, the related
// Vitest files and the declared native files; hosted Linux CI runs the full
// suite, browser files, timing files and every file over the local budget.
import {execFileSync} from 'node:child_process';
import {appendFileSync,mkdirSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname,resolve} from 'node:path';
import {readWeights} from './test-timings.mjs';
import {CI_SERIAL_TESTS,CPU_EXCLUSIVE_TESTS} from './vitest-ci-files.ts';

/** Q54: a related file over this many seconds alone runs on hosted CI only. */
export const LOCAL_FILE_SECONDS=20;
/** Vitest files that drive a real browser. Playwright e2e is already hosted-only. */
export const BROWSER_TESTS=Object.freeze(/** @type {string[]} */(['test/chromium-memory-browser.test.ts','test/headless-combat.test.ts','test/memory-calibration-page.test.ts','test/javelin-flight.test.ts',
 'test/projectile-law.test.ts','test/staging-smoke-recovery.test.ts','src/test/agent-browser-marker.test.mjs','src/test/browser-prod-guard.test.mjs','src/test/.kit/chrome-keychain.test.mjs','src/test/parity/browser-escape.test.mjs',
 'test/touch-holds-webkit.test.ts','test/voice-tip-talk-phone.test.ts','test/script-trace-replay.test.ts']));
/** Wall-clock proofs that hold the whole CPU budget (vitest-ci-files.ts). */
export const TIMING_TESTS=Object.freeze(/** @type {string[]} */([...CPU_EXCLUSIVE_TESTS]));
/** The repo's declared native (Rust/Python/C child) integration files. */
export const NATIVE_TESTS=Object.freeze(/** @type {string[]} */([...CI_SERIAL_TESTS]));

/** Branch names a plan worktree pushes (J240): hosted branch CI gates its landing. */
export const PLAN_REF=/^refs\/heads\/plan\/[a-z0-9][a-z0-9._-]*$/u;

/** The pushed (non-deleting) remote refs of a pre-push ref list.
 * @param {string|undefined} refs */
export function pushedRefs(refs){
 return (refs??'').trim().split('\n').filter(Boolean).map(line=>line.trim().split(/\s+/u))
  .filter(([,local])=>!/^0+$/u.test(local??'')).map(([,local,remote,base])=>({local:local??'',remote:remote??'',base:base??''}));
}

/** BUILD-MAX EV2 (J288, meta WORKTREE-LAND WL13): the switch. true: a hand push of main (J290's mode 1, from the
 * canonical checkout) runs the split gate, like a plan branch; main's own hosted `ci` runs the full suite, browser
 * and timing files, main-watch reports its verdict, and a red is fixed forward at once (J249). false: a main push
 * runs the complete local gate again. Turning it off is this one line. */
export const MAIN_PUSH_SPLIT=true;
export const MAIN_REF='refs/heads/main';

/** True when the push updates main. @param {string|undefined} refs */
export function mainPushed(refs){return pushedRefs(refs).some(row=>row.remote===MAIN_REF);}

/** The split is for a `plan/*` branch push (J240: its branch CI must be
 * green before land fast-forwards main) and, with MAIN_PUSH_SPLIT, for a
 * main push (EV2). Land's own main push has its own lane (WS_LAND_MAIN_PUSH,
 * LS3). A tag, a release, any other branch and hosted CI itself keep the
 * complete local gate.
 * @param {NodeJS.ProcessEnv} env @param {string|undefined} refs @param {boolean} [mainSplit] */
export function splitRequested(env,refs=env.WS_PUSH_REFS,mainSplit=MAIN_PUSH_SPLIT){
 if(env.CI||env.GITHUB_ACTIONS)return false;
 // No refs (a release check) or any tag/other branch keeps the complete gate.
 const pushed=pushedRefs(refs);
 if(pushed.length===0)return false;
 return pushed.every(row=>PLAN_REF.test(row.remote)||(mainSplit&&row.remote===MAIN_REF));
}

/** J422 `push` is land's only mode (FS23 deleted J400's `local`): the ordinary split gate runs and land, not the hook,
 * starts main-watch. Land's own main push, or null for every
 * other push, which keeps its normal gate. The marker is `WS_LAND_MAIN_PUSH=push:<sha>` and binds the one SHA
 * land pushes: a push of anything else, of any ref but main, or on hosted CI never qualifies (J206 review).
 * @param {NodeJS.ProcessEnv} env @param {string|undefined} refs @returns {'push'|null} */
export function landMainMode(env,refs){
 const marker=/^push:([a-f0-9]{40})$/u.exec(env.WS_LAND_MAIN_PUSH??'');
 if(env.CI||env.GITHUB_ACTIONS||marker===null)return null;
 const pushed=pushedRefs(refs),[,sha]=marker;
 return pushed.length===1&&pushed.every(row=>row.remote==='refs/heads/main'&&row.local===sha)?'push':null;
}

/** A first push of a plan branch has no remote tip. Select against the
 * branch's merge-base with origin/main instead of the whole tree; unknown
 * history keeps the zero base, which selects the conservative full mode.
 * @param {string|undefined} refs @param {string} [cwd] */
export function planBaseRefs(refs,cwd=process.cwd()){
 if(refs===undefined)return refs;
 return refs.split('\n').map(line=>{
  const fields=line.trim().split(/\s+/u);
  if(fields.length!==4||!PLAN_REF.test(fields[2]??'')||!/^0+$/u.test(fields[3]??'')||/^0+$/u.test(fields[1]??''))return line;
  try{
   const base=execFileSync('git',['merge-base',fields[1]??'','refs/remotes/origin/main'],{cwd,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
   return /^[a-f0-9]{40}$/u.test(base)?[fields[0],fields[1],fields[2],base].join(' '):line;
  }catch{return line;}
 }).join('\n');
}

/** Why a file runs on hosted CI only, or null when it stays local.
 * @param {string} file @param {Record<string,number>} seconds */
export function hostedOnlyReason(file,seconds){
 if(BROWSER_TESTS.includes(file))return 'browser';
 if(TIMING_TESTS.includes(file))return 'timing';
 const measured=seconds[file];
 if(measured!==undefined&&measured>LOCAL_FILE_SECONDS)return `over ${LOCAL_FILE_SECONDS} s (${measured.toFixed(1)} s)`;
 return null;
}

/** The local Vitest files for a split gate. Seconds come from main's last measured
 * run (src/scripts/test-timings.mjs, LS2); an unmeasured file stays local.
 * A full selection keeps the declared native files and every test the changed modules did select (meta QA 11-26
 * row 87: a full fallback once ran none of them, and engine 0c3e3df8c's two broken fakes reached main).
 * @param {{mode:'full'|'related'|'docs',tests?:string[]}} selection
 * @param {Record<string,number>} [seconds] */
export function splitLocalTests(selection,seconds=readWeights('full')){
 const candidates=selection.mode==='related'?selection.tests??[]:selection.mode==='full'?[...NATIVE_TESTS,...selection.tests??[]]:[];
 /** @type {string[]} */const local=[];/** @type {{file:string,reason:string}[]} */const hosted=[];
 for(const file of [...new Set(candidates)].sort()){
  const reason=hostedOnlyReason(file,seconds);
  if(reason===null)local.push(file);else hosted.push({file,reason});
 }
 return {local:local.sort(),hosted};
}

/** Q54: every file sent to hosted CI for being slow is logged for VITEST-BENCH.
 * @param {{file:string,reason:string}[]} hosted @param {{sha:string,lane?:string}} context
 * @param {string} [file] */
export function logHostedOnly(hosted,context,file=resolve(homedir(),'.cache/wildshard/vitest-bench/hosted-only.log')){
 const slow=hosted.filter(row=>row.reason.startsWith('over '));
 if(slow.length===0)return;
 try{
  mkdirSync(dirname(file),{recursive:true});
  appendFileSync(file,slow.map(row=>`${JSON.stringify({at:new Date().toISOString(),sha:context.sha,lane:context.lane??null,file:row.file,reason:row.reason})}\n`).join(''));
 }catch(error){console.error(`  !! hosted-only log unavailable: ${error instanceof Error?error.message:String(error)}`);}
}
