# HOST-AUDIT engine lane 3: camps carry a zone (2026-12-09)

Lane ha-engine3, the engine half of HA15's zone ports. The rule is one
cut: once a shard declares a camp the roster, habitat and herd shelter
go quiet, so whatever they did the camps (and the rows beside them)
have to do.

## What camps learnt

- `points`: one body per point, keeping place, yaw, variant, scale, seed
  and id. The count is still drawn so the stream doesn't move. This is
  what lets a port keep `creature:7` exactly where it stood.
- `scale` (number or range, drawn from the body's seed) and `rank`.
- The camp id is each body's spawn group, so herds, fights, elites and
  spawn scripts find camp bodies the way they find rows. A layer hunt
  only herds them when the camp names a `group` brain.
- Camp rows stand first. Pine's roster stood its population before the
  scripted bodies; first keeps Pine's tick-0 bodies identical.
- `shelter.models` + `spread`: placed library models of the right kind
  and share, bodies fanned round one place.
- `limbPoses` rows on `actors/creatures` (one per shard: the service owns
  the host's body step hooks).

## Roster-free paths

`boss.ground`, `population.elites` and `population.spawn-script` now get
the camped spawns and work with no roster standing (`populationRosterOf`
answers undefined). The elite releases a fight group's non-main bodies at
start (the rivals the roster used to make on call). A roster file in a
camp shard still installs only its body scheduler (`useNativeHuntBands`),
so bodies keep their clocks; the format needs a row for that later.

## The bug that ate an afternoon

The King's fight stayed at `intro` forever on camps. Bands, rivals,
roster, habitat, shelter: none of it. Bisecting showed any one camp
broke it, and the culprit was `decisions`: the
decision authority was handed the raw shard, so it never saw the camp
bodies and the keeper split the King's decision row differently. Feeding
it `campedShard(shard)` fixed it.

## Proof

`test/camp-port-pine.test.ts`: same bodies at tick 0, the proof tape plus
a 1200-tick walk lands the same events (herd paths may move a hair after
tick 60: the rivals' brains draw from the shared ai stream), and the
King's fight runs the same state trail and blows for 3000 ticks.
`test/camp-port-driftwood.test.ts`: same bodies along the tape, and a
herd fight blow for blow. The island has no population host to switch
off, so camps just replace its herd rows.

Port notes for shard lanes: don't declare `limbPoses` for the King (he
is unposed today); Pine's rain shelter will differ (camp shelter vs the
old WASM program).

Second commit: the roster-free hosts and the two zone proofs, with the
fixture that turns a zone's rows into camps the way its lane would.

Codex round 1 caught two real ones: the elite release could park
authored bodies on a shard of rows (and an ungrouped fight matched every
ungrouped body), and the decisions got `campedShard` even with no camps,
which floors strikes. Both now only happen in a shard of camps. A
restored rival held out of the world comes back hidden. Moving camp rows
first changes a camp shard's fingerprint, but no shipped shard declares
a camp yet, so there are no saves to migrate.

Codex round 2: a camp shard that drops `actors/roster.json` lost its
elites and spawn scripts with it (the family was gated on the roster
file), so a camp shard now stands them without one. Elite rivals are
matched on the live body's kind and variant. limbPoses rows share one
body step hook, so several rows pose side by side. Left as is: the
parked-body height sentinel (the same law the spawn-script adapter
already uses) and spread not bounded by a model's footprint.

Round 3 leftovers: two limb rows whose ids differ only by `.hitboxes`
are refused by name at install (they shared a step). Still held: a
legacy plan naming `population.*` hosts in a camp shard skips the
camp-shard elite discovery.
