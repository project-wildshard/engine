/** An encounter's species from the admitted book: what a world needs to raise a body the population never boots, and the contact
 *  joints and custom pose that body strikes with. Only metadata is read here: no actor, entropy or outcome is made. */
import * as v from 'valibot';
import { nativeBodySchema } from '@wildshard/format/nativePhysics';
import { parsePackedCreatureLooks } from '@wildshard/format/speciesLooks';
import { variantMods } from '@wildshard/engine/entities/species/registry';
import type { AnimalRigContext } from '@wildshard/engine/entities/animalRig';
import { numericCreaturePoseFromBook } from '../../../shared/game/animation/channelPrograms';
import { creatureFrame } from '../../../shared/game/animation/creatureFrame';
import type { NativeCreaturePoseRecipe } from '../../../shared/game/animation/creaturePoses';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import type { EncounterIntake } from './encounterIntake';

/** HOST-AUDIT HA15 (lane ha15-3, the delete): an encounter's species from its declared species row's `sim` record
 *  (format 0.119), its bodies the row's dims. A shard's own species book is no longer read for it.
 *  This only preflights metadata: no actor, entropy or outcome is created. */
export function readEncounterIntake(product:Partial<Pick<ShardFolder,'shardfile'>>,kinds:readonly string[]):Promise<EncounterIntake> {
  try { return Promise.resolve(rowIntake(product,kinds)); } catch(error) { return Promise.reject(error instanceof Error?error:new Error(String(error))); }
}
function rowIntake(product:Partial<Pick<ShardFolder,'shardfile'>>,kinds:readonly string[]):EncounterIntake {
  if(kinds.length>16||new Set(kinds).size!==kinds.length)throw new Error('Duplicate native arena species');
  const rows=kinds.map(kind=>{
    const row=product.shardfile?.rows.species.find(candidate=>candidate.kind===kind);
    if(row?.sim===undefined||row.sim.flight!==undefined)throw new Error(`Arena has no admitted grounded species: ${kind} needs a species row with its sim record`);
    return {metadata:row.sim,dims:row.dims};
  });
  const recipes=rows.flatMap(({metadata:species,dims})=>[...species.variants,...species.spawnOnly??[]].map(variant=>
    v.parse(nativeBodySchema('axis'),{kind:species.kind,label:variant.label||species.label,variant:variant.id,rarity:variant.rarity,
      hp:variant.hp??species.tuning?.hp??(species.aggressive===true?100:60),aggressive:species.aggressive??false,
      dims:structuredClone(dims),mods:variantMods(species,variant),...(species.lockable===undefined?{}:{lockable:species.lockable})})));
  return {species:rows.map(row=>row.metadata),recipes};
}

const finite=v.pipe(v.number(),v.finite());
const Bones=v.pipe(v.array(v.object({name:v.string(),parent:v.nullable(v.string()),pos:v.tuple([finite,finite,finite])})),v.maxLength(32));
type Looks=ReturnType<typeof parsePackedCreatureLooks>;
type Metadata=EncounterIntake['species'][number];
type Product=Pick<ShardFolder,'json'>&Partial<Pick<ShardFolder,'shardfile'>>;
interface PoseRow {kind:string;variant:string;pose:NativeCreaturePoseRecipe}
/** A kind's species record, its look row and the look book holding it, and each of its variants' packed bones. */
export interface KindLooks { readonly kind:string; readonly metadata:Metadata; readonly look:Looks['rows'][number]; readonly looks:Looks;
  readonly bones:(variant:string)=>unknown }
/** HOST-AUDIT HA15 (lane ha15-4): each kind's look from its species row, which carries its `sim` record and names its look
 *  book (`book`, format 0.119), the bones its look row's skeleton's in that book. A kind whose row does not is refused by
 *  name: no shard's own books are read. `missing` names the refusal when the book has no look row for the kind. */
export function readKindLooks(product:Product,kinds:readonly string[],missing:(kind:string)=>string):Promise<readonly KindLooks[]> {
  const declared=new Map((product.shardfile?.rows.species??[]).flatMap(row=>
    row.sim===undefined||row.book===undefined?[]:[[row.kind,{metadata:row.sim,book:row.book}] as const]));
  const books=new Map<string,Promise<Looks>>();
  const book=(name:string):Promise<Looks>=>{
    const known=books.get(name);if(known!==undefined)return known;
    const read=product.json<unknown>(name).then(parsePackedCreatureLooks);books.set(name,read);return read;
  };
  return Promise.all(kinds.map(async(kind):Promise<KindLooks>=>{
    const row=declared.get(kind);
    if(row===undefined)throw new Error(`Species ${kind} names no look book and sim record`);
    const looks=await book(row.book),look=looks.rows.find(candidate=>candidate.kind===kind);
    if(look===undefined)throw new Error(missing(kind));
    const bones=looks.skeletons?.[look.skeleton];
    return {kind,metadata:row.metadata,look,looks,bones:():unknown=>{
      if(bones===undefined)throw new Error(`Look book ${row.book} has no ${look.skeleton} skeleton for ${kind}`);
      return bones;
    }};
  }));
}
type Directed=NonNullable<NonNullable<Product['shardfile']>['rows']['species'][number]['directed']>;
/** HOST-AUDIT HA15 (lane ha15-5, delete): a directed kind's row and the species program it decides by, from its species
 *  row (`directed`, format 0.119) and the look book the row names (`program`), the patrol's book for a row naming none;
 *  a kind missing either is refused by name. */
export async function readDirectedKind(product:Product,kind:string,files:{readonly looks:string}):
  Promise<{readonly directed:Directed;readonly program:unknown}> {
  const row=(product.shardfile?.rows.species??[]).find(candidate=>candidate.kind===kind);
  if(row?.directed===undefined)throw new Error(`Species ${kind} has no directed row`);
  const book=row.book??files.looks;
  return {directed:row.directed,program:await readSpeciesProgram(product,book)};
}
/** HOST-AUDIT HA15 (lane ha15-5, delete): the species program a look book carries (format 0.119), refused by name if none. */
export async function readSpeciesProgram(product:Pick<ShardFolder,'json'>,book:string):Promise<unknown> {
  const looks=parsePackedCreatureLooks(await product.json<unknown>(book));
  if(looks.program===undefined)throw new Error(`Look book ${book} has no species program`);
  return looks.program;
}
/** Every variant (spawn-only ones too) of a kind as contact joints over its packed bones, parent-relative, in parent order. */
export function kindPoses(entry:KindLooks,custom:boolean,refuse:{readonly lost:(variant:string)=>string;readonly duplicate:string;
  readonly order:string}):PoseRow[] {
  const {kind,metadata,look}=entry;
  return [...metadata.variants,...metadata.spawnOnly??[]].map(variant=>{
    const packed=entry.bones(variant.id);
    if(packed===undefined)throw new Error(refuse.lost(variant.id));
    const bones=v.parse(Bones,packed);
    if(new Set(bones.map(bone=>bone.name)).size!==bones.length)throw new Error(refuse.duplicate);
    const pose:NativeCreaturePoseRecipe={custom,deathSplay:false,
      ...(look.gait===undefined?{}:{gait:look.gait}),...(look.stance===undefined?{}:{pose:look.stance}),
      joints:bones.map((bone,index)=>{
        const parent=bone.parent===null?-1:bones.findIndex(candidate=>candidate.name===bone.parent),rest=bones[parent];
        if(bone.parent!==null&&(parent<0||parent>=index))throw new Error(refuse.order);
        return {name:bone.name,parent,position:[bone.pos[0]-(rest?.pos[0]??0),bone.pos[1]-(rest?.pos[1]??0),bone.pos[2]-(rest?.pos[2]??0)],
          order:'XYZ',scale:[1,1,1]};
      })};
    return {kind,variant:variant.id,pose};
  });
}
/** Native contact joints and exact custom animations from the admitted page
 * body and look books, never approximate target capsules. */
export async function readEncounterPoses(product:Product,kinds:readonly string[]):Promise<{
  rows:readonly PoseRow[];
  animations:(ground:(x:number,z:number)=>number)=>ReadonlyMap<string,(context:AnimalRigContext)=>void>;
}> {
  const selected=await readKindLooks(product,kinds,()=>'Arena requires its original custom pose');
  for(const {look} of selected)if(look.rig!=='custom'||look.postPose!==undefined||look.lift!==undefined
    ||(look.animate===undefined)===(look.frame===undefined))throw new Error('Arena requires its original custom pose');
  const rows=selected.flatMap(entry=>kindPoses(entry,true,{lost:()=>'Arena contact body has no actual skeleton',
    duplicate:'Duplicate arena contact joint',order:'Arena skeleton lost its original parent order'}));
  return {rows,animations:ground=>new Map(selected.map(({kind,look,looks})=>{
    if(look.animate!==undefined)return [kind,numericCreaturePoseFromBook(looks,look.animate)];
    const frame=look.frame===undefined?undefined:looks.frames[look.frame];
    if(frame===undefined)throw new Error('Arena frame is absent from its real look book');
    return [kind,creatureFrame(frame,ground)];
  }))};
}

/** HOST-AUDIT HA17: the tamed kinds' contact joints, from the same admitted books, in place of a shard's own
 *  `sim/taming-poses` file. One row a look-book variant (spawn-only ones too), the kinds in the taming rows' order; a
 *  quadruped's gait and stance are its looks row's. No custom pose: a tamed body is a native rig. */
export async function readTamingPoses(product:Product,kinds:readonly string[]):Promise<readonly PoseRow[]> {
  const refused=(kind:string):string=>`A tamed ${kind} needs its native rig in the look book`;
  const selected=await readKindLooks(product,kinds,refused);
  return selected.flatMap(entry=>{
    if(entry.look.rig==='custom')throw new Error(refused(entry.kind));
    return kindPoses(entry,false,{lost:variant=>`A tamed ${entry.kind} ${variant} has no skeleton`,duplicate:'Duplicate taming joint',
      order:'Taming joints must follow parent order'});
  });
}
