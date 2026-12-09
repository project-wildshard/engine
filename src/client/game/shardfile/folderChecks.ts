import type { Shardfile } from '@wildshard/format/shardSchema';
import type { MemoryAdmission } from '@wildshard/format/memoryAdmission';
import type { TextureTranscodeSupport } from '@wildshard/format/contentBounds';
import type { preflightDeclaredCosts } from '@wildshard/format/assetAdmission';
import type { ModelLibrary } from '@wildshard/format/modelLibrary';
import { isBuildValidatedOutput, outputDescriptor } from '../../../shared/game/shardfile/outputDescriptor';

/** Node/CI parses unproved models; browser authority comes only from the exact build proof. */
export async function parseCheckedFolder(input: unknown, sections?: ReadonlyMap<string, unknown>): Promise<Shardfile> {
  if (!(import.meta.env?.SSR ?? true)) throw new Error('Shardfile needs server validation before client admission');
  return (await import('@wildshard/format/shardSchema')).parseShardfile(input, sections);
}

/** Exposed browser roots must still pass the caller's complete source rehash
 * before asset reads. Node/CI retains the original graph/decoder checks. */
export async function prepareCheckedFolder(source: Shardfile): Promise<boolean> {
  if (!(import.meta.env?.SSR ?? true)) {
    if (!isBuildValidatedOutput(source)) throw new Error('Shardfile needs server validation before client admission');
    return false;
  }
  const checked = await import('@wildshard/format/shardfileAssets');
  await checked.prepareAssetDecoders();
  checked.preflightAssetGraph(source);
  return true;
}

/** Unknown costs require checked Node ingestion, never a browser fallback. */
export async function checkedFolderCosts(source: Shardfile, memory: MemoryAdmission | undefined): Promise<ReturnType<typeof preflightDeclaredCosts>['worst']> {
  if (!(import.meta.env?.SSR ?? true)) throw new Error('Shardfile needs server validation before client admission');
  return (await import('@wildshard/format/assetAdmission')).preflightDeclaredCosts(source, memory).worst;
}

/** Original complete Node/CI asset validation, after byte verification and before publication. */
export async function validateCheckedFolderAssets(source: Shardfile, assets: ReadonlyMap<string, Uint8Array>, hash: (bytes: Uint8Array) => string,
  memory: MemoryAdmission | undefined, textures: TextureTranscodeSupport | undefined, sections: ReadonlyMap<string, unknown> | undefined, decodersReady: boolean): Promise<void> {
  if (!(import.meta.env?.SSR ?? true)) throw new Error('Shardfile needs server validation before client admission');
  if (!decodersReady) await (await import('@wildshard/format/shardfileAssets')).prepareAssetDecoders();
  const { validateShardfileAssets } = await import('@wildshard/format/assetAdmission');
  const { scriptAdmissionRows } = await import('@wildshard/format/scriptContract');
  validateShardfileAssets(source, assets, hash, memory, textures, scriptAdmissionRows(sections), sections);
  await checkLibraryGlbs(source, assets, sections);
}

/** HOST-AUDIT HA11: a `models/library` row's GLBs hold the meshes, vertex channels and socket bones it names. */
export async function checkLibraryGlbs(source: Shardfile, assets: ReadonlyMap<string, Uint8Array>, sections: ReadonlyMap<string, unknown> | undefined): Promise<void> {
  const library = sections?.get('models/library') as Pick<ModelLibrary, 'models'> | undefined;
  if (library === undefined) return;
  const { modelLibraryGlbErrors } = await import('../../../shared/game/models/libraryGlb');
  const refs = new Map((outputDescriptor(source)?.index.files ?? []).flatMap(file => file.name === undefined ? [] : [[file.name, file.commons === true ? `commons:${file.hash}` : file.hash] as const]));
  const errors = modelLibraryGlbErrors(library, name => { const ref = refs.get(name); return ref === undefined ? undefined : assets.get(ref); });
  if (errors.length > 0) throw new Error(`Model library files differ from their rows: ${errors.slice(0, 8).join('; ')}${errors.length > 8 ? ` (+${String(errors.length - 8)} more)` : ''}`);
}
