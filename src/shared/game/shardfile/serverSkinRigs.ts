import { skinLookParameters } from '@wildshard/format/skinAssets';
import { SKIN_LOOK_RECIPE } from '@wildshard/format/skins';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { serverReadsFile } from '@wildshard/format/serverReads';
import type { OutputIndex } from '@wildshard/format/outputIndex';
import { safeParse } from 'valibot';
import { SensesSchema } from '@wildshard/format/senses';
import { outputDescriptor } from './outputDescriptor';

/**
 * The skin rigs a server reads (GLB refs, as a skin row names its file): a spawned or camped species' skin look and its
 * variants. The
 * server's creature hit volumes, strike sockets and giant height check read the rest rig from the GLB itself (AP36c). Static
 * GLBs, materials and textures stay the page's.
 */
export function serverSkinRigs(shard: Pick<Shardfile, 'rows' | 'files' | 'creatures'>): ReadonlySet<string> {
  // a species stands from a spawn row or a camp (HOST-AUDIT HA15): a species only a camp stands needs its rig too
  const spawned = new Set([...shard.creatures.spawns.map(spawn => spawn.species), ...(shard.creatures.camps ?? []).map(camp => camp.species)]);
  const looks = new Set(shard.rows.species.flatMap(species => spawned.has(species.id) && species.body !== undefined ? [species.body.look] : []));
  const files = new Map(shard.files.map(file => [file.hash, file])), rigs = new Set<string>(), seen = new Set<string>();
  const walk = (ref: string): void => {
    if (seen.has(ref)) return;
    seen.add(ref);
    const file = files.get(ref) ?? files.get(ref.replace(/^commons:/u, ''));
    if (file === undefined) return;
    if (file.kind === 'glb') { rigs.add(ref); return; }
    if (file.kind === 'json') for (const dependency of file.dependencies) walk(dependency);
  };
  for (const look of shard.rows.looks) {
    if (!looks.has(look.id) || look.recipe !== SKIN_LOOK_RECIPE) continue;
    const { skin, variants } = skinLookParameters(look);
    walk(skin);
    if (variants !== undefined) walk(variants);
  }
  return rigs;
}

/** HOST-AUDIT HA20: the baked `look.fields` files an `actors/senses` field cover reads, by hash (Codex HA20 r1: a named
 *  bin was never in a room's eager assets). Only the fields a cover names, so a page's decorative bakes stay the page's. */
export function serverFieldFiles(shard: Pick<Shardfile, 'look'>, sections: ReadonlyMap<string, unknown> | undefined = outputDescriptor(shard)?.sections): ReadonlySet<string> {
  const section = sections?.get('actors/senses');
  if (section === undefined) return new Set();
  // a section this format can't read names no field here; the senses' own install refuses it by name (Codex HA20 r2)
  const senses = safeParse(SensesSchema, section);
  if (!senses.success) return new Set();
  const read = new Set(senses.output.cover?.flatMap(row => row.worldField === undefined ? [] : [row.worldField.id]));
  return new Set((shard.look.fields ?? []).flatMap(row => read.has(row.id) && row.source === 'bake' && row.file !== undefined ? [row.file] : []));
}
/** Every file a server reads by hash beyond its file classes: the skin rigs and the senses' baked fields. */
export function serverHashReads(shard: Pick<Shardfile, 'rows' | 'files' | 'creatures' | 'look'>, sections?: ReadonlyMap<string, unknown>): ReadonlySet<string> {
  return new Set([...serverSkinRigs(shard), ...serverFieldFiles(shard, sections ?? outputDescriptor(shard)?.sections)]);
}

/** The output files a room reads when a tool or test builds its input from a built folder: the unnamed bin and json, wasm,
 *  the terrain tile, and the spawned skin rigs (`serverSkinRigs`), as the cook's server pack carries them (AP36c). */
export function serverInputFiles<F extends Pick<OutputIndex['files'][number], 'kind' | 'hash' | 'name' | 'commons'>>(
  files: readonly F[], shard: Pick<Shardfile, 'rows' | 'files' | 'creatures' | 'terrain' | 'look'>): F[] {
  const rigs = serverHashReads(shard);
  return files.filter(file => (serverReadsFile(file, shard.terrain?.collider) && (file.name === undefined || file.kind === 'wasm' || file.kind === 'tile'))
    || rigs.has(file.commons === true ? `commons:${file.hash}` : file.hash));
}
