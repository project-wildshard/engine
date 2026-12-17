/** An encounter's species from the admitted book: what a world needs to raise a body the population never boots, and the contact
 *  joints and custom pose that body strikes with. Only metadata is read here: no actor, entropy or outcome is made. */
import * as v from 'valibot';
import { SpeciesActorsFileSchema, type SpeciesActorsFileRows } from '@wildshard/format/speciesBookRows';
import { nativeBodySchema } from '@wildshard/format/nativePhysics';
import { parsePackedCreatureLooks } from '@wildshard/format/speciesLooks';
import { variantMods } from '@wildshard/engine/entities/species/registry';
import type { AnimalRigContext } from '@wildshard/engine/entities/animalRig';
import { numericCreaturePoseFromBook } from '../../../shared/game/animation/channelPrograms';
import { creatureFrame } from '../../../shared/game/animation/creatureFrame';
import type { NativeCreaturePoseRecipe } from '../../../shared/game/animation/creaturePoses';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import type { EncounterIntake } from './encounterIntake';

/** HOST-AUDIT HA15 (lane f114-pins2): whether a product ships a species book; one that cannot say is taken to. A kind its
 *  rows do not carry is then refused by name, not as a missing file. */
function ships(product:Partial<Pick<ShardFolder,'hasFile'>>,file:string):boolean {return product.hasFile?.(file)!==false;}
/** Additional encounter recipes come from the page's complete admitted book.
 * This only preflights metadata: no actor, entropy or outcome is created.
 * HOST-AUDIT HA15 (lane ha15-3): a kind whose declared species row carries its `sim` record (format 0.119) is read from
 * the row, its body the row's dims, and the shard's own book (`file`) is read only for a kind with no such row.
 * HOST-AUDIT HA15 (lane f114-pins2): a product that ships no such book (an on build) refuses that kind by name. */
export async function readEncounterIntake(product:Pick<ShardFolder,'json'>&Partial<Pick<ShardFolder,'shardfile'|'hasFile'>>,kinds:readonly string[],file='actors/sheep.json'):Promise<EncounterIntake> {
  if(kinds.length>16||new Set(kinds).size!==kinds.length)throw new Error('Duplicate native arena species');
  const declared=new Map((product.shardfile?.rows.species??[]).flatMap(row=>row.sim===undefined?[]:[[row.kind,{metadata:row.sim,dims:row.dims}] as const]));
  const actors=kinds.every(kind=>declared.has(kind))||!ships(product,file)?undefined:v.parse(SpeciesActorsFileSchema,await product.json(file));
  const rows=kinds.map(kind=>{
    const own=declared.get(kind);
    if(own!==undefined){if(own.metadata.flight!==undefined)throw new Error('Arena has no admitted grounded species');return {metadata:own.metadata,dims:()=>own.dims};}
    const entry=actors?.species.lookBook.rows.find(candidate=>candidate.metadata.kind===kind);
    if(actors===undefined||entry===undefined||entry.metadata.flight!==undefined)throw new Error('Arena has no admitted grounded species');
    return {metadata:entry.metadata,dims:(variant:string)=>{
      const mapping=entry.variants[variant];if(mapping===undefined)throw new Error('Arena variant lost its body mapping');
      const body=actors.species.packedBodies.rows.find(row=>row.kind===entry.family&&row.variant===mapping.body);
      const skeleton=body===undefined?undefined:actors.species.packedBodies.skeletons[body.skeleton];
      if(skeleton===undefined)throw new Error('Arena variant lost its actual skeleton dimensions');
      return skeleton.dims;
    }};
  });
  const recipes=rows.flatMap(entry=>[...entry.metadata.variants,...entry.metadata.spawnOnly??[]].map(variant=>{
    const species=entry.metadata,dims=entry.dims(variant.id);
    return v.parse(nativeBodySchema('axis'),{kind:species.kind,label:variant.label||species.label,variant:variant.id,rarity:variant.rarity,
      hp:variant.hp??species.tuning?.hp??(species.aggressive===true?100:60),aggressive:species.aggressive??false,
      dims:structuredClone(dims),mods:variantMods(species,variant),...(species.lockable===undefined?{}:{lockable:species.lockable})});
  }));
  return {species:rows.map(row=>row.metadata),recipes};
}

/** Where the books stand in a shard's product. */
const ACTOR_BOOKS={actors:'actors/sheep.json',looks:'actors/species-looks.json'};
const finite=v.pipe(v.number(),v.finite());
const Bones=v.pipe(v.array(v.object({name:v.string(),parent:v.nullable(v.string()),pos:v.tuple([finite,finite,finite])})),v.maxLength(32));
type Looks=ReturnType<typeof parsePackedCreatureLooks>;
type Metadata=EncounterIntake['species'][number];
type Product=Pick<ShardFolder,'json'>&Partial<Pick<ShardFolder,'shardfile'|'hasFile'>>;
interface PoseRow {kind:string;variant:string;pose:NativeCreaturePoseRecipe}
/** A kind's species record, its look row and the look book holding it, and each of its variants' packed bones. */
export interface KindLooks { readonly kind:string; readonly metadata:Metadata; readonly look:Looks['rows'][number]; readonly looks:Looks;
  readonly bones:(variant:string)=>unknown }
/** HOST-AUDIT HA15 (lane ha15-4): each kind's look from its species row when the row carries its `sim` record and names its
 *  look book (`book`, format 0.119), the bones its look row's skeleton's in that book; the shard's own books (`files`:
 *  the species book's packed bodies and the packed looks) are opened only for a kind whose row does not. `missing` names
 *  the refusal when a kind has no look row. */
export function readKindLooks(product:Product,kinds:readonly string[],files:{readonly actors?:string;readonly looks:string},
  missing:(kind:string)=>string):Promise<readonly KindLooks[]> {
  const declared=new Map((product.shardfile?.rows.species??[]).flatMap(row=>
    row.sim===undefined||row.book===undefined?[]:[[row.kind,{metadata:row.sim,book:row.book}] as const]));
  const books=new Map<string,Promise<Looks>>();
  const book=(name:string):Promise<Looks>=>{
    const known=books.get(name);if(known!==undefined)return known;
    const read=product.json<unknown>(name).then(parsePackedCreatureLooks);books.set(name,read);return read;
  };
  const named=kinds.every(kind=>declared.has(kind))?undefined:speciesBook(files);
  const own=named===undefined||!ships(product,named)?undefined:Promise.all([
    product.json<unknown>(named).then(input=>v.parse(SpeciesActorsFileSchema,input)),book(files.looks)]);
  return Promise.all(kinds.map(async(kind):Promise<KindLooks>=>{
    const row=declared.get(kind);
    if(row!==undefined){
      const looks=await book(row.book),look=looks.rows.find(candidate=>candidate.kind===kind);
      if(look===undefined)throw new Error(missing(kind));
      const bones=looks.skeletons?.[look.skeleton];
      return {kind,metadata:row.metadata,look,looks,bones:():unknown=>{
        if(bones===undefined)throw new Error(`Look book ${row.book} has no ${look.skeleton} skeleton for ${kind}`);
        return bones;
      }};
    }
    if(own===undefined)throw new Error(missing(kind));
    const [actors,looks]=await own;
    const body=actors.species.lookBook.rows.find(candidate=>candidate.metadata.kind===kind),look=looks.rows.find(candidate=>candidate.kind===kind);
    if(body===undefined||look===undefined)throw new Error(missing(kind));
    return {kind,metadata:body.metadata,look,looks,bones:(variant:string):unknown=>{
      const mapping=body.variants[variant],packed=mapping===undefined?undefined:
        actors.species.packedBodies.rows.find(candidate=>candidate.kind===body.family&&candidate.variant===mapping.body);
      return packed===undefined?undefined:actors.species.packedBodies.skeletons[packed.skeleton]?.bones;
    }};
  }));
}
/** HOST-AUDIT HA15 (lane ha15-6): a patrol row's species book (`actors`, optional in format 0.119). A row that names none
 *  reads its kinds from their species rows and look books alone; a kind they do not carry is refused. */
export function speciesBook(files:{readonly actors?:string}):string {
  if(files.actors===undefined)throw new Error('A patrol row names no species book, so its kinds\' species rows and look books must carry them');
  return files.actors;
}
type Directed=NonNullable<SpeciesActorsFileRows['species']['lookBook']['rows'][number]['directed']>;
/** HOST-AUDIT HA15 (lane ha15-5): a directed kind's row and the species program it decides by: the row's `directed` and
 *  its look book's `program` (format 0.119) when the shard declares them, the species book (`files.actors`) only for what
 *  it does not. Undefined for a kind with neither. */
export async function readDirectedKind(product:Product,kind:string,files:{readonly actors?:string;readonly looks:string}):
  Promise<{readonly directed:Directed|undefined;readonly program:unknown}> {
  const row=(product.shardfile?.rows.species??[]).find(candidate=>candidate.kind===kind);
  const directed=row?.directed,program=await readSpeciesProgram(product,row?.book??files.looks,()=>undefined);
  if(directed!==undefined&&program!==undefined)return {directed,program};
  const actors=v.parse(SpeciesActorsFileSchema,await product.json(speciesBook(files)));
  return {directed:directed??actors.species.lookBook.rows.find(entry=>entry.metadata.kind===kind)?.directed,program:program??actors.species.lookBook.program};
}
/** HOST-AUDIT HA15 (lane ha15-5): the species program a look book carries (format 0.119); `fallback` when it has none. */
export async function readSpeciesProgram(product:Pick<ShardFolder,'json'>,book:string,fallback:()=>unknown):Promise<unknown> {
  const looks=parsePackedCreatureLooks(await product.json<unknown>(book));
  return looks.program===undefined?fallback():looks.program;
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
export async function readEncounterPoses(product:Product,kinds:readonly string[],files:{readonly actors?:string;readonly looks:string}=ACTOR_BOOKS):Promise<{
  rows:readonly PoseRow[];
  animations:(ground:(x:number,z:number)=>number)=>ReadonlyMap<string,(context:AnimalRigContext)=>void>;
}> {
  const selected=await readKindLooks(product,kinds,files,()=>'Arena requires its original custom pose');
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
export async function readTamingPoses(product:Product,kinds:readonly string[],files:{readonly actors?:string;readonly looks:string}=ACTOR_BOOKS):Promise<readonly PoseRow[]> {
  const refused=(kind:string):string=>`A tamed ${kind} needs its native rig in the look book`;
  const selected=await readKindLooks(product,kinds,files,refused);
  return selected.flatMap(entry=>{
    if(entry.look.rig==='custom')throw new Error(refused(entry.kind));
    return kindPoses(entry,false,{lost:variant=>`A tamed ${entry.kind} ${variant} has no skeleton`,duplicate:'Duplicate taming joint',
      order:'Taming joints must follow parent order'});
  });
}
