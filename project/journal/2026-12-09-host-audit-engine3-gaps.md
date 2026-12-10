# HOST-AUDIT engine lane 3, second session: the port gaps (2026-12-09)

Lane ha-engine3 again. The first session made Pine and Driftwood play
on camps and Nalati sneak on `actors/senses`; this one closes what
still blocks those zones' Z steps, plus three format rows (format
0.102.0, the format half of the lane).

## Old room saves after a host switch (HA29 on HA15 and HA20)

A standalone room's continuation is the sim snapshot. Two things stop
an old one restoring after a port:

- Senses: the only difference is the old stealth host's seats adapter
  (`shard.nalati.stealth.crouch`), saved with no owner left. It now
  retires by name before the restore (`retireNativeStealth`): the
  `player/stealth` system id while the product still ships the rows,
  else the one saved adapter whose value is a stealth seat. The senses
  keep no save, so the room comes back exactly: the proof restores a
  240-tick save on the old shard and on the ported one and walks both
  600 ticks with a blow every 60: same bodies, same blows, same ticks.
- Camps: the world itself changes. The level lists the camp's rivals
  (the roster made them on call) and one body moves in order, and the
  roster, rain shelter and King pose continuations have no owner. The
  exact restore is refused, as any changed world is, and the fresh
  world now carries the save's progress (`carryRefusedNativeProgress`):
  flags, each quest's step by id, other players' books, kill credit,
  the quest records (`questState`: rewards, creature records) and the
  filed receipts (`ledgerDedupe`, so nothing pays twice). Bodies,
  script memory and owners restart: HA29's rule (HD23). Before, a
  native world kept only its flags, and only on a paged cell.

Why not an exact restore on camps: the physics bytes hold the old
body set, and two rival bodies would stand with no saved collider. A
by-id restore across that is the kind of half-restore that corrupts a
room quietly; progress is what the plan says a save keeps.

Proof: `test/save-host-ports.test.ts`.

## Shelter spread bounded by the model (HA15)

A camp's `spread` rings its bodies round a shelter place. Under a
placed model the ring now stops at the model's own shelter radius (its
footprint at the pose's scale), so a 12 m spread round a 3 m crown
stands every body inside the crown. A tagged point has no size and
keeps the spread as written. Proof: `creature-camps.test.ts`.

## A spawn script short of bodies is refused (HA15)

With no roster a script's bodies are the rows its camp lends (its own
spawn group). A script that can hold more bodies of one kind and
variant at once than it is lent (one per slot its spawn rows of that
identity fill) used to throw at the spawn that came up short, mid
night. It is now refused by name at install: `Spawn script pine.night
can stand <n> <kind>.thrall bodies at once but its camp lends 1`. The slot
count is an upper bound (two slots may never be full together), so a
script that never fills both still needs both lent; that is the safe
side, and every shipped script passes. A roster world is unchanged.

## A kept plan naming population hosts on camps is refused (HA15)

Picked the refusal over standing them. A kept plan (CP16) that names
`population.*` rows runs them as written; on a shard of camps that
meant a plan naming only the roster stood no elites and no night
script, silently. Making the family fill in around hand-picked rows
would guess what the author meant. So a shard of camps whose plan
names any `population.*` host is refused by name at prepare, naming
the hosts, and a camp shard's plan names none (writers stopped writing
them at OF29e3): the family stands the elites and every script no
elite owns from their files. The old shard still runs its kept rows
as stored. Proof: `camp-port-pine.test.ts`.

## The body scheduler as a row (HA15, format 0.102 `creatures.schedule`)

A camp shard kept its roster file only for `hunt.bands`, the body
scheduler (who thinks every frame, who rides the distance bands). The
format's new `creatures.schedule` ({states, scripted}) says the same
as a row: `installBodySchedule` stands it in `installRuntimeCreatures`
before any other band owner; a camp shard's roster branch defers to
it. Read loosely (`declaredBodySchedule`) until engine pins 0.102, so
the code lands now and wakes with the pin. Proof: Pine on camps with
no roster file and a schedule copied from the roster's bands plays
1200 ticks with the same bodies and blows as with the roster file;
with neither, only the layered species' data bands stand.

## Senses pages (HA20)

- The crouch answer moved onto the client plan's `prepare-play` phase
  (`installClientPhase`), on the entered scope: a page, a regional
  runtime entry (which runs the plan directly and got nothing before)
  and a data cell's stay each stand their own product's, and it leaves
  with them. A resident half (`planLifetime: 'resident'`) stands none.
  Left: a grid's lone home page still answers on its page scope, as it
  installs the plan there.
- `stealth.entry` no longer needs `player/stealth` on a senses shard
  (the plan admission's section list), matching format 0.102.
- The touch crouch disc: a `crouchDisc` row ({icon, label}) draws a
  disc whose press flips the same latch and is lit while latched. The
  glyph goes in as text, never markup (the disc's icon slot takes
  platform SVG through innerHTML). Reads the row loosely until the pin.
- `except: striking` now fires for the native held blade: its seats
  wrote no `swing.t` (only the swept seats did), so senses never saw a
  swing. The held seat writes it from its melee clock like the swept
  one, which also puts the swing phase on the wire for others (RP6).
  Proof: hidden crouched in the grass, never hidden mid-swing, hidden
  again after (`senses-stealth-parity.test.ts`).

(The senses page work above landed as its own commit, after the camps
one; the disc's own proof waits for the 0.102 pin, since the pinned
schema refuses the row until then.)

## Pine's rain shelter on camps: what differs, and why (HA15)

Not made identical; this is the exact list for the shard lane and
Jake. The old host (`population.shelter`, `actors/shelter.json`) is a
WASM program over herds; the camp shelter is a data rule over bodies.
Pine's rows: kinds deer, elk, boar; `wet` 0.3, `dry` 0.05; trees of
height >= 20 m (`bigTree`) within 90 m (`reach`) of the herd centre,
scored by height (0.8) and crown cover (12); the spot 2.2 m (`clear`)
off the trunk; members wander within 3.5 m (`spotR`); after the rain
the herd is walked home and held within 10 m (`homeR`) for 90 s
(`homeHold`); saved.

The closest camp declaration: one `shelter` per deer/elk/boar camp,
`weather: [{channel: 'rain', min: 0.3}]`, `models: {kinds: ['crown']}`
(Pine's library marks no tree as shelter yet: the port adds `shelter:
{kind: 'crown', share}` to the tree rows of 20 m and up), `reach: 90`,
`spread: 3.5`, `back` for the hold. What still differs:

1. Choice: the old picks one tree per herd by the program's score
   (height and crown cover); the camp picks the nearest sheltering
   model per body. Herd mates can split between two trees.
2. Hysteresis: the old shelters from 0.3 and lets go below 0.05; the
   camp shelters inside its band and lets go `back` seconds after
   leaving it. Between 0.05 and 0.3 the old stays under the tree.
3. After: the old walks the herd home and holds it within 10 m for
   90 s; the camp holds bodies at the tree for `back` and then lets
   the brain and leash take them home.
4. Stance: the old moves the herd's wander goal, so brains still run
   (a deer under the tree still flees); the camp steers over the brain
   each step and cancels attacks, so a sheltering body does not react.
5. Spot: the old stands the herd 2.2 m off the trunk and wanders it in
   3.5 m; the camp stands a lone body on the place (stopping 1.5 m
   short) and rings several at `spread`, now never past the crown.
6. Saves: the old saves each herd's shelter; the camp re-reads the
   weather on restore and walks a held body back.

Why not close it here: 1, 2, 3 and 5 are the program's own rules
(`shelterScore`, `shelterStep`, `shelterGoal`, `shelterPlace`), one
zone's tuning. By the rule that is the zone's WASM, or new generic
camp fields (a let-go band, a home hold, a trunk clearance) that need
Jake's say and a format row. 4 is a real camp-shelter choice worth a
row of its own (shelter as a goal the brain walks to, versus a
steer): it changes every camp shard, so it is not slipped in here.
