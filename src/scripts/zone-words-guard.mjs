#!/usr/bin/env node
// Zone-words guard (meta HOST-AUDIT HA3, the rule in AGENTS.md "Zone-generic code"): engine source names no zone, code
// or comments. Counts zone names (a pinned zone's slug or display name: one word, or two words in a row) in the engine's
// own source, comments included, split on camelCase, kebab and snake so `fooPineBar` and `nine-dragon` count and `spine`
// does not. Scope: src/client, src/shared, src/server and src/cook, without tests and generated files (a test names
// the pin it loads; that is a fixture, not engine code).
// The baseline (src/scripts/zone-words-guard.baseline.json) holds today's files and their counts while HA3's sweep, HA4,
// HA5 and the G rows remove them. It may only shrink: a new file, or a listed file with more than its count, fails; a
// smaller count passes and asks for `--prune`, which writes the lower counts. HA3's done-when is an empty baseline.
import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

const ROOT=execFileSync('git',['rev-parse','--show-toplevel'],{cwd:import.meta.dirname,encoding:'utf8'}).trim();
const BASELINE_FILE=join(import.meta.dirname,'zone-words-guard.baseline.json');
const SCOPE=['src/client/','src/shared/','src/server/','src/cook/'];
const CODE=/\.(?:[cm]?[jt]sx?|mts)$/u;
const SKIP=/(?:\.test\.|\.proof\.|\.generated\.|\/generated\/|\.d\.m?ts$)/u;
/** A zone's one-word names. */
const SINGLE=new Set(['driftwood','pine','nalati','sunscar','glowfen','brasscap','mossgate','cratefall','ninedragon','farreach','skyreach','mirrorsalt']);
/** A zone's two-word names, as their two words in a row. */
const PAIRS=[['nine','dragon'],['far','reach'],['sky','reach'],['mirror','salt'],['signal','dunes']];

/** The words of a text: camelCase, kebab, snake and spaces split, lower-cased. @param {string} text */
function words(text){return text.replace(/([a-z0-9])([A-Z])/gu,'$1 $2').toLowerCase().split(/[^a-z0-9]+/u).filter(Boolean);}

/** How many zone names a text carries. @param {string} text */
export function zoneWordCount(text){
  const list=words(text);let count=0;
  for(let at=0;at<list.length;at++){
    if(SINGLE.has(list[at]??'')){count++;continue;}
    if(PAIRS.some(([a,b])=>list[at]===a&&list[at+1]===b)){count++;at++;}
  }
  return count;
}

/** Every engine source file in scope that names a zone, with its count. @param {{ paths: string[], read: (path: string) => string }} input */
export function zoneWordOffenders({paths,read}){
  /** @type {Record<string, number>} */
  const found={};
  for(const path of [...paths].sort()){
    if(!SCOPE.some(prefix=>path.startsWith(prefix))||!CODE.test(path)||SKIP.test(path))continue;
    let text;
    try{text=read(path);}catch{continue;}
    const count=zoneWordCount(text);
    if(count>0)found[path]=count;
  }
  return found;
}

/** Compare with the shrink-only baseline. @param {Record<string, number>} found @param {Record<string, number>} baseline */
export function judge(found,baseline){
  const added=Object.keys(found).filter(path=>(found[path]??0)>(baseline[path]??0)).map(path=>`${path} (${found[path]}, baseline ${baseline[path]??0})`);
  const shrunk=Object.keys(baseline).filter(path=>(found[path]??0)<(baseline[path]??0));
  return {added,shrunk};
}

if(import.meta.url===`file://${process.argv[1]}`){
  const paths=execFileSync('git',['ls-files','--',...SCOPE],{cwd:ROOT,encoding:'utf8'}).split('\n').filter(Boolean);
  const found=zoneWordOffenders({paths,read:path=>readFileSync(join(ROOT,path),'utf8')});
  const total=Object.values(found).reduce((sum,count)=>sum+count,0);
  /** @type {Record<string, number>} */
  const baseline=existsSync(BASELINE_FILE)?JSON.parse(readFileSync(BASELINE_FILE,'utf8')):{};
  if(process.argv.includes('--prune')||process.argv.includes('--write')){
    const next=process.argv.includes('--write')?found:Object.fromEntries(Object.entries(baseline).flatMap(([path,count])=>{
      const now=Math.min(count,found[path]??0);return now>0?[[path,now]]:[];}));
    writeFileSync(BASELINE_FILE,`${JSON.stringify(next,null,1)}\n`);
    console.log(`zone-words: baseline written, ${Object.values(next).reduce((sum,count)=>sum+count,0)} names in ${Object.keys(next).length} files`);
    process.exit(0);
  }
  const {added,shrunk}=judge(found,baseline);
  if(added.length>0){
    console.error(`zone-words: engine source names a zone (HOST-AUDIT HA3; AGENTS.md "Zone-generic code"):\n  ${added.join('\n  ')}`);
    console.error('  Name the mechanic, not the zone; zone data comes from the shard\'s own rows.');
    process.exit(1);
  }
  if(shrunk.length>0)console.log(`zone-words: ${shrunk.length} files shrank; run node src/scripts/zone-words-guard.mjs --prune`);
  console.log(`zone-words: ${total} zone names in ${Object.keys(found).length} engine source files (shrink-only)`);
}
