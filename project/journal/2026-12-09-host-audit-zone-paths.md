# HOST-AUDIT HA5, the zone paths (2026-12-09, lane ha-engine2)

HA5's done-when says no engine path names a zone. Seventeen of them
were tools, workflows and trailer data under `src/scripts/` and
`.github/workflows/`. The coordinator's rule: a generic tool takes a
zone argument and gets a generic name, a one-zone tool goes to its
shard repo, a dead one is deleted. What each one turned out to be:

## Generic, renamed

- `brasscap-export.mjs` (+ `.d.mts`) is now `corpus-export.mjs --zone
  <slug>`. Nothing in it was Brasscap's except the slug, the repo URL
  and one floor commit. The repo URL already sits in the pin, and the
  floor moved into the pin as `floor`, so a re-export keeps it. The
  Brasscap pin's `about` names the new command. The corpus test only
  changed its import.
- `memory/iphone/release-driftwood.mjs` is now `release-route.mjs`:
  read one zone's route-bench output and table it. The suite
  (`release.mjs`) names the zone (`--route-zone`, default the same
  zone as before). The history row keeps its `driftwood` key and
  folder, so the next release still compares with the rows in meta's
  history.jsonl.
- `driftwood-fps.yml` is now `fps-nightly.yml`. Its body named no
  zone. `nightly-mini.mjs` dispatches the new file and `main-watch`
  reads its runs. The run-name and the artifact name did not change, so
  main-watch's parser and its test stay as they were. One cost: the
  first night under the new file finds no earlier green night to
  compare p95 with (GitHub lists runs by workflow file). It is report
  only (GATE false), so that night just prints no comparison.

## Trailer shots: one file per trailer, not per zone

The eight `trailer/shots/<zone>.mjs` files hold more than numbers.
They are in-page JS, tick functions and creature regexes, and they
import `./lib.mjs`. A shard repo has no path to the engine's trailer
lib, and the shots call engine page internals (`weapons.tryFire`,
`lockSys`), which change with the engine, not the shard. So the honest
home is the trailer they were shot for: `shots/alpha-2.mjs`, one block
per zone. Each block keeps its own light and helpers, and the zone
notes stand at the block's head. Loading the old eight and the new file
gives the same 39 shots, field for field (in-page strings differ only
in whitespace). Use `--shots alpha-2 --only <name>`. docs/trailer.md,
capture.mjs's usage and the trailer test follow.

## Deleted

- `worker-client-pine-durable.mjs`, `-grid.mjs`, `-import.mjs`: no
  package script, workflow, doc, test or other script runs them. They
  only import `paidSave` from `worker-client-pine.mjs`.

## Left, to move to shard-pine-hollow

- `worker-client-pine.mjs` is live: `worker-client-proof --play` runs
  `pineEconomy` on every full play. It only makes sense for Pine (its
  shop, pitch bolts, the ghost stag), but it plugs into the engine's
  page harness and imports engine source, so it cannot run from the
  shard repo as it stands.
- `pine-shelter-contract.yml` (+ `test/pine-shelter-fuel.proof.mjs`)
  is a daily report-only job. It is Pine's numbers through engine
  source imports. shard-pine-hollow's `pine-population-contract.yml`
  already plays the 60000-input rain criterion against the installed
  engine. The other two criteria need a port to installed-engine
  exports, which is more than a move.
