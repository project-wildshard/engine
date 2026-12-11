# Wave 2's Pine and Driftwood pins land, their tests follow (lane w2-ship-pd)

The w2-cut lane could not land Driftwood r19 and Pine r23: they turned about 20 test files red at the push gate,
tests pinned to the roster-era products. This lane uploaded the Wave 2 builds, Pine 0.0.24 (r25: the hare camp on its
own stream, quest views still off) and Driftwood 0.0.19 (r20: camps, views and eight Wave 2 switches), and lands their
pins with the tests moved onto what those products ship.

The pins: Pine r25's `shard-pin` branch fast-forwards; Driftwood r20's is squashed on top (a merge commit can't be
committed by pathspec). `staging.json` collided (a live snapshot), so `pins.ts refresh --channel staging` rewrote it
(27 heads).

## The tests that read the roster-era products

17 files went red on the two pins (22 tests). They split three ways.

**The HA15 port proofs had no old side left.** They played the pin as the old
host and a test-made copy of it on camps, tick for tick. Once the pin *is* the
camps, that copy is gone. `campPort.ts` grew the inverse,
`uncampedCreatures`: the rows read back from the camps' points, in the old
rows' order. Checked against the last row pins before deciding to lean on it:
it gives Pine r21's 182 rows exactly, and Driftwood r16's 35 but one field
(`respawnWhen.fade` 1.5 s on creature:21, which a camp's respawn cannot say;
Driftwood shipped it that way). Rivals and the hares (own stream) are left
out, as the old host never stood them as rows.

`asRows`/`rowsProduct` also cuts the camps' own sim script (Pine's camp-goal
rain shelter, `camp.*` commands). r25 dropped `actors/shelter.json`, so
no pinned zone ships a herd shelter now. The old shelter host stays until
HA15's delete, so its tests need a program. My first attempt froze r21's file
and module into a fixture. The push gate's zone-snapshot guard (J507: no
checked-in zone copies) refused it, and it was right to. So the program is a
made-up one: `madeUpShelter` in `returnPrograms.ts`. It is a 20-line shelter
on the host's own contract (its four signals and its fields and channels),
frozen with sharddev's compiler like the marsh programs. `asRows` lends it as
the shelter file, on the roster's own environment and the zone's weather step,
and population-platform's made-up marsh rows run it too. Its numbers match the
old ones: the wander goal is {2, 0, 2}, and the declared herd walks in under
its tree.

With that, the old side is the shipped product turned back into r21. The
camped side is the shipped product itself, not a test copy, so the proofs now
check the real port:

- camp-port-elites (8): walk, herd and elite fights, and the King's fight are
  equal tick for tick. The hares and rivals are left out of the body rows.
- camp-port-herd-blows (Driftwood): the herd fights blow for blow.
- save-host-ports: a room saved on the rows opens on the shipped camps.
- The old-host tests (native roster, elites, shelter, weather row, population
  section) run on `asRows(Pine r25)`.

camp-port-shelter had already planned for this ("once the pinned product is
the port itself ... no old product to stand"). It still read the old shelter
file for its tree list, so it now takes the `crown` points from `world/tags`.
It also reads the goal as the brains read it: `campGoal`, which r25's rain
script sets, before `campShelterGoal`.

**Other things the products now ship:**

- species-health-fallback reads the ranks off `campedShard` (Ironhide's rank
  is on his camp now).
- forest-ordinary-ghosts reads the plain deer and the ghost off the stood
  rows, and drops the camp group from the added ghosts.
- headless-population-returns counts the camp bodies.
- Driftwood r20 ships HA14, with the sword policy on `combat/items` swept and
  no `held/melee` section, so native-held-melee-section turns around. The
  section is the shipped policy put back (`onSection`). On it, the sword still
  swings three blows, and the shipped swept policy lands the same blows.
- side-installers lists Pine's page-only view modules under KNOWN, like
  Driftwood's and Nine Dragon's.
- engine-lift/pins.ts loses `pineLife` (nothing read it) and `pineShelter`
  (the made-up shelter replaces it).

**Left for HA15 D:** shelter-contract.yml (report only, daily) defaults to
Pine and reads `actors/shelter.json`. No pinned zone ships one now, so it
will throw (continue-on-error) until the old shelter host and its job go.

## The register follows the pins

The push gate's split suite found host-register-feed red on the new pins
(my widened run had missed it: it names no zone).
`host-ruler.mjs --feed` gives:

- Page features go from 29 to 27 and file families from 68 to 67 one-user
  counts.
- `installClientAmbientLife` has no users left: Driftwood r20's ambient life
  is a view module. A silly row with no users fails the register's own check,
  so it is `dead` now, with the reason in its note.

At first the feed also wanted the `dead` row for `population/shelter.ts` to
list Driftwood, Nalati and Pine. That came from w3-deletes' HA9 bridge
(e0cc4fa04), which took the shelter host out of the switch the ruler reads.
w3-deletes fixed it forward on main (6e68dde49), and on that main the feed
asks for nothing more.
