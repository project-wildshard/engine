import { liveBytes, liveJson, liveSection } from '../fixtures/livePin';
import * as v from 'valibot';
import { CrowdBodySchema, type CrowdBodyRows } from '@wildshard/format/speciesActorsFile';
import { sha256 } from '../../src/shared/game/shard/moduleHash';
import { fixtureFolderFile } from '../fixtures/folderFile';
import { emptyShardfile } from '@wildshard/engine/host/author';
import { createShardFolder, type ShardFolder } from '../../src/shared/game/shardfile/shardFolder';
import { fixedDraws } from '../../src/client/game/models/fixedDraws';
import type { CrowdBody } from '../../src/client/game/ambient/crowdDraw';
import { fixtureJsonCheck } from '../fixtures/folderFile';


/** HOST-AUDIT HA15 (lane f114-pins2): the files Nalati's camps' page herd names (`actors/creatures` `herd`): its wildlife
 *  rows, and its crowd body and baked body (r27: `look/crowd-bodies/<id>`, where earlier pins shipped `actors/sheep.*`). */
export const liveHerdFiles = v.parse(v.object({creatures: v.looseObject({herd: v.looseObject({file: v.string(),
  crowd: v.object({json: v.string(), binary: v.string()})})})}), liveSection('nalati-grasslands', 'actors/creatures')).creatures.herd;
/** ZONE-SNAPSHOTS ZS9 (J507): Nalati's live sheep (its crowd body and baked body), as players load it. */
const live = v.parse(CrowdBodySchema, liveJson('nalati-grasslands', liveHerdFiles.crowd.json));

type SheepMetadata = CrowdBodyRows;
/** The real baked sheep channels, admitted through the same named-file grammar as play. */
export function admittedSheepFolder(body: { readonly parts?: readonly string[]; readonly radius?: number } = {}): ReturnType<typeof createShardFolder> & { readonly bytes: Uint8Array; readonly metadata: SheepMetadata } {
  const { json: jsonName, binary: binaryName } = liveHerdFiles.crowd;
  const bytes = liveBytes('nalati-grasslands', binaryName);
  const metadata = v.parse(CrowdBodySchema, { ...live, ...body });
  const encoded = new TextEncoder().encode(JSON.stringify(metadata));
  const json = { file: fixtureFolderFile(jsonName, {hash: sha256(encoded), url: 'https://example.test/sheep.json'}) };
  const binary = { file: {hash: sha256(bytes), url: 'https://example.test/sheep.bin'} };
  const identity = { slug: 'sheep-admission', name: 'Sheep admission', author: 'Wildshard', revision: 1, seed: 1 };
  const product = createShardFolder({ slug: identity.slug, revision: 1, jsonCheck: fixtureJsonCheck, shardfile: emptyShardfile(identity), sections: new Map(),
    files: new Map([[jsonName, { ...json.file, url: 'https://example.test/sheep.json' }], [binaryName, { ...binary.file, url: 'https://example.test/sheep.bin' }]]),
    read: (hash: string) => {
      if (hash === json.file.hash) return Promise.resolve(encoded);
      if (hash === binary.file.hash) return Promise.resolve(bytes);
      throw new Error('Unexpected sheep product file');
    } });
  return { ...product, bytes, metadata };
}

/** The real shared fixed-draw intake; the fixture applies only the original animation bound. */
export async function admittedSheepBody(product:Pick<ShardFolder,'file'|'json'|'slug'>=admittedSheepFolder()):Promise<CrowdBody> {
  const rows=await product.json<CrowdBodyRows>(liveHerdFiles.crowd.json),draws=fixedDraws(product,rows.draws);
  await draws.load();
  const geometry=draws.handle(liveHerdFiles.crowd.binary).take();
  if(geometry.boundingSphere===null)throw new Error('Missing admitted sheep bound');
  geometry.boundingSphere.radius=rows.radius;
  return {geometry,pivots:rows.pivots,parts:rows.parts};
}
