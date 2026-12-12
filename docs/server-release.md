# Dedicated server release CI

The `server-release` workflow implements E7.2c's producer half. It builds
the dedicated target, attaches its immutable archive to a GitHub Release,
then advances one signed channel object in `wildshard-releases`. It does not
contact the VPS. C21's running poller checks the archive and preloads packs
before the grace; C24 keeps the old bundle and its signed file on failure.

A main push qualifies for staging only when **both** `ci` and `ring-1`
have succeeded for that exact main SHA. Completion of either workflow
wakes the producer. A pending companion workflow leaves publication to
its completion event. PR and fork events cannot enter the signing job.
An unrelated or older completed build cannot displace a newer channel.

**Every channel signs packs-first (Jake, 2026-11-10).** Jake, 2026-11-10: "staging
needs to be healthy. we can't show these half-assed, half-open,
half-closed failure states," and then: "We should make sure that
staging and prods have these checks, so we never switch a build whose
files aren't uploaded." The running server loads the named build's server book and parts
before its grace, and stays on its old build while they are missing. So a
staging file that names a build with no book strands the server, the page
and every doctor check behind it (serial 63 named `b721769` while its book
was 404 and the server sat on `a8144a5`). Before signing a staging or
production file, `publish.mjs` reads `assets/spawn/server-<build>.json` from
`cooked.wildshard.io`, heads every grid part it names there, and reads each
pinned zone's cooked index and server pack at the cook the release names
(RETIRE-PACKS-BUCKET RP7, D1: a release that names no cook holds, and
signing needs no packs bucket credentials). If any is missing the run
reports `held`, with a notice, and the channel keeps naming the last build
whose packs are published. For a production tag, publish
the packs and then re-run that tag's server-release run.
`test/server-release-ci.test.ts` proves held and published on both
channels, and the forward-only alignment, against a real S3 boundary.

Before production signing, the exact candidate also boots every head the
production catalogue currently advertises and advances each room by 600
ticks. Any refused head or a catalogue change during the replay blocks
signing. The `production-play` workflow artifact records the verdict.

The order is: publish the build's server book and parts (the staging
page/pack publish), then sign the release file (this workflow), then the
server moves (its poller preloads, counts down 60 s and restarts), then
alias the staging page to the same build. If a step fails, the previous
signed file stays live and the server keeps serving it.

Release readers verify the signature over the full body, validate known
fields and accept additive fields (QA58). If a running older poller
rejects an additive field after preloading, verify the signed bundle
and confirm the room count is zero. Restart the affected room service
through the existing allowlist. Its startup pull verifies and activates
the bundle. Read the exact build and serial from health before aliasing.

**A new build reads its own packs (meta odd-jobs 11-30 row 8, F15).** The
poller used to preload the next build's packs with the running build's
reader, so v0.1.104 refused v0.1.105's zone store (cook 1.33.0, Jake's 2026-11-29 decision:
`release.failed` "Cook object outside its shard version") and production
sat on serial 58 for 45 minutes. A bundle's `bundle.json` now carries
`preload: 1`, and the poller runs that bundle's `main.mjs --preload
<slugs>` (it reads its own kept release's packs into the cache and exits
before a save, port or worker opens). An unmarked bundle keeps the old
in-process read. This protects a move only once the running server has
it: the first release after the fix's build is live.

**Restart verbs.** `node src/scripts/admin.mjs restart staging` (box-ops,
also from a workflow through the box gate). `node src/scripts/admin.mjs
restart production` runs only from the MacBook agents' key (a workflow
and the box gate refuse it), only with nobody seated on production, and
only when `production.json` is signed past the serial `/health` serves.
It restarts `wildshard-server@production`, whose startup pull verifies and
activates the signed bundle, then waits up to 300 s for `/health` to name
the signed serial and build. A bad bundle leaves the old one serving and
the verb says so.

**A placed cell is not a release (SA33).** A new slug the API places on
the grid (SA30) reaches a running `WORLD_CELLS=grid` server through a
second signed file, the placement file (`placementFile.ts`): `channel`,
`serial` and `cells` (`instance`, `slug`, `cell`), signed with the API's
own placement key, never the release key, which vouches for the bundle.
The server reads it at `PLACEMENT_URL` with `PLACEMENT_PUBLIC_KEY` (both or
neither) at boot and each minute, places each new cell on an empty spot,
preloads its pack from this build's book (a cell with none waits for the
next look) and opens it on a worker of its own: no grace, no restart, and
no other cell is touched. `/health` says `placements: <serial>`. With
roads on (`WORLD_CROSSING=worker`, SA34a) it opens instead on the worker of
the open cell nearest it, since a seat crosses only inside one worker, and
every worker's road is told: no void floor over its square, road-level
strips round the grown grid, and walls on the roads that can't hand a seat
in.

## Page release

From the MacBook's canonical engine checkout, the train command cuts the
newest exact green main, runs local QA, prepares the branch, waits for
release CI and runs staging go-live.

```bash
src/scripts/release.sh vX.Y.Z --notes <notes-file>
```

Use `--dry-run` to check the source and cadence before cutting.
A first cut refuses within an hour of the last one (meta LEAN-RELEASE D1).
Repeat `--require <sha>` to select a green main containing every commit
in a coordinated batch.

**The merge-back is green by its parent (Jake, 2026-12-10, "less waiting on
CI").** A release's merge-back commit has no CI run of its own, and the
next cut used to wait for one (15 to 20 minutes) before it had a green
commit that descends from the last tag. Now it does not: a merge-back
counts as the green run of its main-side parent when, read from git by
content and never by its message (`release-gate.mjs` `mergeBackParent`):

- it has exactly two parents, and the second is the commit tag `vX` names
  (X from the merge's own `package.json`), a release-only stamp over a cut
  that is in the first parent's history;
- its diff against the first parent is `CHANGELOG.md` (lines added, none
  removed) and `package.json` (only `version`, set to X), both plainly
  modified with no mode change, and nothing else;
- the first parent has a green full main `ci` run, every other workflow
  there is green (the train checks it, `mainWorkflowRefusal`; repo-kit's
  own check skips a `--from` with no run), and the merge-back has no failed
  `ci` run of its own. A green run of its own wins over the parent's.

Then `release-now.mjs` (`eligibleGreen`) offers the merge-back commit as
the cut, `release-train.ts` takes it with that parent's run as its proof
(the START receipt names both), and the release branch's `ci` and the tag
push's gate reuse the same parent run (`ci-selection.mjs`,
`hostedReleaseProof`; `npm-publish.yml` checks out depth 4 so the shallow
clone still sees the merge-back whole, and there the tag check applies only
when the tag is present). The released tree is the green parent's plus the
two files the kit stamps. A merge-back with any other file or field, a
conflict fixed by hand, a red or missing parent run, or a second parent
that is not the tag's commit is no proof: the cut waits for a green run on
a descendant of the tag, as before. A later green commit that carries more
commits still wins.
Before local QA the train runs `src/scripts/cook-prefill.mjs` from the cut:
the staging page reads every pinned zone at the cut's cook, which the
staging cook writes only at go-live, so a moved cook hash cooks (or, with
`sameOutputFrom`, carries) the missing indexes into `wildshard-cooked`
first, with the keys in `~/.config/wildshard/cook.env`. Without them it
refuses and names the command.
The train starts npm next as soon as candidate QA and the signed staging
alias agree. The live smoke and the zone-entry smoke (Jake, 2026-11-19) continue during publication. It verifies
both immutable client archives and the public npm tarball. Delivery
evidence is under `tmp/release-train-vX.Y.Z`. The local rig keeps its QA
verdict in `tmp/qa-vX.Y.Z-<short-sha>` beside its short Unix socket path.

Run the same command to continue a partial delivery from the same lane
session. It reuses the published branch and any existing exact npm run.
It resumes a held zone-entry tour (Jake, 2026-11-19) from the failed crossings. Tag, production
and npm latest use their normal release gates.
Production go-live starts npm latest: it dispatches `npm-publish.yml`
`publish_final=vX.Y.Z` when npm is behind, records the run and returns
without waiting for it (the page step's 180 s budget). The merge-back
starts a detached check that waits for that run until npm latest names
the tag, then writes `DONE vX.Y.Z npm latest` or, after an hour, a `RED
vX.Y.Z npm latest` receipt meta's Alarms list shows (QA 11-26 row 90,
Jake's 2026-11-23 decision; meta FAST-ENGINE-RELEASE FER37). Alone, blocking:
`node src/scripts/page-release/npm-final.mjs vX.Y.Z`.

The channel pages ship with one committed script, in four phases, from
one clean release clone per channel at the exact SHA (never a worktree
with untracked pins, never the canonical checkout):

```
node src/scripts/page-release.mjs staging build,go-live --local-qa=<local-verdict> --qa-out=<evidence-dir>
node src/scripts/page-release.mjs production build|upload|check|go-live --qa=<verdict.json>
node src/scripts/page-release.mjs preview build,upload,check,go-live
```

No channel publishes a content set (fix preview PV17, then PV15): zones
come from the cook, page-release refuses `--content`, and the build joins
`dist-content/` back into the page (staging and production join engine
art only, refusing shard content). The old sets went with the retired
packs bucket (meta RETIRE-PACKS-BUCKET D1): the build refuses a page
stamped with a content set, and no client reads one.

A comma list runs the phases in order and stops at the first failure.
Every channel's page is a Cloudflare Worker (OFF-VERCEL OV6 preview,
OV7 staging, OV8 production), so `--host` has one value, `workers`, the
default. `preview.yml` runs preview hourly for the newest green main (OV6).
Preview is the solo game: its page carries no release file or world stamp.
The deployment signs `preview.json` in `wildshard-releases` after
upload. It verifies the build, epoch and serial before go-live and rejects a
socket or server bundle. The signer uses the same CAS and fix-forward
rules as staging. Its workflow needs `E7_RELEASE_SIGNING_KEY` and the
release bucket's scoped R2 keys. The page never reads this gate and
remains fully solo and offline-capable. Preview rollback to an older
commit is refused: publish a green descendant to fix forward.
`E7_RELEASE_PUBLIC_KEY`, when set, must equal the reviewed key pinned
in `page-release/flow.mjs`; it cannot replace the trust root.

Preview borrows staging's grid (SHARD-AUTHORING SA35): before the build,
`src/scripts/preview-grid.ts` reads staging's signed placement file (the one
the staging MMO reads at `PLACEMENT_URL`) under the placement key with
engine's `readPlacementFile`, adds its cells after the pinned 25 in
`tmp/preview-grid/catalogue.json`, and `page-release.mjs preview
--catalogue=<file>` bakes that. No file (404) is the pinned grid. Staging
unreadable keeps the live preview's grid and the run warns. A new
staging placement deploys preview even when no client input changed.

| Phase | Does | Never |
| --- | --- | --- |
| `build` | `pnpm build:game` with `WS_BUILD_ID=<sha>`, `WS_RELEASE=1`, `WS_CHANNEL=<channel>` (old builds carry from the channel's own domain, OFF-VERCEL OV3) and `WILDSHARD_RELEASE_URL=https://releases.wildshard.io/<channel>.json`, then the host's packaging. The build fails above 90,000 files or any file over 25 MiB (Workers static-asset limits; source maps not counted). Checks the output names this build, this channel's release file and key, and not the other channel's file. | uploads |
| `upload` | The build's road (its grid-only server book and grid parts) to `wildshard-cooked`, parts first and the book last, each read back through `cooked.wildshard.io` with the channel page's `Origin` (CORS). Zone packs are their cooked indexes'. Existing objects must have the same bytes. Each read adds a fresh query, because the CDN caches 404s. Then the page, unaliased. | moves the alias |
| `check` | The uploaded page's `version.json`, `index.html`, `sw.js` and `deploy-chunks.json` equal the local build, and every file the build wrote answers 200 from the uploaded version (PV22); with a zone table, every cooked index answers and admits the page's own shardfile validator (PV22: a page built on a validator staging's cook never ran refuses every zone); the packs answer with CORS; then waits (`--wait=<minutes>`, 45) until the signed release file names this build, epoch and channel socket and the channel's tailnet `/health` shows this build at that serial. | moves the alias |
| `go-live` | Re-reads the signed file and `/health` and refuses unless they still match, then moves the alias (last) and waits for the domain to serve the build. | runs without a fresh match |

Staging `check` and `go-live` also ready the signed cells added after
the built-in grid. `src/scripts/release-placed-ready.mjs staging` verifies
their exact-build public cook indices, or runs the normal CookWorker
with the existing `R2_ACCOUNT_ID` and
`R2_COOKED_ACCESS_KEY_ID` / `R2_COOKED_SECRET_ACCESS_KEY`. Credentials stay
in the parent; the restricted cook child receives none. A changed
placement snapshot refuses the phase so it can be retried. This checks
current placements before aliasing; later uploads still use the normal
upload/cook activation path.

Staging async uploads require the cook to use the same exact build.
Before `go-live` moves the page alias it runs
`node src/scripts/release-cook.mjs --staging --build=<sha>`. This verifies
the signed staging server tag and uses the root helper's normal cook
rebuild, health check and rollback. An older installed helper upgrades
only through the existing signed-source/harden guard. A failed move
refuses the alias. The later `release-cook.mjs vX.Y.Z` production step
also refuses to rewind a newer staging cook. When `src/scripts/vps` changed
since the box's last harden (wildshard-apply's stamp, else the cook's
previous build), either step then runs `wildshard-apply <tag> harden`
behind the same `--check` gate (FAST-RELEASE FR-A11); a refusal is a
`warn` line that names why, and the release goes on.


Each phase refuses until the one before it has run for the same SHA
(results in `<clone>/tmp/page-release/<channel>-<sha>.json`). Production
`check` and `go-live` also need the `v<version>` tag on origin at this
SHA and `staging.wildshard.io` already serving it; `go-live` needs
`--qa=<verdict.json>` from `staging go-live` for the exact build,
including the zone-entry tour's result (Jake, 2026-11-19) on the staging origin.
After aliasing, the domain check waits for both `version.json` and the
HTML to name the new build and for the HTML to name its release URL.
The staging verdict replaced `--after-staging-proofs` (Doctor and the live
two-player proof), `verify-staging.sh`'s eight journeys and two zone
sweeps, and `--smoke`: about 42 minutes a release (Jake, 2026-11-18). Go-live
refuses without a verdict, for another build, a local or partial leg,
a scenario that did not run, or a P0 or P1. `journey-proof.mjs
--prime <dir>` starts from saved profiles (`<dir>/chromium`,
`<dir>/webkit`), an old shell as a returning phone holds one, and
`--throttle 4` slows Chromium's CPU like a Low Power phone; primed runs
are reported but are not the gate's cold or warm. Jake's 2026-11-09 decision: the script opens no socket; production's own proof is
`e7-doctor-proof.mjs <origin> <sha> <key> --human-static`. After each
staging tag, beside GC17's crossing walk, `node src/scripts/net-lag-proof.mjs`
reads NET-LAG's "buttery" bar (B1 to B4) on staging, both engines and
layouts, every deck shard; it gates no release yet. The scratch
scripts' `/api/*` 401 checks are gone: the page's API is
`api.wildshard.io` (API-CLOUDFLARE AC11), not the page host.
If go-live fails after an `ALIAS MOVED` line, the alias did move; fix
forward (Jake, 2026-11-07).

`--dry-run` prints every step with the token as `<token>`, reads the
live signed file and `/health`, and lists what would refuse today. It
builds, uploads and aliases nothing.

Release from `release/vX.Y.Z` (meta RELEASE-BRANCHES, Jake's decisions of 2026-11-15).
Start with local QA on the exact green main commit chosen for the cut.
The phone leg uses muted, headless WebKit at 402×874 and checks world
draw and touch-stick movement. Keep the full verdict with the release. From main, run
`../repo-kit/release.sh vX.Y.Z --prepare --from <source-sha> --notes <file>`.
The helper writes the version, changelog and stamps on the release branch.

Use a clean staging clone at the release head. Run `staging build`, then
`staging go-live --local-qa=<local-verdict> --qa-out=<evidence-dir>`.
Go-live arms the MMO observer before rooms move, uploads the page and
packs, and checks the exact signed rooms and Worker version. It runs
K1–K6, the zone-gate play leg, Doctor and a read-only WebKit phone load.
The smoke checks world draw and continues through Play anyway if shown.
If rooms request a reload, the MMO observer compiles the signed target
client and redials with the same identities. MS9 reports its continuity
result separately as a staging note. After the alias move
the command reruns live M3. The zone-entry smoke (Jake, 2026-11-19) walks 16 seeded crossings
on phone-profile WebKit. Three sessions take the next crossing from one
queue (FER35); a CI loopback batch keeps its 5, 5 and 6 split. Each
featured shard is entered twice through live shared gates. Every arrival
needs drawn play and working movement within 90 seconds. The staging
`verdict.json` keeps every failed pair and holds the release until all 16
have passed on the same build.
The local verdict must name the release commit's parent. Use the final
verdict as production's `--qa` input. For an already live release,
`--observer-proof=<file>` supplies its saved MS9 witness for verification.
The release train (`src/scripts/release.sh`) runs `staging build` and
`staging upload` before it watches the exact release CI, with the
observer armed first, so the CI's own server-release run finds the server
book and signs. Its go-live passes `--observer-armed` and arms no second
observer. Both client archives build beside that CI (meta
FAST-ENGINE-RELEASE FER33).
The train keeps its stage clone in `tmp/release-stage/` until staging
passes, so a retry reuses the page build, upload and check, and passes
the held attempt as `--legs-from=<verdict.json>`. Go-live then keeps a
leg that passed on the same deployment and rooms serial and resumes a
tour held on crossings; a lane taking over reads any lane's held
attempt for the tag (FER34).
The train runs local QA beside prepare, the staging page build and the
exact CI, and holds on it before the book upload and npm next; a local
QA hold burns the prepared version (FER36).
On a slow release link, the parallel legs split the bandwidth, and a
large zone's first load can miss its 90 s. Two env flags, both off by
default, trade wall time for bandwidth; the legs, budgets and P0/P1
rules stay the same. `WS_QA_SERIAL=1` makes go-live run candidate QA
first and the zone-entry tour after it (`candidateLegs`), not side by
side. `WS_TOUR_WALKERS=<1|2|3>` sets how many walkers share the tour's
queue (`tourWalkers`; unset: three, two in a CI loopback). Set them on
the `release-now.mjs` command; the env reaches go-live. They take
effect only for a release whose stage tree carries them, since go-live
runs from that tree:

    WS_QA_SERIAL=1 WS_TOUR_WALKERS=1 WS_LANE_NAME=<lane> node src/scripts/release-now.mjs --live

### Remote candidate QA (draft, lane remote-qa; not adopted)

A draft on branch `plan/remote-qa`, for Jake to adopt or drop. It moves
where the candidate legs run, not how strict they are: go-live's
candidate QA (K1–K6, gate, Doctor, read-only WebKit) and its candidate
zone-entry tour run on a hosted Mac, `release-candidate-qa.yml`, one
leg a run, instead of on the release MacBook's link. Off by default:

    WS_REMOTE_CANDIDATE_QA=1 WS_LANE_NAME=<lane> node src/scripts/release-now.mjs --live

`WS_REMOTE_CANDIDATE_QA_REF` names the workflow's ref (default `main`).
As with `WS_QA_SERIAL`, it works only for a release whose stage tree
carries it. One leg by hand, against the candidate a stage clone's
staging check names (read-only):

    node src/scripts/remote-candidate-qa.mjs --root <stage clone> --leg qualification --out <dir>

How it stays the same QA (`src/scripts/remote-candidate-qa.mjs`, the
runner half `remote-candidate-qa-runner.mjs`):

- The runner checks out the release commit and runs its own
  `staging-qa.mjs --candidate --deploy-checks` and `zone-entry-tour.mjs
  --candidate`, the command lines go-live starts, under `browser-lane.sh`
  with the same `--max`: the same budgets, scenarios and P0/P1 rules.
- The candidate's page comes from the candidate. The MacBook sends its
  stage clone's served path list and one digest over `dist/`; the runner
  fetches every path from the Worker version URL and refuses unless the
  digest matches. Then the usual check compares the four documents with
  the Worker.
- Doctor's private `/health` is on the tailnet, which the runner is not.
  The runner sets `WS_PRIVATE_HEALTH=skip`; the MacBook makes the same
  reads before the dispatch and after the run, and a failed one is a P0
  Doctor finding.
- K1/K2 need the previous release's saved profiles, which live on the
  Mac. The runner first runs K1/K2 against the live alias, which still
  serves that release, to seed them. Without that, K1/K2 would `skip`.
- The verdict lands where go-live's own legs write it
  (`qualification/leg.json`, `zone-entry/zone-entry.json`), so `qaGap`,
  `zoneEntryGap`, LR5's one retry and FER34's kept legs apply as they
  are. A verdict for another build, version, Worker version or rooms
  serial is refused. A remote tour retry walks every crossing again.
- Each run uploads `candidate-qa-<leg>-<request>` (verdict and log, which
  the MacBook downloads) and `…-evidence` (videos, screens, boards; 14
  days). The live smoke after the alias stays on the Mac.

The workflow reads no secret and only `contents: read`, so it cannot
move an alias, sign, publish or reach production; its only writes are a
guest's on staging, as the Mac's QA makes. The MacBook side needs `gh`
logged in with `actions: write` on engine (it dispatches and downloads).
While a draft, the workflow also triggers on a push of `plan/remote-qa`
(a skipped job) so it can be dispatched before main has it. Adopting it:
land the branch without that trigger, and set the flag on a release.

Pass the held staging verdict (or its `zone-entry/zone-entry.json`) as
`--zone-entry-resume=<file>` to rerun only the failing crossings.

Release and QA runs use `tmp/$WS_LANE_NAME/<run>` and remove their work
on exit, including a held run. `--out` and `--qa-out` receive the verdicts
used by the next step. The deploy evidence also keeps `qualification.log`
and `live.log`. Go-live prints the last lines when a QA leg exits without a
verdict. The train keeps those proof and dispatch records in
`~/.cache/wildshard/plan-artifacts/release-qa/`. Each page build still
keeps its phase record for the following upload and alias commands.
`node src/scripts/.kit/worktree.mjs reap --dry-run` lists scratch idle for 24 hours
with no Git metadata or open files. Omit `--dry-run` to remove that scratch.

For a standalone smoke, run `src/scripts/browser-lane.sh node
src/scripts/zone-entry-tour.mjs --expected-build=<sha> --out=<dir>`.
Use `--seed <number>` to repeat a draw, `--retry-failed <verdict.json>`
to carry forward successful pairs, or `--full-route` for the original walk.
Print the train order with
`node src/scripts/staging-qa.mjs --train --dry-run --release vX.Y.Z`.

For a standalone live rerun after go-live:

```bash
WS_LANE_NAME=codex-ms BROWSER=none bash src/scripts/browser-lane.sh --max 18 \
  node src/scripts/staging-qa.mjs --release vX.Y.Z --build <exact-sha> --fix-owner <lane>
```

The staging deploy smoke checks entry to play, world draw, movement, the
load budget, error cards, deep links and a gate crossing. Vision reports
separately. On P0 or P1, keep the verdict and board, write the
`staging-qa HOLD` receipt, and add or update the STAGING-BUGBASH row
with the fix-forward lane. Hold promotion of that build. Engine, SDK and
format cuts continue. Any staging publish pause applies only to the
colliding revision, for at most 30 minutes (Jake, 2026-11-23). The live page stays
in place (Jake, 2026-11-18).

**The production half (meta FAST-ENGINE-RELEASE FER9 to FER11)** is one
command, the same for `release-now.mjs` and a lane: `src/scripts/release.sh
vX.Y.Z --production` (`release-production.mjs`). Never run its steps by
hand. In order:

1. the preflight (`release-preflight.mjs production vX.Y.Z`, ten checks
   in seconds);
2. a clean production clone at the release branch;
3. `page-release.mjs production build,upload`, unaliased, so players
   never see it;
4. the tag (`release.sh --finish`), which refuses until that upload of
   this build exists, and the tag signs production;
5. the signed step, which reads the tag's `server-release` publish run:
   a held signing stops here with its reason, and a red
   production-pointers job holds only when `production-pointers.mjs
   --check` finds the API's pointers differ;
6. `production check,go-live --qa=<the staging go-live verdict.json>`;
7. the static Doctor with `--human-static` (Jake, 2026-11-09);
8. the placed-zone flip, the cook and the merge-back, below.

`--upload` runs only the steps before the tag, so the page uploads
beside the staging train; `release-now.mjs` does this. Production build and
upload need neither the tag nor staging live; check and go-live need
both.

The resume rule: the ledger
`~/.cache/wildshard/plan-artifacts/release-qa/production-vX.Y.Z/production.json`
records each finished step. After a crash, a SIGTERM or a HOLD, rerun the
same command: it skips each step whose proof still holds (the preflight
always reruns) and resumes at the next. Each step writes a `PROD`
receipt; a failed one writes `HOLD vX.Y.Z train. production <step>: …`.
A staging train rerun after the tag says so and names `--production`.

Production go-live starts npm latest; merge-back's detached
`npm-final.mjs` proves it, and no step waits on it (FER37). `--published`, `--merge-back` and `npm-final.mjs`
refuse until production's page names the tag's build
(`published-guard.mjs`; `ALLOW_PAGE_BEHIND=1` is the escape hatch, Jake, 2026-11-16), so a
release never moves the rooms without the page (v0.1.107). Never rerun
the publish job while npm processes it.

**Each release keeps its stage clock (FER12).** The train's stages, each
production step and each page-release phase append their start and end
(UTC) to `~/.cache/wildshard/plan-artifacts/release-qa/times/vX.Y.Z.jsonl`;
the merge-back's end writes the receipt `TIMES vX.Y.Z <minutes> min,
train start to merge-back`.

Placed zones (the API's grid cells, which the release file does not
name) reach production only by a production flip. The production half's
placed-zone flip step dispatches
`gh workflow run production-placements.yml -f slugs=<a,b>` for each
placed zone staging has moved ahead (fix preview PV32). The job flips
each slug to the hash staging's signed placement file places, then fails
unless production's placement file matches.

The cook follows production: `node src/scripts/release-cook.mjs vX.Y.Z`
moves it through `wildshard-agent` and `wildshard-config cook` (Jake, 2026-11-15).
The merge-back step runs `src/scripts/release.sh vX.Y.Z --merge-back`
from primary main. The wrapper hands `--prepare`, `--finish`, `--published`
and `--merge-back` to repo-kit's helper (`../repo-kit/release.sh`).
Merge-back merges without fast-forward, retries against moving main,
then removes the published branch/tree. Then `release-prune.mjs` removes
each older release branch and worktree whose only unmerged commit is
its own version stamp (a cut a newer release replaced), and
`npm-final.mjs --detach` starts the check that npm latest names the tag;
the merge-back returns without waiting for it (FER37). Last, meta's
`scripts/ship-nudge.mjs --release vX.Y.Z --send` messages each building
plan whose open "Ship and verify end to end" row this tag now carries,
in its live herdr session (meta RETIRE-ODD-JOBS D1); a closed session gets meta's
brief line only.

**One release at a time (meta RETIRE-ODD-JOBS D1).** Every `release.sh vX.Y.Z` run
takes `~/.cache/wildshard/release.lock` (`release-lock.mjs`) under its
own pid; a second release refuses while the first lives and names it,
a lock whose process is gone is taken over, and `--dry-run` takes none.
Meta's session brief prints the running release and its lane.
The next prepare requires this tag in main
history. At most one cut an hour (meta LEAN-RELEASE D1).

**The release command (meta LEAN-RELEASE LR1, D1).** No timer and no
automatic release: any lane with a landed ship row runs
`WS_LANE_NAME=<lane> node src/scripts/release-now.mjs --live` (without
`--live`, a dry run: the decision and the train's steps). It refuses
while a release holds the lock, within an hour of the last cut, and
when main has nothing new or no eligible green main CI carries it. It
has no hours: an on-demand release starts at any hour, overnight too
(meta LEAN-RELEASE D12; Jake, 2026-12-10: "Ok the timer is off and
it's on demand so we can nuke the 10pm to 8am quiet period for on
demand, and keep it for timers"). The 08:00 to 22:00 Cancún window
binds only a timer-driven run (`decide({ timer: true })`,
`inReleaseHours`); nothing schedules one today. No waiver is needed:
`ALLOW_OUTSIDE_RELEASE_HOURS` is gone, and a step never carries it if
a shell still exports it. When nothing refuses, it picks the next version and runs
the preflight, the staging train with the production page upload beside
it (`release-production.mjs vX.Y.Z --upload`), then the production half
(`release.sh vX.Y.Z --production`), all under the lock. Its static
Doctor reads `WS_DOCTOR_ORIGIN`, else `https://play.wildshard.io`, and
`WS_DOCTOR_KEY`, else `~/.config/wildshard/e7-release-signing.pub.hex`,
which must equal the pinned key. No step waits on npm's listing:
merge-back starts `npm-final.mjs` detached (meta FAST-ENGINE-RELEASE
FER1, FER37). With no `ASSISTED_BY` it sets `SKIP_ATTRIB=1`. A failed
step writes `<lane> HOLD vX.Y.Z train`: that lane fixes it inside the
release and runs the command again, which resumes the prepared tag
(FER26); another lane resumes it only after that lane's HANDOFF.

Pack writes use `wrangler r2 object put` with wrangler's login.
The page upload puts the build's road strips and grid-only book on
`cooked.wildshard.io` before publishing the legacy server book the signer
checks. The check phase verifies the cooked road bytes and channel CORS.
The room logs `road.pack` with `source: "cooked"` when the road loads.
The build ID in the book must match the room's release. RETIRE-PACKS-BUCKET
RP5 (meta RETIRE-PACKS-BUCKET D1): a room reads only the cooked store at `PACK_ORIGIN`
(`https://cooked.wildshard.io`), each shard at the cook its signed
release names, and the `ROOMS_VERSIONED_COOK` switch is gone. A release
with no cook (v0.1.100 or older) cannot run: the room throws "The release
names no cook", so no room rolls back that far.

The `server-release.yml` author-client job builds
`devserver-client.tar.gz` and `preparation-client.tar.gz` from the
release SHA and checks each archive's `version.json` before upload.
It skips the build when the release already holds both archives: the
train attaches them beside the exact CI, and the tag step carries them.
Check the preparation archive on the immutable release tag before
handing the build to a shard lane for `wildshard prepare`. If its build
fails, the author-client job reports the failure and still uploads a
valid devserver archive.

The host is `src/scripts/page-release/hosts/workers.mjs` (OFF-VERCEL OV4), the
Cloudflare host: three Workers from `pages/wrangler.jsonc` (production
is `--env ''`, then `--env staging` and `--env preview`). `package`
sends the source maps to Sentry, strips them from `dist/` and checks
the asset limits. `upload` is `wrangler versions upload --tag <sha>
--message v<version>`, a version only. The check reads `wrangler
versions view <id> --json` (its tag must be the build) and the SHA-256
of each document from the version's own preview URL. `go-live` is
`wrangler versions deploy <id>@100% --yes`, the alias move. The token
is `CLOUDFLARE_API_TOKEN` from the environment (GitHub Actions), else
wrangler's own login (production from the MacBook, Jake's 2026-11-11 decision); it is never
in argv and child output is printed redacted.

**Staging alignment.** Dispatch `server-release.yml` on main with
`-f build=<sha>` only for a published exact green `release/vX.Y.Z`
head whose packs are ready. The source selector verifies that branch
and its own CI; ordinary main CI never advances staging. The build
must descend from the current staging build (Jake, 2026-11-10). Production is
selected by its version tag and cannot be aligned by hand.

An abandoned, unmerged staging release may advance to a newer prepared
release whose source cut is the same or a descendant on published main.
Both release tips must remain published under their matching version
branches, with only version/changelog changes from their cuts; a manifest
change beyond its version, release-only code, an older version or older
source cut is refused. Exact branch CI and packs-first still apply.
Production retains the commit-ancestry rule.

Every run signs with main's current publisher, checked out at the root,
and builds the bundle in the source's own tree under `./source`. So a
late CI event for an older commit still meets the packs gate and the
fix-forward rules. A tag push runs the workflow file at its tag, so a
tag on a commit from before this rule would run that commit's old
publisher, which has no production gate. Never tag one.

A `vMAJOR.MINOR.PATCH` tag qualifies for production when its peeled
commit is reachable from its published release branch or main and has
exact-head green CI for that source. The producer waits for that proof,
then preserves the packs-first and fix-forward gates. Dry-run branches
and tags never publish a channel.

Jake's 2026-11-09 decision reserves live production for humans. Agent proofs, bots and soaks
use the signed staging channel, its exact matching client/server build,
the separate staging page origin and `saves_staging`. Today's staging
socket is `wss://rooms-staging.wildshard.io` (production's is
`wss://rooms.wildshard.io`); their `/health` stays on the tailnet (D7). A production tag or
successful producer is not permission for an agent to join production.
Local isolated producer/codec tests do not connect to either live server.

Staging assets live on prerelease tag `server-staging-<full SHA>`;
production assets live on the pushed version tag. The archive is
`engine-server-<full SHA>.tar.gz`. Sorted entries, normalized ownership
and timestamps, and `gzip -n` make retries reproducible on the runner.
An existing tag must resolve to that SHA and an existing asset must have
the same digest. CI never overwrites a differing asset.

Production verifies the remote version tag before creating its release
record and leaves `target_commitish` unset. An explicit target that differs
from main under `.github/workflows/` can require workflow-write permission.
v0.1.6 release creation returned 403 with Contents write enabled. The same
workflow uploaded and signed successfully after a maintainer created the
record with `gh release create --verify-tag`. Staging still supplies its
SHA when creating its auxiliary tag.
[GitHub release creation](https://docs.github.com/en/rest/releases/releases#create-a-release)

The signed body has `channel`, monotonically increasing `serial`,
`engineBuild` (the full source SHA), `saveEpoch` from root
`save-epoch.json` (at least 1), pinned `shards`, `bundle` (`name`,
`sha256`) and `socket`. The envelope is `{body, signature}`: the body is
the exact JSON string signed with Ed25519 and the signature is hex.
Both existing engine readers authenticate that string before parsing it.
`bundle.name` includes `<tag>/<archive>`, relative to C25's default
`https://github.com/project-wildshard/engine/releases/download`.

Channel objects are `staging.json` and `production.json` at the root of
`wildshard-releases`, with `Cache-Control: no-store`. The producer
authenticates the previous object, chooses `serial + 1`, and uses its
ETag in `If-Match` (`If-None-Match: *` on first publication). A concurrent
change retries against the newly signed object. Identical publication is
a no-op; serial and epoch never go backwards. See R2's
[conditional-write extensions](https://developers.cloudflare.com/r2/api/s3/extensions/)
and [consistency contract](https://developers.cloudflare.com/r2/reference/consistency/).

## Every release

**Start it with one command (meta LEAN-RELEASE D1).**
`WS_LANE_NAME=<lane> node src/scripts/release-now.mjs --live`, from the
canonical checkout on the MacBook, at any hour, at most one cut an hour
(LEAN-RELEASE D12). Nothing starts a release on its own.

**A release fixes its own problems (Jake, 2026-11-30).** A problem the
release hits while it releases (a held signing, a stalled server, a
failed merge-back, a slow npm latest, stale branches) is fixed inside
that release. A Sonnet release lane writes no code fix (meta USAGE-WAVE-2 D1): it stops
and hands the red to the Opus session that started it, which fixes it
on main and resumes the same release. The fix is told in the release's
receipt and its commit bodies, never as a meta plan row (meta RETIRE-ODD-JOBS D1:
scripts raise Alarms, never rows). A check
that only a later release can prove joins the list below; every release
runs it.

**The phone boot read (meta PLAY-IN-30S TP20, D2).** Once the release
is prepared, `release-train.ts` starts
`src/scripts/loading-flow/release-boot.mjs --tag vX.Y.Z --ci <cut's main
CI>` detached on the MacBook. It reads Pine's boot with `play30.mjs
--measures` on the client that main CI built (WebKit first and return,
Chromium CPU/4 first) and logs one `RED budget <key> over-hard: <ms> ms
... release vX.Y.Z` receipt per `boot/phone*` key over its 30 s cap
(Jake, 2026-11-29). Under the cap it logs nothing. It never holds the release (Jake, 2026-11-18):
nothing waits on it, and an over-cap read is a fix for the plan that owns
boot time. Its log and measures are `release-boot.log` and
`release-boot/` in the release's evidence folder. A client that no longer
downloads (it lives a day) logs a `NOTE vX.Y.Z phone boot unread`; read
it by hand with `--preview <preview root>`. CI's hosted boot keys keep
their own caps in `budgets/caps.json` (90 s first, 60 s return).

**The cook seconds read (ENGINE-BENCHMARKS EB18, D6).** Right after its
cook prefill the train starts `src/scripts/cook-seconds.mjs --receipt
--tag vX.Y.Z` detached (log: `cook-seconds.log` beside the prefill's).
It lists every pin's cook indexes and flags a zone whose same shard
version cooked over 25 % slower at its newest cook than the median of
the three before: one `COOK-SLOWER` receipt each, then `COOK-SECONDS
CHECKED`. Meta's session brief shows each flag as an Alarm until a later
read has none; a lane fixes the cook. It never holds the release.

**The tick compare (ENGINE-BENCHMARKS EB16, D3).** Each release tag
starts `bench.yml` on hosted macOS: the tag against the release tag
before it on Driftwood, its verdict in the job summary. It never holds
the release (D4).

**Every live upload is pinned before the cut (lane pins-catchup,
2026-12-10).** A release signs each zone at engine's pin
(`test/pins/shardfiles.json` at the cut), its rooms start on that file,
and `production-pointers` moves the API's production pointers to it. So
an upload since the last cut that nobody pinned goes back: v0.1.139 put
Dunes, Nine Dragon, Far Reach and 15 open plots back a version. Before a
cut, land each live upload's shard-pin branch (`plan/pin-<slug>-rN`).
`release-now.mjs`, dry run and live, prints one `WARN unpinned <slug>
rN` line for each live upload past main's pin (`unpinnedUploads`, read
from the API's catalogue), and a live run writes them in a NOTE
receipt. It warns and never refuses: a staging-only upload waiting on a
walk is its lane's call.

After production go-live and the merge-back, every release checks:

1. **Production moved with no restart.** `ssh wildshard-agent journalctl
   -u wildshard-server@production` shows `release.preloaded` for the new
   build and no `release.failed`, and production `/health` names the
   signed serial and build. A stall: `admin.mjs restart production`
   (Restart verbs, above), then fix its cause in this release.
2. **The merge-back ran as documented.** `src/scripts/release.sh vX.Y.Z
   --merge-back` merges, then `release-prune.mjs` removes every superseded release branch and
   worktree: `git ls-remote --heads origin 'release/*'` names none older
   than vX.Y.Z. Its detached `npm-final.mjs` writes `DONE vX.Y.Z npm
   latest` to the receipts log once npm `latest` names the tag.
3. **Main is green.** Engine main's `ci` passes on the merge-back commit.

### Rolling back (meta LEAN-RELEASE LR6, D2)

One step back is kept (amends Jake's 2026-11-25 rule): the previous release's Workers page
version, its signed server bundle and its cook. An agent who reads a
failure and decides production must go back runs

    WS_LANE_NAME=<lane> src/scripts/release.sh --rollback --dry-run
    WS_LANE_NAME=<lane> src/scripts/release.sh --rollback

`release-rollback.mjs` first proves the previous build still admits
every zone (its server book and each zone's cooked index and server pack
at its own cook) and refuses naming the zone that would not, or a save
format change. Then it signs a new serial naming the previous build,
waits for the rooms to serve it, moves the page alias to the previous
version, and on production moves the API's pointers and runs the static
Doctor. It holds `release.lock` and writes `ROLLBACK vX.Y.Z to vX.Y.W`.
`--to vX.Y.Z` names the target; a newer one rolls forward
(`ROLLFORWARD`); a run stopped after signing resumes with the same
`--to`. `--channel staging` proves it; production rolls back only on an
agent's word, never as a test. The next release publishes forward from
the rolled-back build as usual.

## Configuration Jake supplies

No repository settings or secrets are created by this change.

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `E7_RELEASE_SIGNING_KEY` | Ed25519 private key, PKCS8 PEM; dedicated release-signing material supplied by Jake |
| Variable | `E7_RELEASE_PUBLIC_KEY` | Matching public key, SPKI DER encoded as hex |
| Variable | `E7_STAGING_SOCKET` | Current public staging `wss://` tunnel URL |
| Variable | `E7_PRODUCTION_SOCKET` | Current public production `wss://` tunnel URL |
| Variable | `E7_STAGING_SHARDS` | Optional comma-separated pinned slugs |
| Variable | `E7_PRODUCTION_SHARDS` | Optional comma-separated pinned slugs |
| Secret | `R2_ACCOUNT_ID` | Existing R2 account identifier |
| Secret | `R2_RELEASES_ACCESS_KEY_ID` | Object Read & Write access key for `wildshard-releases` |
| Secret | `R2_RELEASES_SECRET_ACCESS_KEY` | Matching scoped secret |

Unset or empty shard variables select `driftwood-isle,nalati-grasslands`;
revisions come from `test/pins/shardfiles.json`. A missing production
socket fails instead of borrowing staging's socket. The private key must
derive the configured public key; a mismatch fails before any upload.
Use that public key for the server's `RELEASE_PUBLIC_KEY` and the online
client's `releasePublicKey` configuration. Key rotation requires a
separate coordinated consumer change; replacing this secret alone fails
when the stored object has the previous signature.

The public cooked origin is `https://cooked.wildshard.io`: the
`wildshard-cooked` R2 bucket on its custom domain, behind Cloudflare's
CDN, with CORS for the page's origin. It serves each zone's cooked index
and packs and each build's road. The packs bucket and its host retired
(RETIRE-PACKS-BUCKET D1). `https://releases.wildshard.io` serves signed channel
objects, placements and the item catalogue. ST27's
page/pack producer must use the same full SHA as its `engineBuild` and
supply the corresponding server pack book before a sitting can move.
This CI job does not cook or publish packs, configure tunnels, change
CORS, run setup, or prove the VPS transition. Those remain the E7
plan's external work.

For that coordinated page build, set `WS_BUILD_ID` to the full source SHA
when invoking `src/scripts/build-app.mjs`; use the identical SHA with
`src/scripts/build-server.mjs --build`. `version.json`, the document stamp,
the server bundle and the signed release then name one build. Without
an explicit value, page builds retain their short-SHA plus timestamp ID.

Before stripping the page's source maps for the deploy, run
`node src/scripts/sentry-maps.mjs dist --environment staging` (or
`production`) from the same checkout: it creates the Sentry release
`wildshard@<version>`, uploads the hidden maps under the build id as
dist, and records the deploy (SENTRY-TRIAGE S5). It reads
`SENTRY_AUTH_TOKEN`, else `~/.config/wildshard/sentry-auth-token`, and
uploads nothing without one. The Workers host's `package` step runs it
for every channel, then strips the maps.

## Local proof

`node src/scripts/vitest-tmp.ts run test/server-release-ci.test.ts` generates
an ephemeral in-memory key and verifies complete staging and production
files with the real server reader and WebCrypto reader. It rejects
tampering and epoch zero. A local HTTP S3 boundary with real SDK requests
proves first serial 1, one successful concurrent advancement, a 412
retry, an idempotent duplicate and refusal of an older green build. It
uses a test-owned git history and no remote credentials.

The workflow gives the source gate read permissions and the publishing
job content-write permission. Only the asset step explicitly receives
the GitHub token for writes. Signing material is passed only to preflight
and the final publisher. This follows GitHub's
[privileged workflow_run contract](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run);
the gate checks event type, repository, branch and exact SHA before the
publishing job receives credentials.
