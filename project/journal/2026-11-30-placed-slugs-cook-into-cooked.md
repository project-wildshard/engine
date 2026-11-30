# 2026-11-30 Placed slugs cook into wildshard-cooked

Meta RETIRE-PACKS-BUCKET RP3 (J555). Every staging page release ran `release-placed-ready.mjs`, which cooked the signed
placement's extra heads (an author's upload placed after the cut) into the packs bucket's `index/<build>/` and `loose/`,
and read readiness from `packs.wildshard.io`. That was the last writer there on every release (11-30 10:30 UTC).

Now it cooks with the checkout's recorded cook version into `wildshard-cooked` (`R2_COOKED_*`), in the J545 layout the page
already reads a placed slug from (`cookedZones.ts`, by the placement's shard version), and checks the index at
`cooked.wildshard.io` with staging's Origin: `cookedIndexProblem` wants this zone, shard version, cook and upload, a passing
check and both tiers' entry manifests. `COOK_STORE_DIR` cooks into a folder and reads readiness from it.

Local proof against the live staging placement file (serial 129) and a folder store: mossgate 0.1.25, mirror-salt 0.0.9 and
glowfen 0.0.8 cooked to `shards/<slug>/common/` and `shards/<slug>/<v>/cooks/1.37.0/<cookHash>/index.json`; 86 files,
nothing under `index/` or `loose/`.
