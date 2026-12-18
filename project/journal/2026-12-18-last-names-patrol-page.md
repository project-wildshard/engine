# The patrol page's rows take its own names (12-18, last-names)

Lane last-names, Jake's "go 1, 2". Format 0.123.0 deleted
`timed.encounters`, `elite.construct` and `elite.entry`, but the engine
still used them as the names of the rows it stands from a patrol stand's
page. Those were the last places the three names lived in engine
source. Now the rows are keyed by the stand page's own parts:

| Was                | Now                   | From                 |
|--------------------|-----------------------|----------------------|
| `timed.encounters` | `patrol.page`         | the stand's `page`   |
| `elite.construct`  | `patrol.elites`       | `page.elites`        |
| `elite.entry`      | `patrol.elites.entry` | `page.elites`        |

The installers keep their phase and rank (world 80, world 75, play 100).
Ties are broken by kind name. `patrol.elites.entry` still sorts before
`practice.course` at play 100, so the install order is unchanged. The
row types are `PatrolPageRow`, `PatrolElitesRow` and
`PatrolElitesEntryRow`. The host ruler's mirror (`roots.mjs`) and the
table page's stand kinds follow.

`git grep -E 'timed\.encounters|elite\.construct|elite\.entry' -- src`
is empty. No migration or refusal needs the old names: format 0.123.0
refuses them itself. The unused Nalati constants in
`plains-assembly-input.json` went too.

## final-sweep's three leftovers

- The page's `PatrolEncounterView` has no spawn verbs now. Its throwing
  `spawnRider`, `spawnLine` and `dissolve` are deleted.
- The page's elite output refuses a patrol action
  (`patrol-rider`, `patrol-line`, `patrol-dissolve`) while it prepares
  the bank. It no longer reaches into the view. Only Nalati declares
  those actions, and its patrol loan was never null, so reaching one
  threw before and still throws. The output loans no longer carry the
  patrol. The construction keeps it for the night's kill count.
- `arenaRoom.riderOwner` returns null. The page follows the server's
  fight and never decides, so it never spawns storm riders. Dropping
  `setEliteDamage` there means Nine's arena no longer reaches
  eliteBrain, so the host register is re-fed (`--feed`, four rows).
- `NativeEliteServices.rock` is gone, along with its identity and
  finite checks and the entry row's `rock`. The wind host reads its rock
  from game/elites.

## Proofs

Same product (pinned Nalati r33) on engine main 5c050049c and on this
change, each run digested:

- port, 3,180 ticks: identical, 3 blows;
- ride (`WS_FIGHT`, the Titan), 13,736 ticks: identical, 4 blows and
  114 damage, restore at 250 identical;
- argymaq (the King's elite), 41,500 ticks: identical, 23 blows and
  608 damage, restore identical.

Driftwood's port of 1,440 ticks digests the same on both engines. Nine's
pin has no runtime plan, so its standard proof is the engine product
tests (`nine-items-product`, `ha14-3-nine-arms`). Pine's are the
elites-fold, ha14-3 items and quest-chain day, night and complete runs.
All of them ran with the 116 test files that name a touched module (123
files, 3 workers): green after the register re-feed.
