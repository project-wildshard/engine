# HOST-AUDIT engine readers, fifth session (2026-12-09, lane ha-engine)

Engine v0.1.130 was live, pinning shard-format 0.95.0. Every Phase B row
had its F step done and waited on the engine, so this session wrote E
steps in the order that unblocks the most shards: HA15 creatures first,
since three zones (Pine, Nalati, Driftwood) wait on it.

## HA15: camps stand as spawn rows

- `creatureCamps.ts` (shared) turns `actors/creatures` camps into spawn
  rows. Every spawn reader then reads a camp's bodies the way it reads an
  authored row: bodies, brains, `when`, respawn, ranks, the leash and the
  page's model preload. The rows go in through `countedShard`, the one
  sim view, so a save restores the same bodies. The page loads the same
  rows (`declaredCreatures.ts`).
- The layout is seeded: the count from `min` to `max`, places in the
  disc, ring or `world/tags` volume, a rare roll, then a variant, a yaw
  and a seed per body. The seed is the camp's own, else the population
  seed plus the camp id. Body ids are `<camp>.<n>`, so they can't collide
  with a spawn row. `slots` caps the total, in camp order.
- A camp on a mover is laid out at the mover's rest pose. The bodies
  don't ride it yet: that's G16's carry.
- `campOf` keeps what a row has no field for: moves, group, level,
  shelter, and the respawn's `scope` and `unseen`. It's keyed by the
  camps list, which every copy of the shard shares.
- HD40: `campedShard` floors every creature strike row's wind-up at the
  population's `windup.min`. A slower row keeps its own value.
- The fallback stops per shard: once a shard declares camps, the server's
  `population.roster`, `population.shelter` and `population.environment`
  hosts install nothing, and neither does the page's `population.wildlife`.
  Elites stay until HA18.

## HA15: the new spawn conditions

- `spawnWorldHolds` reads `night` (the clock's own night phases), `phase`,
  weather bands, water depth over the ground at the row's `at`, `indoor`,
  a height band and quest flags. When a row has both `night` and `time`
  (the format's repair writes both), it reads `night`.
- Weather is read through `hostWeatherChannel`: the published sky's
  numbers, then its registers. Cover comes from the new pages index.
  Ground and cover are read once per row, since a row's `at` never moves.

## HA15: leash and budget

- `declaredLeash.ts` runs after the brains, so it can steer over them.
  A hit (health dropped) stretches the radius. A stall is no ground
  gained on the nearest player for `stall` seconds, away from home.
  - `reset` stands the body home at full health.
  - `return` walks it home with no strikes and mends `mend` of its health
    (all of it by default).
  - `guard` holds the body still and scales each blow by `damageTaken`
    through `damage.modify`, until a player is back inside the leash.

  The state is one adapter, so a save keeps a body walking home.
- `attackBudget.ts` answers the brains' `ai.claim` for the declared
  bodies. Each claim takes a token against the body's nearest player:
  - the cap is `attackers`, or a `bands` row when a level is served
    (nothing serves one yet; that's HA30's XP owner);
  - a kind is also held to its own cap in `kinds`, and only the kinds in
    `counts` are counted;
  - a token is held for the strike's wind-up, active and recover time;
  - a body's kind is `boss` for a boss row, `ranged` past 6 m of reach,
    else `melee`, because creature strike rows have no kind field.

  Tokens are not saved.
- Left for HA15: `ring` (the rest circling) and `rouse` are brain
  behaviour; group brains for a camp's `pack`/`herd`/`flock`; `shelter`;
  burrow and breach motion (the moves are on `campMoves`); the respawn
  `scope: camp` and `unseen`; level bands feeding con colours. Each
  needs a brain hook, a motion mode or HA30's level owner.

## HA12/HA13: the pages index

- `scenePages.ts` (shared) is the one reader of `world/pages`. It
  answers a point's page (the smallest near page that holds it) and its
  layer (and what that layer hides, the sky included). It says whether a
  point is covered: an `indoor` page, an interior or a cave. It also
  answers an interior's light, look, weather mute and exits, the
  backdrop pages, the scene steps that must add no collider (a backdrop,
  or `collide: false`; HD39), and a piece's shadow rule by tag.
- Wired so far: the spawn `indoor` condition. The renderer half (drawing
  backdrops, interior light and weather mute, hiding layers, shadow
  flags) and the collider filter in the scene build are the next steps.

## HA20: senses and stealth

- The species row's new fields are read by `bindCreatureSenses`, the
  one place every brain asks whether it notices a player:
  - `height`: a player past the gap goes unnoticed, except within
    `reveal`;
  - `behind`: sight outside the cone reaches that share of its range;
  - `light`: below `light.below` the sight range is scaled. Light is an
    interior's own (from `world/pages`), else the day phase: night 0.1,
    dusk 0.4, dawn 0.5, golden 0.8, day 1;
  - `alert` and `lose` drive the awareness events below.
- `worldSenses.ts` installs `actors/senses` (nothing without it):
  - cover in `world/tags` volumes or tagged points' radii, for a crouched
    or still player, never when mounted or carried, and not during the
    row's exceptions;
  - the stance scales;
  - noise from sprints, strikes and named events (`raise`), which fades;
  - ambush through `damage.modify` on a body unaware of its striker;
  - safe volumes, which bar or push creature bodies after their grace,
    by layer;
  - the talk grace, which needs `lendTalking` from the talk owner.
- Each body's awareness of each player emits `senses.noticed`, then
  `senses.seen` after `alert`, then `senses.lost` after `lose`. The
  default lose is half a second, since brains ask at their own rate.
- `PlayerSim.crouching` is new: the walking control kept the crouch
  private.
- Left: noise from shots and landings (no server event yet); the
  ambush `crit`; a safe row's `weather` flag; and the format's event
  contracts, so scripts and quests can listen to the three events.

## HA17: the ride fields on the one riding primitive

- The declared riding primitive (`declaredRiding.ts`, CC40b1) already
  rode any species with a `mount` row. It now reads the HA17 fields:
  - `turn` (degrees a second) scales the reins' turn rate at every gait;
  - `jump` (metres) sets the take-off speed, and 0 never jumps;
  - `stamina` replaces the reins' own steed rates as a share of the
    steed, so `winded` and its 25 % resume carry over, and the steed is
    already in the body's save;
  - `tame`: a mount act on an untamed body starts a hold. After `hold`
    seconds in reach the player tames it and is seated, and only they
    may ride it. Tamed bodies are in the ride's save (an optional field,
    so older saves restore);
  - `release`: a hit (the rider's health dropped), a fall, water over
    the feet, or cover with `indoors: false` ends the ride. Every end
    (dismount and death too) emits `mount.released` with the row's
    `hook` and the cause;
  - `indoors: false` also refuses a mount under cover (the pages index).
- Left:
  - `riders` (passengers), `deck` (G16 movers carrying riders) and
    `saddles` (no server bag query here);
  - `tame.item` and `tame.calm`;
  - the nine `riding.*` hosts. Their outputs feed elites, weather and
    stealth (`run.groups`, `run.wild`, `run.taming`), so switching them
    off per shard has to happen with the shard's Z, when its hunt, herd
    and elite rules move to its WASM. Until then a shard should not
    declare `mount` rows beside them: both would claim the ride act.

## HA30: the XP owner

- `playerXp.ts` (server) sits on the `player/levels` reader. It pays:
  - `kill` to every player the host credits a death to, through the new
    `host.credited` listeners that the host's credit rule tells. A camp
    body pays at its camp band's low level, any other foe at level 1;
  - `quest` when a player's quest step goes to none;
  - `award` for the other kinds' owners (find, gather, craft, daily).

  Each player's XP rides their own line, `progress.xp`. It's a joined
  host adapter, so a room's save keeps it and older saves restore.
- The page serves `progress.level`, `progress.xp` (into the level) and
  `progress.xp.next` from the row and that line (`progressReads.ts`), on
  both declared-HUD installs. The badge and XP bar widgets from HA28 now
  have their owner.
- Left: XP across rooms. It lives in the room save, not the PlayerDoc
  (that needs a store slot and a save-lock bump). Also left: the grid
  data cell's HUD, level bands feeding the attack budget (the `level`
  port is ready), and con colours on creature names.

## Main red on 94c2fdf8f, fixed forward

- Hosted CI's rerun of the HA15 push failed in
  `test/nalati-entry-prerequisites.test.ts`. The push gate never ran
  that file, because it's a related test only through `clientPlan.ts`.
  The wildlife feature now asks `declaresCamps(ctx.product.shardfile)`,
  and the test's product double had no shard file. The double now
  carries one with no camps. Every other test that touches the gated
  population paths (24 files) passes locally.

## HA20: shot and landing noise

- The player now counts its deeds (`deeds.shots`, `deeds.lands`), and the
  senses hear `shot` and `land` noise rows from them. `swung(seq, heavy,
  shot)` marks a native ranged shot. Strike noise now reads the swing
  count, not the confirming seq, so a declared kit strike (seq 0) is
  heard too. A shot is heard as a shot, not also as a strike.
- Still left in HA20: `ambush.crit`, the safe row's `weather` flag.

## HA15: camp respawn scope and unseen

- `installDataRespawns` takes the shard and reads each body's camp. A
  `scope: camp` respawn stands the camp's bodies together, once all are
  down and every wait and fade is spent. They stand as a group, so the
  first body back can't block the rest.
- `unseen` waits while any unparked player within 60 m faces the spot
  (within 70 degrees of their yaw). It's a facing test, not a ray: cheap,
  and it's enough to stop a body popping in front of someone.
- HA20 crit and the safe row's `weather` stay open. The engine has no
  crit owner, and the `weather` flag's meaning isn't written in format.
  Ask ha-format.

## HA17: the taming item

- A mount row's `tame.item` must be in the player's bag to start a
  taming, and one is spent when it takes. Bags reach readers through a
  small `ownedBooks.ts` registry that the owned book fills; importing the
  owned book straight from riding made an import cycle. Without bags (a
  room with no owned book) an item taming never starts.
- `tame.calm` is still open: format doesn't say what calm holds.

## HA15: the budget's ring

- A body the attack budget refuses is kept on `budget.ring` for 0.75 s
  after its last claim. Inside `inner` it backs out; between inner and
  outer it circles at half speed, and a hash of its id picks which way,
  so a pack splits both ways. Outside `outer` the brain closes in as
  before. It sets motion over the brain the way the leash does.
- `rouse` (at most so many of a pack roused at once) is still open. It
  needs a pack's notion of roused, and the brains don't share one yet.

## HA19 guard, before the 0.96 pin

- shard-format 0.96.0 adds the quest table (world conditions, step
  `fail`, counted `goal`). Our reader reads flags only, so a night-only
  `done` would pass by day. Asked by the coordinator.
- `refuseUnreadQuestRows` runs on the raw `quests/quests` rows before
  `DeclaredQuests` parses them, so it holds under either pin. It refuses
  any `world` key holding an object anywhere in a quest row (a world
  marker's `poi: 'world'` is a value, so it passes), and any step `fail`
  or `goal`. Achievements' `goal` text is outside the quest rows, so it
  passes too. Format's notes: shard-format
  project/journal/2026-12-09-host-audit-ha18-ha19.md.
- Queued after it: the senses events and the four world reads, the new
  encounter fields, and the quest table reader, which lifts this guard.
