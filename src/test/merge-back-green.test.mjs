import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {test} from 'vitest';
import {cancelledRunIds,hostedReleaseProof,mainRunsPath,mainRunsRed,mergeBackOf,mergeBackParent} from '../scripts/release-gate.mjs';
import {decide,eligibleGreen} from '../scripts/release-now.mjs';
import {mainWorkflowRefusal} from '../scripts/release-train-proof.mjs';

// A release's merge-back counts as its main-side parent's green run only by content (Jake 2026-12-10: "less waiting on CI").
// Real git in a temp repo: main C0 <- cut, a release-only commit over the cut tagged v0.1.37, main moves on (P), then merge-back M.
const RELEASE='v0.1.37';

function fixture({stray=false,changelogEdit=false,extraField=false,tagged=true,tagElsewhere=false,chmod=false,foreignCut=false}={}){
 const parent=resolve(process.env.VITEST_TMP_ROOT??'tmp');
 mkdirSync(parent,{recursive:true});
 const root=mkdtempSync(join(parent,'merge-back-'));
 const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 const file=(name,content)=>writeFileSync(join(root,name),content);
 const pkg=(version,more={})=>JSON.stringify({version,scripts:{check:'node old.mjs'},...more});
 git('init','-b','main');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid');
 file('package.json',pkg('0.1.36'));file('CHANGELOG.md','# Changelog\n\n## v0.1.36\n');file('engine.mjs','export const a = 0;\n');
 git('add','package.json','CHANGELOG.md','engine.mjs');git('commit','-m','Initial tree');
 file('engine.mjs','export const a = 1;\n');git('add','engine.mjs');git('commit','-m','The cut');
 const cut=git('rev-parse','HEAD');
 if(foreignCut){git('switch','-c','elsewhere','HEAD~1');git('commit','--allow-empty','-m','A cut main never took');}
 git('switch','-c','release/v0.1.37');
 file('package.json',pkg('0.1.37'));file('CHANGELOG.md','# Changelog\n\n## v0.1.37\n\n- Notes\n\n## v0.1.36\n');
 git('add','package.json','CHANGELOG.md');git('commit','-m','Prepare release');
 const stamp=git('rev-parse','HEAD');
 if(tagged)git('tag','-a',RELEASE,'-m','Release',tagElsewhere?cut:stamp);
 git('switch','main');
 file('engine.mjs','export const a = 2;\n');git('add','engine.mjs');git('commit','-m','Green code after the cut');
 const proof=git('rev-parse','HEAD');
 git('merge','--no-ff','--no-commit',stamp);
 if(changelogEdit)file('CHANGELOG.md','# Changelog\n\n## v0.1.37\n\n- Notes edited\n');
 if(extraField)file('package.json',pkg('0.1.37',{scripts:{check:'node new.mjs'}}));
  if(stray){file('engine.mjs','export const a = 3;\n');git('add','engine.mjs');}
 git('add','package.json','CHANGELOG.md');
 if(chmod)git('update-index','--chmod=+x','CHANGELOG.md');
 git('commit','-m','chore(release): merge v0.1.37');
 return {root,git,cut,stamp,proof,merge:git('rev-parse','HEAD')};
}

test('a merge-back that only adds notes and the version names its main-side parent as its proof',ctx=>{
 const {root,merge,proof,stamp}=fixture();
 ctx.onTestFinished(()=>rmSync(root,{recursive:true,force:true}));
 assert.equal(mergeBackParent(root,merge),proof);
 assert.deepEqual(mergeBackOf(root,stamp,'main'),{commit:merge,proof});
});

test('a merge-back with any other file, field, deletion, a stray tag or a plain commit is no proof',ctx=>{
 for(const options of [{stray:true},{changelogEdit:true},{extraField:true},{tagged:false},{tagElsewhere:true},{chmod:true},{foreignCut:true}]){
  const {root,merge,stamp}=fixture(options);
  ctx.onTestFinished(()=>rmSync(root,{recursive:true,force:true}));
  assert.equal(mergeBackParent(root,merge),null,JSON.stringify(options));
  assert.equal(mergeBackOf(root,stamp,'main'),null,JSON.stringify(options));
 }
 const {root,proof,cut,stamp}=fixture();
 ctx.onTestFinished(()=>rmSync(root,{recursive:true,force:true}));
 assert.equal(mergeBackParent(root,proof),null,'a single-parent commit');
 assert.equal(mergeBackParent(root,cut),null);
 assert.equal(mergeBackParent(root,stamp),null,'the release commit itself');
});

test('eligibleGreen takes the merge-back on a green parent, the parent alone never, and decide starts the cut',()=>{
 const [build,merge,proof,later]=['1','2','3','4'].map(c=>c.repeat(40));
 const counts={[merge]:4,[later]:5};
 const readGit=args=>{
  if(args[0]==='merge-base'){if(args[2]===build&&args[3]===proof)throw new Error('the parent lacks the tag');return '';}
  return String(counts[args.at(-1).split('..')[1]]??0);
 };
 const run=(headSha,conclusion='success')=>({headSha,conclusion});
 const mergeBack={commit:merge,proof};
 assert.deepEqual(eligibleGreen([run(proof)],build,readGit,mergeBack),{sha:merge,newCommits:4,proof});
 assert.equal(eligibleGreen([run(proof)],build,readGit),null,'without a verified merge-back the parent is no cut');
 assert.equal(eligibleGreen([run(proof,'failure')],build,readGit,mergeBack),null,'a red parent');
 assert.equal(eligibleGreen([run(merge)],build,readGit,{commit:later,proof:'5'.repeat(40)})?.sha,merge,'a run on another commit is its own');
 assert.deepEqual(eligibleGreen([run(proof),run(later)],build,readGit,mergeBack),{sha:later,newCommits:5},'a newer green commit carries more');
 const due={status:'due',tag:'v0.1.9',newCommits:4,cutAt:'2026-12-01T10:00:00Z'};
 const eligible=eligibleGreen([run(proof)],build,readGit,mergeBack);
 assert.deepEqual(decide({due,green:true,eligible,now:Date.parse('2026-12-01T18:00:00Z')}),{start:true,tag:'v0.1.10',
  why:`4 commits since v0.1.9, cut 8 h ago; merge-back ${merge.slice(0,10)} carries 4: it only stamps the last release over green main ${proof.slice(0,10)}; no release running`});
});

test('the next release cut at the merge-back is proved by the green run of its main-side parent (tag push)',ctx=>{
 const {root,git,merge,proof}=fixture();
 ctx.onTestFinished(()=>rmSync(root,{recursive:true,force:true}));
 const next='v0.1.38',branch='release/v0.1.38';
 git('remote','add','origin','https://github.com/project-wildshard/engine.git');
 git('update-ref','refs/remotes/origin/main',merge);
 git('switch','-c',branch);
 writeFileSync(join(root,'package.json'),JSON.stringify({version:'0.1.38',scripts:{check:'node old.mjs'}}));
 writeFileSync(join(root,'CHANGELOG.md'),'# Changelog\n\n## v0.1.38\n\n- More\n\n## v0.1.37\n\n- Notes\n\n## v0.1.36\n');
 git('add','package.json','CHANGELOG.md');git('commit','-m','Prepare release');
 git('tag','-a',next,'-m','Release');
 const commit=git('rev-parse','HEAD');
 git('update-ref',`refs/remotes/origin/${branch}`,commit);
 const base={event:'push',status:'completed',conclusion:'success',head_repository:{full_name:'project-wildshard/engine'},run_started_at:'2026-12-10T18:00:00Z'};
 const pass={status:'completed',conclusion:'success'},skip={status:'completed',conclusion:'skipped'};
 const shape=ran=>[{name:'tests (1)',...pass,steps:[{name:"Run this job's packed share",...(ran?pass:skip)}]},
  {name:'boundaries',...pass,steps:[{name:'Cook, attach, and play the same bytes',...(ran?pass:skip)}]}];
 const check=(mainSha,atMerge=[])=>hostedReleaseProof({commit,version:next},root,{now:Date.parse('2026-12-10T19:00:00Z'),scope:()=>'same',api:path=>{
  if(path.startsWith('actions/runs/152/'))return {jobs:shape(false),total_count:2};
  if(path.startsWith('actions/runs/150/'))return {jobs:shape(true),total_count:2};
  if(path.includes(`head_sha=${commit}&branch=${encodeURIComponent(branch)}&`))return {workflow_runs:[{...base,head_sha:commit,head_branch:branch,id:152}]};
  if(path===mainRunsPath(merge))return {workflow_runs:atMerge};
  if(path.includes(`head_sha=${mainSha}&branch=main&`))return {workflow_runs:[{...base,head_sha:mainSha,head_branch:'main',id:150}]};
  return {workflow_runs:[]};
 }});
 assert.deepEqual(check(proof),{run:152,branch,commit,reused:150,parent:merge});
 assert.equal(check('9'.repeat(40)),null,'no green run at the merge-back parent');
 assert.equal(check(proof,[{id:9,conclusion:'failure'}]),null,'the merge-back own run is red');
 // npm-publish checks out the release build at depth 4, without the tags: the merge-back still names its parent there.
 const shallow=join(root,'shallow');
 execFileSync('git',['clone','--quiet','--depth','4','--no-tags','--branch',branch,`file://${root}`,shallow],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
 assert.equal(mergeBackParent(shallow,merge),proof);
 const tooShallow=join(root,'shallow2');
 execFileSync('git',['clone','--quiet','--depth','2','--no-tags','--branch',branch,`file://${root}`,tooShallow],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
 assert.equal(mergeBackParent(tooShallow,merge),null,'depth 2 cannot show the merge-back whole');
});

test('a red run at the merge-back itself keeps the parent from covering it, a plain supersede does not',()=>{
 const sha='4'.repeat(40);
 const run=(id,conclusion)=>({id,conclusion});
 const jobs=conclusions=>({jobs:conclusions.map((conclusion,index)=>({name:`job ${index}`,conclusion}))});
 const never=()=>{throw new Error('jobs read for no reason');};
 assert.match(mainRunsPath(sha),new RegExp(`head_sha=${sha}&branch=main&event=push`,'u'));
 assert.equal(mainRunsRed({workflow_runs:[]},never),false,'no run at all is not red');
 assert.equal(mainRunsRed({workflow_runs:[run(1,'success')]},never),false);
 assert.equal(mainRunsRed({workflow_runs:[run(1,'failure')]},never),true);
 assert.equal(mainRunsRed({workflow_runs:[run(1,'timed_out')]},never),true);
 assert.equal(mainRunsRed(null,never),true,'a malformed answer is red');
 const cancelled={workflow_runs:[run(7,'cancelled')]};
 assert.deepEqual(cancelledRunIds({workflow_runs:[run(7,'cancelled'),run(8,'success')]}),[7]);
 assert.equal(mainRunsRed(cancelled,()=>jobs(['success','cancelled','skipped'])),false,'superseded: its jobs only stopped');
 assert.equal(mainRunsRed(cancelled,()=>jobs(['success','failure','cancelled'])),true,'ci-early-red cancelled a red run');
 assert.equal(mainRunsRed(cancelled,()=>null),true,'unreadable jobs');
});

test('a merge-back cut rides on its parent only while every workflow there is green',()=>{
 const sha='3'.repeat(40);
 const row=(databaseId,name,status,conclusion,extra={})=>({databaseId,name,event:'push',headBranch:'main',headSha:sha,status,conclusion,...extra});
 assert.equal(mainWorkflowRefusal([row(1,'ci','completed','success'),row(2,'nightly','completed','skipped')],sha),undefined);
 assert.match(mainWorkflowRefusal([row(1,'ci','completed','success'),row(2,'nightly','completed','failure')],sha),/red at 333333333333: nightly \(failure\)/u);
 assert.match(mainWorkflowRefusal([row(1,'ci','in_progress','')],sha),/still run at .*: ci/u);
 assert.equal(mainWorkflowRefusal([row(1,'ci','completed','failure'),row(3,'ci','completed','success')],sha),undefined,'the newest run of a workflow counts');
 assert.equal(mainWorkflowRefusal([row(1,'ci','completed','failure',{headBranch:'other'})],sha),undefined);
});
