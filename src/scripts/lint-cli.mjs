import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {lintEnvironment} from './lint-tools.mjs';

const root=resolve(import.meta.dirname,'..', '..');
// test-caps (2026-12-13): a bare lint used every core (oxlint threads, and tsgolint's Go runtime, which oxlint does not
// pass --threads to). Default both to 4; the push gate's own --threads and GOMAXPROCS win.
const args=process.argv.slice(2);
const threads=args.some(arg=>arg==='--threads'||arg.startsWith('--threads='))?[]:['--threads=4'];
const environment=lintEnvironment(root);
const result=spawnSync(process.execPath,[resolve(root,'node_modules/oxlint/bin/oxlint'),...threads,...args],{
  stdio:'inherit',env:{...environment,GOMAXPROCS:environment.GOMAXPROCS??'4'},
});
if(result.error!==undefined)console.error(result.error.message);
process.exitCode=result.status??1;
