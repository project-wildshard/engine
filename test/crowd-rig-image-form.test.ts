// QA 12-06 row 1: a page whose GPU the KTX2 probe vetoed reads images (`gpuFiles.ts`), so it reads a crowd's rig file
// itself, never its cooked KTX2 GLB. Nalati's sets named its phone rig `sheep.phone.rigged.glb` by its `.t512-` file alone
// and the build wrote no copy of the rig at its URL, so the image-mode phone 404ed it and died on "Crowd rig failed".
// For every pinned shard (read by slug from its built product), each crowd's rig, at the name each tier asks for
// (`crowdRigFile`), must be a mount of the product that a set of that tier lists or the build writes loose (`looseMount`),
// as the build's cook (`defaultCookTiers`: the desktop KTX2 and the phone's 6x6 encodes) lists and publishes it.
// oxlint-disable-next-line import/no-nodejs-modules -- The guard reads the pin list and each pinned product's index.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { builtFolder } from '../src/test/game/builtFolder';
import { folderTarball } from '../src/cook/game/folderTarball';
import { defaultCookTiers, looseMount, openShardfile, preparedShardHalf } from '../src/cook/game/shardCook';
import { crowdRigFile } from '../src/client/game/looks/riggedHulls';

// HOST-AUDIT HA15 (lane f114-pins2): a species actors file, or a crowd body (Nalati r27's `look/crowd-bodies/sheep.json`),
// whose `page.world.hull` the page reads the same way
const ACTORS = new Set(['@wildshard/format/speciesActorsFile#SpeciesActorsFileSchema', '@wildshard/format/speciesActorsFile#CrowdBodySchema']);
interface IndexRow { readonly kind?: string; readonly path: string; readonly jsonSchema?: { readonly $comment?: string } }
interface ActorsFile { readonly page?: { readonly world?: { readonly hull?: string | null } } }

/** Each pinned shard's crowd rig files, as the page reads them (`wildlifeFeature.ts`: the actors file's `page.world.hull`). */
function crowdRigs(): { readonly slug: string; readonly folder: string; readonly hulls: readonly string[] }[] {
  const pins = (JSON.parse(readFileSync('test/pins/shardfiles.json', 'utf8')) as { shards: readonly { slug: string }[] }).shards;
  return pins.flatMap(({ slug }) => {
    const folder = builtFolder(slug), index = JSON.parse(readFileSync(`${folder}/shard.json`, 'utf8')) as { files?: readonly IndexRow[] };
    const hulls = (index.files ?? []).filter(row => row.kind === 'json' && ACTORS.has(row.jsonSchema?.$comment ?? '')).flatMap(row => {
      const hull = (JSON.parse(readFileSync(`${folder}/${row.path}`, 'utf8')) as ActorsFile).page?.world?.hull;
      return typeof hull === 'string' ? [hull] : [];
    });
    return hulls.length === 0 ? [] : [{ slug, folder, hulls }];
  });
}

it('a KTX2-vetoed page can read every crowd rig of every pinned shard', async () => {
  const shards = crowdRigs(), tiers = await defaultCookTiers();
  expect(shards.map(shard => shard.slug)).toContain('nalati-grasslands');
  const missing: string[] = [];
  let cooked = 0;
  for (const { slug, folder, hulls } of shards) {
    const shard = openShardfile(folderTarball(folder));
    const mounts = shard.cook?.mounts ?? [];
    const rigFiles = new Set(hulls.flatMap(hull => [crowdRigFile(hull, 'phone'), crowdRigFile(hull, 'desktop')]));
    // only the rigs, the discovery document (its KTX2 table) and no image blob: the cook lists and publishes each mount on
    // its own, and encoding the zone's every texture would take minutes
    const kept = mounts.filter(row => rigFiles.has(row.url) || row.url === `/shardfiles/${slug}/discovery.json`);
    const cook = shard.cook === undefined ? undefined : { ...shard.cook, mounts: kept };
    const index = { ...shard.index, files: shard.index.files.filter(row => row.kind !== 'image') };
    const half = await preparedShardHalf({ ...shard, index, ...(cook === undefined ? {} : { cook }) }, (_url, bytes) => bytes.length, slug, tiers);
    const held = new Set(kept.map(row => row.url));
    for (const tier of ['phone', 'desktop'] as const) {
      const listed = new Set([...half.folderRows(tier, 'whole'), ...half.mountRows(tier, 'whole'), ...half.folderRows(tier, 'entry'), ...half.mountRows(tier, 'entry')]
        .map(row => row.url.split('?')[0] ?? row.url));
      for (const hull of hulls) {
        const file = crowdRigFile(hull, tier);
        if (!held.has(file)) missing.push(`${slug} ${tier}: ${file} is no mount of the product`);
        else if (!listed.has(file) && !looseMount(file, half)) missing.push(`${slug} ${tier}: ${file} is neither listed nor written loose (a page that reads images 404s it)`);
        // and a page that loads KTX2 reads the table's form, which its tier lists
        const ktx2 = half.ktx2Table[tier][file];
        if (ktx2 !== undefined) cooked++;
        if (ktx2 !== undefined && !listed.has(ktx2)) missing.push(`${slug} ${tier}: ${file}'s KTX2 form ${ktx2} is not listed`);
      }
    }
  }
  expect(missing).toEqual([]);
  // the case that broke: a rig the cook gave a KTX2 form (Nalati's sheep holds its atlas as an image)
  expect(cooked).toBeGreaterThan(0);
}, 180_000);
