# HOST-AUDIT Phase B, engine readers (2026-12-09, lane ha-engine)

shard-format 0.90.0 and 0.91.0 shipped the F steps of HA6 (one day
clock and sky), HA8 (tags on placed things), HA10 (one water) and HA29
(placement, saves, respawn, travel). This lane writes the E steps: one
generic reader each, the old readers kept behind the format's
migrations, so a shard that has not rebuilt plays as it did.

## The pin (0.91.0)

- Typecheck is clean on 0.91.0 as is: everything new is optional.
- host-ruler roots list `world/tags` and `world/waypoints` with no
  host until their readers land (the table must name every section
  the format declares).
- The golden cook moved: `ha29-spawn-posts` writes `world/waypoints`
  from made-up-old's `world/spawn`, so the cook's output is different,
  not just its hash. Cook 1.38.0, not a same-output record.
- land's format-api-gate refuses a pin above the API (0.89.0 at 06:30
  UTC); lane ha-sdk moves the API to 0.91.0, and this lands after.

## HA8, the tag reader

- `src/shared/game/shardfile/placeTags.ts` is the one reader of
  `world/tags`: points by id and tag (a point riding a mover or piece
  is carried by the pose port when asked, so it moves with it),
  volumes (endless column, turned box, sphere) and which hold a
  position, the way graph (arcs out of a point, cheapest route), and
  the placed rows by tag across every family the format tags (props,
  panels, targets, talks, runtime spawns, creature spawns, movers,
  world targets and spots, vehicle docks). `productPlaceTags(product)`
  builds it from a product, movers at their rest pose unless a live
  pose port is lent.
- The lint the plan asks for ("engine code never compares a tag
  name") is a test beside it: no call into the index with a string
  literal (`test/place-tags-lint.test.ts`). Strike tags (`cover.exempt`) are the engine's own contact
  words, not place tags, so the test reads only the index's questions.
- Not here: a creature spawn's `place` (stand on a point). Every
  spawn reader reads `at` (about fifteen of them), so moving them is
  HA15's (creatures and spawns), which needs this index. Scene pieces
  are listed by the format but read from `world/scenes`' blobs, which
  HA12/HA13 own.
