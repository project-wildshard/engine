// G798 / GS2: the app-wide generated source tables (the GS1 inventory in
// project/archive/2026-10-27-generators-spike.md), one registry row each. A row names its outputs, the input
// globs that feed them and how they are made: `generate` returns every output's text from plain producers (no Vite
// plugin, no virtual module, no shard build, G799); `run` drives a producer that writes its own outputs and has its own
// --check. `pnpm gen:source` (src/scripts/gen-source.mjs) runs them; the pre-commit hook and CI select them by input.
// GS3: each row owns its committed outputs, checked by the exact registry census. These plain formatters never build
// native assets, read discovery modules or depend on ignored intermediate tables.
import { matchesGlob } from 'node:path';
import { pathToFileURL } from 'node:url';

/** @typedef {{ readonly id: string; readonly outputs: readonly string[]; readonly inputs: readonly string[]; readonly committed: boolean;
 *   readonly generate?: (root: string) => Promise<Readonly<Record<string, string>>>;
 *   readonly run?: (root: string, check: boolean) => void; readonly note?: string }} SourceGenerator */

/** @param {string} id @param {string} script @param {string} input @param {string} output @param {string} source @returns {SourceGenerator} */
const starter = (id, script, input, output, source) => ({
  id, outputs: [output], inputs: [input, script], committed: true,
  generate: async root => ({ [output]: (await import(pathToFileURL(`${root}/${script}`).href))[source]() }),
});

/** @type {readonly SourceGenerator[]} */
export const SOURCE_GENERATORS = [
  {
    id: 'title-asset-urls', outputs: ['src/scripts/title-assets.generated.json', 'index.html'], committed: true,
    inputs: ['public/assets/title/*', 'src/scripts/title-assets.mjs', 'index.html'],
    generate: async root => (await import(pathToFileURL(`${root}/src/scripts/title-assets.mjs`).href)).titleAssetTables(root),
  },
  starter('starter-arm-clips', 'src/scripts/gen-starter-arm-clips.mjs', 'src/client/game/systems/viewmodel/armAliases.json', 'src/client/game/systems/viewmodel/clips.generated.ts', 'starterArmClipsTableSource'),
  starter('starter-weapons', 'src/scripts/gen-starter-weapons.mjs', 'src/shared/game/weapons/starterBow.json', 'src/shared/game/weapons/starter.generated.ts', 'starterWeaponsTableSource'),
  starter('starter-bag', 'src/scripts/gen-starter-bag.mjs', 'src/shared/game/bag/starterItems.json', 'src/shared/game/bag/starter.generated.ts', 'starterBagTableSource'),
  starter('starter-effects', 'src/scripts/gen-starter-effects.mjs', 'src/shared/game/systems/effects/starterRows.json', 'src/client/game/systems/effects/starter.generated.ts', 'starterEffectsTableSource'),
  // Shard composition and runtime closure belong to sharddev's product build.
  // Pin installation and gen:inputs own boot audio and transport tables.
  {
    id: 'ktx2',
    outputs: ['src/client/engine/boot/ktx2.generated.ts'],
    inputs: ['src/scripts/ktx2-engine-map.json', 'src/scripts/ktx2-tables.mjs'],
    committed: true,
    note: 'the encoder publishes its activated common mappings beside assets; the plain table needs no native encoder',
    generate: async root => ({ 'src/client/engine/boot/ktx2.generated.ts': (await import(pathToFileURL(`${root}/src/scripts/ktx2-tables.mjs`).href)).engineKtx2TableSource(root) }),
  },
];

/** The rows any of `paths` (repo-relative) touches: a changed input selects every row whose outputs it can change, and a
 *  changed output selects its own row (a hand edit is regenerated or refused).
 * @param {readonly string[]} paths @returns {SourceGenerator[]} */
export function selectSourceGenerators(paths) {
  if (paths.some(path => ['src/scripts/source-generators.mjs', 'src/scripts/gen-source.mjs', 'src/scripts/committed-source-tables.mjs', 'src/scripts/git-source-view.mjs'].includes(path))) return [...SOURCE_GENERATORS];
  return SOURCE_GENERATORS.filter(row => paths.some(path => row.outputs.includes(path) || row.inputs.some(glob => matchesGlob(path, glob))));
}
