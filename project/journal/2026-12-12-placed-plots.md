# Thin Ice and Desert Ruin are off the grid on purpose (lane placed-plots)

> Written by: Claude (agent), lane placed-plots.

The phone-walks lane (meta HOST-AUDIT W4) saw Open Plot Thin Ice r8 refused on staging v0.1.143 with "Not in this
world yet", code NOT-IN-WORLD, and noted that Desert Ruin r7 has no cell either. It read the two as placed zones the
world had lost. They aren't placed zones, and the refusal is the page doing what OF3 (J298) asks.

## What the files say (read 2026-12-12)

- Staging's signed placement file (serial 145) and production's (serial 27) each place four cells: Brasscap Mesa,
  Mossgate, Mirror Salt, Glowfen. Neither names Thin Ice or Desert Ruin.
- The API catalogue (`/api/catalogue.json`, both channels) has 25 grid cells, the full 5 × 5, and neither plot among
  them. Its `placements` rows for them are solo placements off the 7 × 7 (`open-plot-thin-ice-solo` at (-6, 8),
  `open-plot-desert-ruin-solo` at (4, 8), hidden). That's why both still appear in `shards` and so look "live". The
  per-slug entries have no `grid` (Glowfen's has `{column: -1, row: 1}`).
- Neither is in the signed release's shard list (22 shards, both channels).

So the page's grid (the build's baked cells plus the placement file's, `placedCells.ts`) has no cell for either.
`inThisWorld` (`oneWayIn.ts`) refuses a slug with no cell, because the world would seat the page in some other cell.
Production gives the same answer from the same files. Agent browsers can't enter production (J205), so I read its
files and didn't enter.

## Why they're off

Jake, 11-23 (QA-FEEDBACK-2026-11-23-b row 4): "open plot thin ice is a random placeholder open plot". J498 (row 15)
took Thin Ice off staging's grid at serial 87. Desert Ruin never had a grid cell (api-server journal
`2026-11-25-unplaced-activation.md`). The engine already treats both as drafts with no cell:
`offline-proof-rules.mjs` (Thin Ice answers "Not in this world yet") and `ship-zone-entry.mjs` (Desert Ruin
NOT-IN-WORLD is recorded as unplaced and not judged). The release's placed-zone flip takes its slugs from staging's
placement file, so it never touches either plot.

The pins-catchup journal (12-10) said Desert Ruin and Thin Ice "kept serving through the placement file". That was
wrong. They are uploaded and pinned, but never placed. Glowfen, Mirror Salt and Mossgate do get cells from the
placement file at runtime, which is why they enter even though the baked `test/pins/catalogue.json` grid lacks them.

## What changed

There's no engine, data or upload fix. Placing Thin Ice would go against Jake's word, and the 25 inner cells are full
anyway. `docs/vps-setup.md` still said staging "has 26 (Thin Ice is placed)" from an 11-16 read. It now says that was
before J498. The walk harness (`ha24-zone-walks.mjs`, local `plan/phone-walks`) takes "every live zone" from the
catalogue's `shards`, and that list includes off-grid heads. It should take the slugs of `grid.cells` and refuse
`--zone` for a slug no cell places. That's the phone-walks lane's change to make.
