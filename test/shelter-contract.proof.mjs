// oxlint-disable import/no-nodejs-modules, import/no-unassigned-import -- Explicit Node product proof; install simulation hooks before dynamic imports.
// SH-1/4/5/6: explicit report-only regression for one pinned zone that ships herd shelter (`actors/shelter.json`) and a
// native roster (`actors/roster.json`), outside ordinary test discovery and hooks. HOST-AUDIT HA5 made it generic:
//   node test/shelter-contract.proof.mjs --zone <slug>     (or SHELTER_ZONE=<slug> node --test test/shelter-contract.proof.mjs)
import '../src/scripts/sim-node-loader.mjs';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
import {test} from 'node:test';

const {loadHeadlessFolder}=await import('../src/server/host/headlessFolder.ts');
const {openWorld}=await import('../src/server/host/openWorld.ts');
const {outputDescriptor}=await import('../src/shared/game/shardfile/outputDescriptor.ts');
const {serverInputFiles}=await import('../src/shared/game/shardfile/serverSkinRigs.ts');
const {loadRapier}=await import('../src/shared/engine/physics/rapier.ts');
const {ReturnProgram}=await import('../src/shared/game/population/returnProgram.ts');
const {HerdShelter}=await import('../src/server/game/population/shelter.ts');
const {populationRoster}=await import('../src/server/game/population/roster.ts');
const {declaredRosterPopulation}=await import('../src/server/game/population/declaredNative.ts');
const {parseNativePopulationRows}=await import('@wildshard/format/populationRoster');
const {speciesHealth}=await import('../src/shared/engine/entities/species/registry.ts');

const at=process.argv.indexOf('--zone'),zone=at>=0?process.argv[at+1]:process.env.SHELTER_ZONE;
assert.ok(zone!==undefined&&/^[a-z0-9-]+$/u.test(zone),'Name the pinned zone: --zone <slug> or SHELTER_ZONE');
const require=createRequire(import.meta.url),directory=resolve(`out/${zone}`);
const product=await loadHeadlessFolder(directory),shard=product.shardfile,descriptor=outputDescriptor(shard);
assert.ok(descriptor,'The real pinned product must admit');
const shelterRows=await product.json('actors/shelter.json'),rosterRows=await product.json('actors/roster.json');
const target=resolve(process.env.SHELTER_PROOF_DIR??'tmp/shelter-contract');
assert.ok(target.startsWith(`${resolve('tmp')}/`));mkdirSync(target,{recursive:true});
const result={complete:false,zone,pin:JSON.parse(readFileSync('test/pins/shardfiles.json','utf8')).shards.find(row=>row.slug===zone),criteria:{}};
const retain=()=>{result.complete=Object.keys(result.criteria).length===3&&Object.values(result.criteria).every(row=>row.pass);writeFileSync(join(target,'receipt.json'),`${JSON.stringify(result,null,2)}\n`);};
retain();
async function criterion(name,run){
  await test(name,async()=>{
    const began=performance.now();
    try{const facts=await run();result.criteria[name]={pass:true,...facts};}
    catch(error){result.criteria[name]={pass:false,error:error.stack??String(error)};throw error;}
    finally{result.criteria[name].seconds=(performance.now()-began)/1000;retain();}
  });
}
// a room's reads, the declared herds' skin rigs too, as the cook's server pack carries them
const serverAssets=()=>new Map(serverInputFiles(descriptor.index.files,shard)
  .map(file=>[file.commons===true?`commons:${file.hash}`:file.hash,readFileSync(join(directory,file.path))]));
const rapier=async()=>loadRapier(readFileSync(require.resolve('@dimforge/rapier3d-simd/rapier_wasm3d_bg.wasm')));

await criterion('a fresh world survives 60000 ordinary idle inputs',async()=>{
  const world=await openWorld({shard,assets:serverAssets(),product,rapier:await rapier()},{room:true});
  try{
    const owner=world.resident.host.adapters.get(shelterRows.step);assert.ok(owner,'The declared shelter continuation must be installed');
    let maxSheltered=0,firstShelterTick;
    for(let frame=1;frame<=60_000;frame++){
      world.resident.step([{kind:'player',moveX:0,moveZ:0,yaw:0,commandVersion:1,steer:{keyX:0,keyY:0,stickX:0,stickY:0}}]);
      if(frame%600===0){
        const sheltered=owner.snapshot().shelters.filter(row=>row?.spot!==null&&row?.spot!==undefined).length;
        if(sheltered>0)firstShelterTick??=frame;
        maxSheltered=Math.max(maxSheltered,sheltered);
      }
    }
    assert.equal(world.resident.host.state.tick,60_000);
    assert.ok(maxSheltered>0,'Natural rain must actually select shelter sites');
    return {inputs:60_000,worldTick:world.resident.host.state.tick,maxSheltered,firstShelterTick};
  }finally{world.dispose();}
});

await criterion('the shipped shelter guest selects later batches and keeps first ties',async()=>{
  const rows=shelterRows;
  // The shipped bytes and declaration, through the world's own admission and module loans.
  // No compiler, guest double, fuel adjustment or projection interception.
  const world=await openWorld({shard,assets:serverAssets(),product,rapier:await rapier()},{room:true});
  try{
  const program=ReturnProgram.native(world.resident.host,rows.program);
  const trees=Array.from({length:11},(_,i)=>({x:40+i,z:0,r:1,height:20,cover:0}));
  assert.ok(trees.every(tree=>tree.height>=rows.look.bigTree&&Math.hypot(tree.x,tree.z)<=rows.look.reach),'Every test tree must pass the actual shelter filters');
  trees[8]={x:6,z:8,r:1,height:50,cover:1};
  const select=()=>{
    const herd={kind:'deer',cx:0,cz:0,members:[]};
    const shelter=new HerdShelter({herds:[herd]},trees,rows.look,program);
    shelter.update(.1,rows.look.wet+.1);
    const spot=shelter.snapshot().shelters[0]?.spot;assert.ok(spot);
    return spot;
  };
  const later=select(),offset=1-(1+rows.look.clear)/10;
  assert.ok(Math.abs(later.x-6*offset)<1e-12);assert.ok(Math.abs(later.z-8*offset)<1e-12);
  trees[2]={x:-6,z:8,r:1,height:50,cover:1};
  const tied=select();assert.ok(Math.abs(tied.x+6*offset)<1e-12);assert.equal(tied.z,later.z);
  return {sites:trees.length,laterWinner:8,firstTiedWinner:2,later,tied};
  }finally{world.dispose();}
});

await criterion('the native roster admits declared variants absent from its initial draw',async()=>{
  const world=await openWorld({shard,assets:serverAssets(),product,rapier:await rapier()},{room:true});
  try{
    const host=world.resident.host,roster=populationRoster(host,shelterRows.roster);
    const before=[...host.entities.keys()],bodies=[...host.entities.values()];
    // the first declared variant of a kind the world stands that no body drew at boot
    const families=declaredRosterPopulation(shard.rows,shard.creatures,parseNativePopulationRows(rosterRows)).native;
    const pick=families.flatMap(family=>bodies.some(body=>body.kind===family.kind)?family.variants.filter(variant=>!bodies.some(body=>body.kind===family.kind&&body.variant===variant.id)).map(variant=>({family,variant})):[])[0];
    assert.ok(pick,'The regression must exercise a declared variant absent at boot');
    const {family,variant}=pick,body=roster.spawn(family.kind,shard.spawn.x,shard.spawn.z,0,variant.id);
    assert.equal(body.kind,family.kind);assert.equal(body.variant,variant.id);assert.ok(body.alive&&body.hp>0);
    assert.equal(body.maxHp,speciesHealth(family.id,variant.hp,family.tuning?.hp,family.aggressive),'Its health is its declaration\'s');
    assert.equal(body.label,variant.label);assert.equal(body.rarity,variant.rarity);
    assert.equal(host.entities.size,before.length+1);
    assert.deepEqual([...host.entities.keys()].slice(0,before.length),before,'A new draw preserves existing actor identities');
    return {kind:body.kind,variant:body.variant,entity:body.entityId,hp:body.hp};
  }finally{world.dispose();}
});
