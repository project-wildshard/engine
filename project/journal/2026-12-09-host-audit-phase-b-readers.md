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
