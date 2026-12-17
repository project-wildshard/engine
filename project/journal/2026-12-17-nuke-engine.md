# Nuke engine: the clean-room audit's safe rows

Jake: "nuke nuke nuke delete delete delete". The meta clean-room audit
(`docs/plans-jake/support/host-audit/NUKE-LIST.md`, engine section)
listed dead weight; this lane re-checked each row on main and deleted it.

- Calibration history: `budgets/calibration-reports/` (13 files) and the
  two `budgets/calibration/m5-*` snapshots. Nothing reads them; the
  chunk guard already called them history. The zone-words path list
  shrank by the 11 zone-named reports (`--prune`), and their
  no-binary-json entries went too. The re-record approval files still
  name them as sources, which is fine: they are records, not inputs.
- `test/engine-lift-disposition.json` (16k lines): only an exclusion in
  `retired-zones.test.ts` named it. Git history keeps it.
- One-off scripts: 82 files under `src/scripts/` (6.5k lines) that no
  tracked file outside `project/` names, by file name or by stem:
  the `*-proof.mjs` receipts, probes, shot scripts, the two
  `vitest-push*.config.ts` no gate loads, `lint-fast.mjs`, the node:test
  files under `src/scripts/test/` that no runner includes, and the
  `.d.mts` beside each. The three shell tools were checked first:
  `boot-temp-warn.sh` is no longer wired into any hook, `timelapse.sh`
  has no tracked screenshots to assemble, and `iphone-mem-reading.sh`
  is superseded by `src/scripts/memory/iphone/`. Kept: `ha24-zone-walks.mjs`
  (live), `cook-worker.service` (a pointer), `agent_marker.py` and
  `colour_shift.py` (Python imports name them).
- Fixtures: `test/fixtures/animal-pose/` and seven loose fixtures nothing
  names, the three `test/*.proof.*` no runner names, and five
  `test/fixtures/dedicated/*Entry.ts` builds no workflow or script
  names. Kept: `test/manual/*.proof.mjs`, deliberate hand-run proofs
  with their run line in the header.
- Workflows: local-link, server-tape, hover-contract and server-herd,
  with the two entry fixtures only server-tape and server-herd built,
  and the macos-smoke-probe workflow, script and test (its one probe
  passed on 11-18 and nothing has run it since). box-probe stays: two
  workflows and box-ops point at it for the Tailscale setup.
- Orphan modules nothing imports, with their export keys and the empty
  port-shares generator row; `decision-legacy-lines.mjs` was a copy of
  sdk's.
- Inventories: entries naming files that are gone, in test-folders,
  check-paths.allow (entries whose file no longer holds the path),
  the generated-import and generated-source debt lists, engine-sides,
  no-binary-json and runtime-performance (now an empty sites map; the
  platform ratchet refuses a removed file, so the file stays). Paths
  ignored and generated at build time (`*.generated.*`) were kept.
  The chunk guard no longer skips the deleted calibration folder.
- The host register moves the deleted population projection to dropped.

## Jake's decisions, same day

Jake answered the audit's open rows: "leave drafts." then "the rest sure
can go." Old browser saves keep migrating until 2027-01-16.

- Crossroads memory rig: `src/scripts/crossroads-rig/` and
  `app-build/crossroadsRig.ts`, staged by hand and shipped by no build.
  The no-junk build check keeps refusing videos and drops its rig arm.
  The crossroads proof page (`test/crossroads`) is a separate tool and
  stays.
- Nightly FPS job: `fps-nightly.yml` never ran since 12-09; it waited on
  the Mac mini's launchd job. Gone with `fps/nightly.mjs`,
  `fps/nightly-mini.mjs`, their tests and main-watch's fps reader. The
  hand-run fps tools (`fps/table.mjs`, `batch.mjs`, ...) stay.
- Frozen "before" copies: the `*-before` fixtures of refactors that
  shipped (motor, allocator, aim assist, cascade cull, half float,
  client script bridge) and the `original*` oracles the host-audit ports
  left behind, with the tests that only proved new equals old
  (aim-assist, cascade-cull and client-script-bridge values,
  grid-ledger-index and its recorded sequence). The motor file keeps
  its one test that reads engine sources, not the old copy.

## The rest of the safe and check rows

- Dependencies: the seven pglite extensions nothing loads and
  `@valibot/to-json-schema`, which engine never imports (the format
  package brings its own), removed with `pnpm remove --lockfile-only`.
- Exports nothing reads, in engine or its consumers: nine one-liners
  and `tableReadsWorld`. Kept: the page view source lists (they carry
  the doc shard authors read), `hostClimateProgram` (a shard probe
  imports it by path), `attachClassicDepth`, `libraryLights`,
  `librarySocket` and `SLAB_FACINGS` (named in docs), `coinsFor` (its
  file's doc and imports hang on it), and the merge `.d.ts` types.
- Test-only modules: `legacySlotMigration.ts`, `boot-pack-parts.mjs`
  and `app-build/audioPacks.ts`, each reached only from its own test,
  with that test and its export key. Kept: `release-report.mjs`,
  `ship-zone-entry.mjs`, `memory/vertex-census.mjs` and
  `memory/iphone/warm-return.mjs` (hand-run tools with a usage line),
  `gen-api.mjs` (the hand-run doc generator), `blenderArea.ts` (sdk's
  blender export loads it by path), `shard-net-lines.mjs`,
  `readinessEdges.ts`, `approachFolderInputs.ts` and
  `entryReadPrefetch.ts` (their tests are shared with live modules, so
  removing them means reworking those tests).
- Export keys: 243 of 1,234 `exports` keys that no repo imports by
  specifier (engine itself, sharddev, api-server, shard-format and
  every `shard-*` checkout), after also keeping the keys sdk maps
  under `./internal/engine/` and `./headless/`. Only map lines go; the
  files live on through relative imports.
- Fix: `memory/webkit-ledger-ratchet.json` came back. `memory/ci.mjs` and memory-armed.test read it by a templated name (`${mode}-ratchet.json`), which the name scan missed.
- Docs: the done engine-test-publication and loading-review-repairs
  plans, `docs/testing-engine-candidates.md` and `docs/reviews/` moved
  to `project/archive/`. Kept: blender-practice and the image review
  (the mockup-to-model skill names them), `docs/design.md` and
  `docs/prd.md` (skills and dev.md name them), and the split-combat,
  engine-import and preview-cd plans (their State lines still say in
  progress or draft; the plan desk decides).
- Kept on check: the lint files copied from sdk (engine's own oxlint
  plugin still loads every one), and the two staging-smoke browser
  tests (deliberate hand-run proofs with their run line; the runner
  file also holds ungated tests).
- Fix: the three browser admission proofs came back. `src/test/browser-adapter.test.mjs` runs them as `${name}-proof.mjs`, another templated name the scan missed. After both reds, every deleted file's stem was searched again in src, test, workflows and hooks.
- Fix: `@valibot/to-json-schema` came back (the npm artifact copies it from engine's own node_modules), and three test-folders keys came back: two made-up scenario names and `test/shard-headless.test.ts`, which local-gate-scenarios uses as fixtures though no such files exist.
