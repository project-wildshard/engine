---
name: goldens
description: Re-capture a shard's 24 golden cameras on an engine build and compare them against that shard repo's known-good SHARDFILE goldens, as a labelled LEGACY golden · SHARDFILE golden · NOW board, reading every panel and marking red cameras. Use for "goldens", "golden images", "re-run the goldens", "regression check", "did this break the look", "before landing a render / look / shader / LOD / culling / perf change", "is shard X ready for QA", "does Nine have goldens", or any claim that an engine change is pixel-identical. Not for new mockups or memory / fps readings.
---

# Goldens: re-capture and compare (engine)

> Written by: Claude (opus-k9, REPO-KIT K9, 2026-11-11). Carried from singleplayer's goldens skill.

Read [docs/goldens.md](../../../docs/goldens.md) first: where every set
lives, the rule (a look change re-captures its shards' 24 cameras on the
candidate build and lands only with every camera green), the WebKit
triggers and how a golden is updated. The harness is here in engine
(`src/scripts/goldens/`); the frames are in each shard repo's
`art/goldens/`, a sibling checkout. A shard-only change runs this skill
from engine too (meta DEV-TOOLS D3 retired the seven per-shard copies):
the change reaches the build only once engine pins it (the shard's
`docs/dev.md`, J198 prepared publications, then the pin bump in an
engine worktree); until then capture the pinned build and say so.
Subagents: a capture is a long wait (~10 min a shard); commit what you
have and hand the exact capture command back.

## 1. Find the set

```bash
ls ../../shard-*/art/goldens/ 2>/dev/null || ls ~/projects/games/wildshard/shard-*/art/goldens/
SHARDS=~/projects/games/wildshard
REPO=shard-dunes SLUG=sunscar-dunes          # the repo → slug table is in docs/goldens.md
G=$SHARDS/$REPO/art/goldens                  # cameras24.json, shardfile/, legacy/, README.md, runs/
ls $G/shardfile/                             # <nn>-<camera>.jpg, the look to hold
```

Never tell anyone a shard has no goldens without running that `ls`. An
engine render, shader, post, grid, kit or format change runs **all six**
shards.

## 2. Serve the build

```bash
SHA=$(git rev-parse HEAD)                     # record before the build: HEAD moves while peers land
# candidate (your uncommitted change, before it lands):
URL=$(SERVE_OWNER=goldens-$SLUG src/scripts/serve-build.sh --shard $SLUG --name goldens-$SLUG --hours 1)
# landed commit (QA check): ... src/scripts/serve-build.sh --head ...   or  --rev <sha> (then SHA=<full sha>)
PORT=${URL##*:}; PORT=${PORT%/}
```

## 3. Capture the 24 cameras

```bash
RUN=tmp/goldens/$(date +%F)-$(git rev-parse --short=10 $SHA)-$SLUG
src/scripts/browser-lane.sh --max 20 node src/scripts/goldens/capture.mjs --base=$URL --sha=$SHA \
  --cameras=$G/cameras24.json --mode=shardfile --shards=$SLUG --out=$RUN/raw
# WebKit pass (docs/goldens.md triggers: shaders, render targets, clear, blending, textures, culling, any perf cut):
src/scripts/browser-lane.sh --max 25 node src/scripts/goldens/capture.mjs --base=$URL --sha=$SHA --engine=webkit \
  --cameras=$G/cameras24.json --mode=shardfile --shards=$SLUG --out=$RUN/raw-webkit
```

- `--sha` must be the commit the preview was built from (capture refuses
  a mismatch). `--cams=11,12` re-captures some. Never `--mode=legacy`:
  the LEGACY goldens are frozen.
- `--direct` boots a one-cell world of the shard alone (CHUNK-PARAM
  CP17); without it the capture enters through the title's shard
  select. shard-nine-dragon's own skill always passed `--direct` (J300:
  ENTER WORLD lands in the platform grid); pass it for
  `nine-dragon-stack` when the title entry refuses.
- Engine-wide change: all six, two lanes in parallel, each `--max 40`,
  with `--cameras=src/scripts/perf/cameras24.json` (all six shards'
  cameras): `--shards=driftwood-isle,pine-hollow,nalati-grasslands` and
  `--shards=far-reach,sunscar-dunes,nine-dragon-stack`.
- Check `$RUN/raw/receipts-$SLUG.json`: `status` `complete`, `errors`
  empty. A pose with `idle.settled: false` or `live.settled: false` was
  still streaming: re-capture it with `--cams` before calling it red.

## 4. Build the board and read every panel

```bash
python3 src/scripts/goldens/board.py --goldens $G --shard $SLUG --now $RUN/raw --out $RUN/board --label "NOW $(git rev-parse --short=7 $SHA)"
python3 src/scripts/goldens/board.py --goldens $G --shard $SLUG --now $RUN/raw-webkit --out $RUN/board-webkit --label "NOW webkit"
```

It prints SSIM and the colour shift per camera against the SHARDFILE
golden and writes `$RUN/board/<nn>-<camera>.jpg` (one row per camera:
LEGACY · SHARDFILE · NOW, labels burned in) and `board-$SLUG.jpg` (all
24, ≤ 500 KB). Python needs Pillow and NumPy.

**Open every `<nn>-<camera>.jpg` with the Read tool, all 24**, lowest
SSIM first but never only those. Red = NOW lost or gained something the
change didn't mean to against the SHARDFILE golden: a wall, floor,
building or prop missing, a hole, black or blank areas, seams, exposure
or colour shift, LOD / texture pops, hands missing. Moving clouds, rain,
crowds, creatures and the hands' sway are not red. On WebKit judge
structure, not exact colour. Burn the verdict in with the same command
plus `--red 11,12`.

## 5. Report, land, clean up

- **Any red camera: don't land.** Fix and re-capture those cameras, or
  (a look change meant to be seen, with Jake's ruling) promote in the
  shard repo:
  `python3 src/scripts/goldens/board.py --goldens $G --shard $SLUG --now $RUN/raw --promote 11,12 --source "<sha10> <ruling>"`,
  plus a line in `$G/README.md`, committed in that shard repo.
- Green: copy the board to `$G/runs/<date>-<sha10>-board.jpg`, commit it
  in the shard repo by pathspec, and put
  `Goldens: $SLUG 24/24 green on <build id>` (and the WebKit line) in
  the engine commit body.
- Report: the run, green / red counts, red cameras with one line each,
  the board path. Show Jake the board, not SSIM.
- `src/scripts/serve-build.sh stop $PORT`, then `rm -rf` the exact `$RUN`
  path.

## Open plots

The plot set and its capture belong to `shard-open-plots`: frames in
`art/goldens/<plot>/` (`<n>-<view>.jpg`, `cameras.json`, the scored
`board.jpg`) for the 18 plots in `src/scripts/open-plots/plots.json`,
and its own `src/scripts/goldens/capture.mjs` (the dome harness's free
camera, real grid entry and settled residency reader). Its
`art/goldens/README.md` is the source and update log. Run it from that
checkout, with the board and the preview from this one:

```bash
PLOT=night-market ENGINE=~/projects/games/wildshard/engine   # in shard-open-plots
ls art/goldens/$PLOT/                 # 1-road-entry.jpg … 8-far-corner.jpg, cameras.json, board.jpg
URL=$(cd $ENGINE && SERVE_OWNER=goldens-$PLOT src/scripts/serve-build.sh --head --name goldens-$PLOT --hours 1)
PORT=${URL##*:}; PORT=${PORT%/}
RUN=tmp/goldens/$(date +%F)-$PLOT     # a new directory under ./tmp
pnpm exec wildshard lane browser --max 20 -- node src/scripts/goldens/capture.mjs --plot=$PLOT --base=$URL --out=$RUN
```

It captures eight views (`$RUN/raw/$PLOT/<n>-<view>.png`), then runs
engine's `src/scripts/goldens/board.py --goldens art/goldens --plot
$PLOT` for the scored GOLDEN · NOW board in `$RUN/board/`
(`--python=<interpreter>` for Pillow and NumPy, `--board=<path>` for
another board.py). Plot-local poses follow the plot's served cell; the
old and new grid origins are in `$RUN/capture.json`.

The board scores the plot alone: each view also gets `-iso.png` (other
cells hidden) and `-bare.png` (every cell hidden), and SSIM and colour
are scored only where those two differ (the SCORED column). Neighbours,
sky and road are the grid's layout (J305), so they never turn a view
red; `--no-mask` scores whole frames. Open all 8
`$RUN/board/<n>-<view>.jpg` with the Read tool; `UNREVIEWED` and SSIM
never mean green. Burn the verdict in with `python3
$ENGINE/src/scripts/goldens/board.py --goldens art/goldens --plot $PLOT
--now $RUN/raw --out $RUN/board --red 3,4`. A red view a ruling accepts
replaces that view's frame in `art/goldens/$PLOT/` from `$RUN/raw`,
with a line (date, views, ruling) in `art/goldens/README.md`. Green:
commit `$RUN/board/board-$PLOT.jpg` as
`art/goldens/runs/<date>-<sha10>-$PLOT-board.jpg` with
`Goldens: $PLOT 8/8 green on <build id>` in the body. Then
`(cd $ENGINE && src/scripts/serve-build.sh stop $PORT)` and `rm -rf`
the exact `$RUN` path.
