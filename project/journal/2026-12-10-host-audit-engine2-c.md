# HOST-AUDIT, second engine lane, third session (2026-12-10, lane ha-engine2)

Phase A's leftovers (HA5, HA27, HA3, HA2's D check) and a check of
HA16's done-when, beside `ha-engine` (releases, the format pin). Started
04:19 UTC; engine main freezes at 12:00 for the v0.1.135 cut.

## HA5: the server grapple loads only where a zone declares it

- `simulation.ts` imported `installDeclaredGrapple`, which imported the
  grapple tool statically, so every data cell's server loaded the tool.
  A sim builds synchronously, so the load moves one step earlier:
  `prepareSimMechanics(shard)` (`shardfile/simMechanics.ts`) imports the
  tool only when a `state/modes` grapple row carries its profile and
  hooks, and the host lends it as `ShardfileSimPorts.mechanics`. Named
  for mechanics, so the next declared host loads the same way.
- The three hosts that build a sim prepare first: `openDataCell`, the
  bake worker, `ring-step-paths`. The decision harness does too.
- A declared grapple with no prepared host refuses by name rather than
  install nothing quietly: a host that forgot the step finds out at once.
- The native `grapple` assembly case is already async; it now imports
  the tool inside its own case.
- The host ruler refused any `import()` in `nativeAssemblyHosts.ts`. It
  now reads one shape, `const { a } = await import('x')`, as that
  case's own imports; any other shape still refuses.

## HA5: the shelter proof is generic, and green again

- `pine-shelter-contract.yml` and `test/pine-shelter-fuel.proof.mjs`
  are `shelter-contract.yml` and `test/shelter-contract.proof.mjs`. The
  proof takes the zone (`--zone <slug>` or `SHELTER_ZONE`); the job's
  `zone` input defaults to the one pinned zone that ships herd shelter.
- The job had been red for a while and nobody saw: report-only with
  `continue-on-error`, so the run read "success" while all three
  criteria threw (`serverReadsFile` left `outputDescriptor`, the v2
  shelter guest wants the world's module loan, the herds want their
  skin rigs). Now it reads the room's server inputs as the cook packs
  them and takes the guest from an opened world's host. All three pass
  locally in 11 s, with the journal's old numbers (first shelter at
  tick 33000, 50 herds at peak).
- The roster criterion named one bear variant and its stats. It now
  picks the first declared variant of a standing kind that drew no body
  at boot and checks the body against its own declaration (health via
  `speciesHealth`, label, rarity), so it reads any zone.

## HA27: the pinned return projections on 2.0

- The four frozen return projections (two harness fixtures and the two
  made-up marsh programs) were keyed on an `abi '1.0'` input row and
  carried a `legacy` row and a `witness` beside the v2 candidate: the
  dual compile from before ABI 1 went. Their callers now pass `'2.0'`
  rows, and they are refrozen with sharddev main's compiler
  (`WS_FREEZE_GUESTS=1 WS_SHARDDEV=...`); the old four pins are gone.
- A pin is now `{ script, candidate, binary }`: the freeze tool writes
  no `legacy` or `witness` and `pinnedReturnProjection` returns none.
- The v2 bytes moved a little (sharddev's compiler moved since the
  first freeze); layout, pages and IO are the same, and the 30 test
  files that read script guests pass.

## HA5: the shop proof went home

- `worker-client-pine.mjs` (the shop, pitch bolts and ghost-stag finish
  proof that `worker-client-proof --play` ran) is shard-pine-hollow's
  `src/scripts/pine-economy-proof.mjs` now (`f124fcd` there), a
  standalone script that launches its own Chromium against an engine
  page: `--base=<url> --engine=<engine checkout>`. Its paid save still
  runs engine source in that checkout, since the sdk exports no
  population roster. Deleted here, and the play dispatcher's entry
  with it. Not run in a browser on either side this session.

## HA3: two fallbacks no pinned shard reads any more

Checked against every pin in `out/` (`hasFile`, `client/plan`,
`world/days`):

- The wildlife synthesis (`withDeclaredWildlife`, `WILDLIFE_FILES`):
  the one pin that ships the wildlife files now declares its own
  `population.wildlife` row, and a plan naming the row always kept its
  own. So the synthesis ran for nobody. Gone, with its test turned
  round: files alone stand no population.
- The forest weather's sky clock (`forestClock`): two pins ship the
  forest weather file. One carries no clock in it; the other has a
  `world/days` row, which `sectionWorld` reads first (or a `day.*` host,
  which skips the clock anyway). Gone. The file's storm rows stay: the
  weather host still reads them.

## HA2: the D check

Format deleted eleven names (page kinds `boss.held`, `boss.spawned`,
`held.claims.enter`; section `world/field`; module `waterField`;
families `actors/projection.json`, `actors/creature-install.json`;
hosts `population.mixed/.poses/.reactions/.settle`). Engine still named
four of them in two places:

- `clientPlan.ts` kept a `RETIRED_KINDS` refusal "until the format
  deletes them". Format 0.101 (the pin) has deleted them, so its
  admission refuses an unknown kind first and the guard could never
  fire. Gone, with the `LiveKind` narrowing it needed.
- `client-kit-entry.test.ts` put an `actors/creature-install.json` file
  in its product; nothing read it.

Now no engine source, test, fixture or doc outside `project/` names any
of the eleven.

## HA3: the third comment sweep

The zone-words baseline stood at 415 names in 143 files. The sweep
took the 118 files nobody had changed on origin/main in the last eight
hours and rewrote every zone name in their comments, with the earlier
sweeps' rules:

- A measurement's zone is "one zone" / "a second zone", kept apart
  within one comment (a run of `//` lines counts as one comment).
- Plan tags keep only their row id (`MSZ9b`, `MZ31`, `NB4`, `PH-L8`).
- Jake's quoted lines keep his words, the zone in brackets.
- Paths and JSDoc examples use `<slug>` or "the shard's".
- Where "pine" meant the tree, it became "conifer" or "needle".

No code token changed. A scratch check stripped each file's comments
(vite's `parseSync` spans) and compared the result with the file
before the sweep: all 118 are identical.

After `--prune`: 85 names in 26 files. What is left, and why:

- 84 names in 25 files changed on main in the last eight hours.
  Another lane may be editing them, so they wait for the next sweep.
- `treeSet.ts`'s `'pine_bark'`: a texture-set name in code, not a
  zone. It is a false positive and stays.

Three commits, by area (the journal hook wants a line in each):

- batch 1: 58 files in client app, engine and game (not grid or
  shardfile).
- batch 2: 34 files in client game grid and shardfile.
- batch 3: 26 files in server and shared, with the pruned baseline
  and this section.
- batch 4: 15 of the 25 held files, once their main edits had landed
  (same rules, same identity check: all 15 identical). Baseline 85
  names in 26 files to 21 in 11. `streamedCover.ts` keeps its one: a
  `far` and a `reach` in code, a line apart.

## HA27: the profilers' v1 names

`cell-profile.mjs` and its test still sorted frames by `scriptAbiV1` (no
such file) and `ws_read` (no v2 import carries it). Both gone. What a
grep for v1 names still finds in engine: the refusal tests, the
decision row type that still admits an `abi '1.0'` row a v2 runner
carries (`server/engine/script/decision.ts`), and about twenty test
fixtures that key frozen decision compiles on `'1.0'` rows. Those last
are the same refreeze as the projections, row by row; not done here.

## HA16: checked, not met

Done-when: "the view hosts are gone; Pine and DW views run on H9".
On engine main and the pins, none of it has started:

- The three view hosts stand on main: page kinds `page.life`
  (`population/pageLife.ts`), `quest.views` (`quest/questPageViews.ts`,
  168 lines) and `world.ambient-life` (`shardfile/clientAmbientLife.ts`
  with `ambient/*`, about 380 lines).
- Format 0.101 (the pin) neither deprecates nor replaces them.
- The pins declare them: the forest zone ships `page.life` and
  `quest.views`, the island ships `world.ambient-life`. Neither ships a
  `view.program` row for that motion.
- The H9 view lane itself is ready (`script/viewLane.ts`, the
  `view.program` client row, object and draw loans, HA7's view
  commands), so the engine has nothing to build first.

What is missing is the row's F, Z and D steps: format deprecates the
three kinds (and `actors/page-life.json`, the ambient-life file); each
of the two shard repos writes its motion as a v2 view program and its
creatures as G8 rows (HA15); after both re-uploads, engine deletes the
three hosts.
