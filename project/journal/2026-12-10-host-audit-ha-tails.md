# HOST-AUDIT tails, lane ha-tails (2026-12-10)

The leftover tails of HA5 (paths naming zones), HA27 (decision fixtures
on `abi '1.0'`) and HA6's D step (homes for the look sections' leftover
fields), beside `ha-engine` (the v0.1.135 cut, the format pin) and
`ha-pine`. Started 09:30 UTC; engine main freezes at 12:00.

## HA27: decision fixtures on 2.0

What still keyed a frozen compile, or carried a script row, on `'1.0'`:

- Four decision pins (`compileDecisionScripts`) were compiled from
  `'1.0'` rows. Two had no caller left (the skitterer's v1 build, which
  the parity test no longer runs, and the native-body test, already on
  2.0); two were live: the params witness in
  `return-projection-params.test.ts` and the marsh spawn in
  `quest-spawn-capability.test.ts`. Those two pass `'2.0'` rows now and
  are refrozen with sharddev main's compiler (`8ed96e3e`); all four old
  pins are gone. The params test pages its row on the v2 template's own
  module, as a 2.0 return row must (`admitReturn`).
- `SKITTERER_ROW` and the parity test's row are `'2.0'`: callers that
  spread `abi: '2.0'` over them read the same pin key.
- The made-up marsh return programs and the return-group snapshot were
  SDK outputs carrying an ABI 1 witness and a `'1.0'` script. Only the
  declaration (marsh) or the v2 candidate (group) was ever read, so each
  is now `abi '2.0'`, its module the v2 artifact (or none), its witness
  bytes dropped; `runtime-manifest.json` records the new size and sha
  and says why. A scratch compare held every other field identical.
- `quest-runtime.json`'s lead program (bytes empty, never run) is
  `'2.0'`; the two tests that pin its canonical hash take the new one.
- The wire-document test's row is `'2.0'`.

Left on `'1.0'`, on purpose:

- The refusal tests (`decision-sim-lane.test.ts`'s two `abi: '1.0'`
  host rows) and the `compileScript` (ABI 1 module) pins they and the
  spawn fixtures feed.
- The spawn script's `v2` shape (`spawnV2Cell.ts`, `badModules.ts`,
  `spawn-script-v2-queries.test.ts`): a `'1.0'` descriptor naming an
  ABI 1 module in `bytes`, with the v2 artifact beside it (WASM-HOST
  H26). Turning the descriptor to `'2.0'` makes the decision host load
  the ABI 1 bytes as v2 and refuse. No pin ships this shape: every
  pinned spawn script is `'2.0'` with empty `bytes` and its module lent
  raw. So this shape is dead for products, and its D step is a format
  plus engine delete (the `v2` spawn field and its `OwnedSimBatchV2`
  path, or its move onto the raw-loan shape), not a refreeze.
- `originalBalbalRows.json`: a frozen pre-migration oracle whose point
  is the ABI 1 artifact.
- The brasscap corpus (`test/fixtures/corpus/`): an export of an older
  shard build ("do not edit by hand"); its `sim/scripts.json` row is
  `'1.0'`. The current pin of that shard ships `'2.0'`, so a re-export
  (`corpus-export.mjs`) moves it.

## HA5: paths that name a zone

513 tracked paths outside `project/` named a zone (the zone-words
guard's word rule run over paths): 300 in `test/fixtures` (141 of them
one corpus folder), 63 in `test/proof`, 42 in `test/parity`, 13 in
`test/pins`, 12 in `test/shards`, 12 in `budgets`, and 71 test files.

- Batch 1: the 71 test files, named for what they test (the verb, the
  fight, the mechanic) rather than the pin they load. Where two pins'
  tests split one case (`native-assembly-host-sections-*`,
  `physics-*-headless`, the two room fights) the zone gave way to its
  biome or its boss. Every reference outside `project/` moved with the
  name: the CI and timing lists, `test-folders.json`, the boundary
  workflow, comments, the CI fixtures that quote test names. A test's
  body is unchanged; it still loads its pin by slug.
- Batch 2: `test/fixtures` outside the corpus, 159 paths. 21 had no
  reader anywhere (no import, no path, no glob; checked by stem): dead
  oracles, provenance files and old builds, deleted. The other 138 are
  renamed with one rule so a pin's fixtures stay together: the zone's
  slug or name becomes its biome word (plains, forest, island, desert,
  cliff, tower, mesa, bog), in file and folder names alike; the corpus
  export helper is `corpusExport.ts`. Every import (extensionless ones
  too), path string, tsconfig and lint list moved with them;
  typecheck and the 80 test files that read them pass.
- Batch 3: the corpus copy is `test/fixtures/corpus/mesa/` (and
  `mesa.pin.json`); `corpus-export.mjs` takes `--as <name>` for the
  folder now and refuses without it, so a re-export can't bring the
  slug back. Its tree hash is over paths inside the folder, so the pin's
  numbers hold. One path inside still names the zone: the build's own
  `mounts/shardfiles/<slug>/discovery.json`, which is the product's
  layout and in its hash. The six proof folders under `test/proof/`
  take their biome word (`nativeCompatibility` takes the folder);
  `test/shards/` (12 files, no reader left) is deleted. 51 test files
  that read them, and typecheck, pass.
- The ruler: `zone-words-guard.mjs` (full lint) now also holds tracked
  paths outside `project/` to a shrink-only list,
  `zone-words-guard.paths.json`; a new zone-named path fails, `--prune`
  drops the gone ones. 513 paths at the start, 68 listed now.
- What is left, and why it isn't a rename: every one is a record keyed
  by a product's slug, written by a recorder that looks it up by that
  slug. 42 parity baselines (`parity/record.mjs` writes
  `<shard>.<tier>.json` per lane and reads it back by product), 11
  calibration reports and one ceiling-source file under `budgets/`
  (their re-record tools and `budget-ceilings.mjs` read them by slug),
  13 released-save pins (`test/pins/saves/<slug>*`, read by readdir but
  each a release's record of one zone), and the corpus build's own
  `mounts/shardfiles/<slug>/` (inside its hash). Renaming them means a
  slug-to-word table in engine code, which is worse than the path. The
  real move is one decision away: the shard repo owns its parity
  baselines, calibration and save pins, and engine fetches them by pin
  as it fetches the product. Not done here.
- Main went red on 2a09457c1 (CI 48519159957): three tests built a
  fixture name at run time (`fixtures/wasm/${name}.wasm` with the name
  in a list, `saves/${name}.json`), so neither the path rewrite nor my
  run of the tests whose text changed caught them. Fixed forward by
  naming the renamed files in those lists; the red run's full suite
  failed on those three files only.
