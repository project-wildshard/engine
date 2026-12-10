# HOST-AUDIT engine3, the senses sub-lane: stealth moves onto `actors/senses` (HA20 E)

The shard lane hit a gap porting its grassland zone onto `actors/senses`:
the engine still stood the old `player/stealth` host (grass meter,
crouch law, Hidden states, the bow's x2 from Hidden) whenever the client
plan named `stealth.entry`, and the senses had no way to read the grass
the zone hides in. So a port would have run two stealth hosts, one of
them blind.

## Field cover reads a baked world field

- Format 0.100 gave a `field` cover a `worldField` ({id, channel, min}):
  in cover where that `look.fields` channel is at least `min` at the
  player's feet. `worldFieldSample.ts` (shared, renderer-free) reads a
  `bake` field off format's 0.101 byte layout (no header, rows from min
  z, channels together, little-endian, u8/u16/f16/f32) and samples it
  bilinear between cell centres, which is what the page's
  `LinearFilter` texture shows. Outside the field it's the rest value.
- The server reads only baked fields. A cover over a `bodies` or
  `script` field, an undeclared field, a missing file or a file of the
  wrong length is refused by name at install, never a silent "never in
  cover". A `bodies` field could be stamped server-side later; nobody
  needs it yet.
- A field cover that also names tags hides only inside them (the field
  narrows the tags). With `tags: []` the field alone decides.
- The page still lends baked fields at rest (HA7's next step); the
  decoder is shared so that step can fill `WorldFieldCells` with it.

## Ambush only catches a body that senses

- `ambush` used to double every player blow on a body the senses had
  never heard from, so every population creature (no species senses,
  never observed) took x2 from a standing archer. Now a body is
  ambushable when its species has senses (`timers`) or its senses have
  answered once. A senseless body takes the plain blow.

## The senses stand with no declared spawn

- `installRuntimeCreatures` returned before anything for a shard with no
  declared spawns, senses included. The grassland zone has none (its
  creatures are population bodies), so the senses never stood and,
  with the old host gated off, nothing hid the player. World senses now
  install there too; they keep no save, so old runtimes restore the same.

## The old host stands down

- `prepareNativeStealth` installs nothing when the product has
  `actors/senses`; `nativeHeld`'s `nativeStealthOf` is then undefined,
  so its sneak multiplier is 1 and `noteShot` a no-op. The senses
  register the SS3 `stealth` key, so `missingInstallers` stays quiet.
- Page: `stealth.entry` still attaches the night, enters riding and
  tells the herd and the mount where a shot landed (none of that is
  stealth), but builds no `StealthController`, meter or bow multiplier
  and reserves no stealth memory. With no stealth controller nothing
  answered `player.crouch` and the page's default is "not allowed", so
  a senses shard could never crouch on the page: `sensesView.ts`
  answers it (held: always; toggle: latch per press) when the senses
  read a crouch (a crouch cover or a `stance` row).
- Differences from the old host, on purpose: crouch works anywhere (the
  old law only allowed it in long grass); ambush hits any blow on an
  unaware sensing body, not just the bow for 4 s after a Hidden shot;
  no grass meter, Hidden pip or crouch disc on the page.

## Commits

- `feat(senses): field cover reads a baked field`: the field reader,
  field cover, ambush on sensing bodies only, senses with no spawns.
- `feat(stealth): senses stand the old host down`: server and page
  gates, the page's crouch answer, SS3's `stealth` key description.
- `test(senses): ported stealth plays as the old`: the proof.

## The proof (test/senses-stealth-parity.test.ts)

- The pinned grassland product, opened as shipped and again with an
  `actors/senses` section derived from its `player/stealth` rows. The
  old law's Hidden is crouched with cover = (grass - floor) /
  (low - floor) >= hiddenCover and no threat near; so the field cover's
  `min` is floor + hiddenCover x (low - floor) = 0.915 m (as a share of
  2 m), notice 0 (unseen at any range), ambush x sneak.multiplier (2).
  The field is the old host's own `grassStandingAt` baked at 0.125 m
  over the walk (f32), added to the look and the server's files.
- A 2040-tick crouched walk into the grass, a stand, a crouch, out:
  the old host turns Hidden on/off at ticks 787, 1207, 1327, 1633; the
  senses at 783, 1200, 1320, 1630. Same spans; the old host lags 3 to 7
  ticks because it decides at 10 Hz over a crouch its walk rules also
  read at 10 Hz. The test allows 0 to 12 ticks of lag, never a lead.
- The bow: standing shot 43 on both, shot from hiding 86 on both. The
  shipped leopard is a population body with no species senses, so the
  proof binds senses (`notice: 20`) to it and asks them each tick, as a
  camp body's brain will once the population moves onto camps.
- Not proven here: "seen". The old Noticed/Detected came from pack and
  herd awareness (population); the senses' seen comes from species
  senses on declared bodies. That parity waits on the camp port.

## Codex round 1 (6 findings) and what changed

- Fixed: a NaN or infinite baked cell sampled as NaN, which no `< min`
  test refuses, so it granted cover. Decode now refuses it by cell.
- Fixed: a senses cover's baked field is a server read by hash
  (`serverHashReads`: skin rigs plus `serverFieldFiles`), so a named
  bin reaches the room's eager assets, the cook's server pack and the
  cooked-folder loader; before, only the parity fixture put it there.
- Fixed: the page read `player/stealth` before choosing the senses
  branch; now only the old controller reads it. The crouch answer
  stands on every page mode, not just `full` (a native page's stealth
  entry stands the old controller down in each).
- Fixed: a loosed arrow called `swung` without its shot flag, so a
  senses `shot` noise row never heard the native bow (a strike row
  did). `deeds` is never saved, so no save or digest moves.
- Held: population bodies have no species senses, so they never become
  ambushable; the proof binds senses to the leopard itself. That waits
  on the camp port (the lane owner's), where camp bodies sense.
- Held: a room snapshot taken with the old host (its adapter under
  `player/stealth`'s `system`) won't restore on a product that adds
  `actors/senses`; that is a new shard version, so no room carries one.
- Held: the native held melee leaves `swing.t` unset, so a cover row's
  `except: ['striking']` never fires for it; the weapons lane's.
- Format question: client-plan admission still requires `player/stealth`
  for a `stealth.entry` row; a senses port must keep the rows (or drop
  the entry and move night/riding elsewhere) until format relaxes it.

## Codex round 2 (8 findings) and what changed

- Fixed: cover returned before hearing, so an archer in zero-notice
  cover was never heard by a body standing in their shot's sound. A
  fresh sound now reveals its maker, hidden or not (the format's own
  words: "a sensing body inside a fresh sound notices its maker").
- Fixed: u8/u16 cells were divided into float32, so a cell of exactly
  1/65535 fell short of a `min` of 1/65535. The integers are kept and
  scaled at the sample.
- Fixed: the cook's source carries no output descriptor, so its server
  pack never saw the field files a cover names; it now passes its own
  sections. An older or unreadable senses section names no field
  there (safeParse) instead of throwing during asset selection.
- Held: the senses page answers crouch but draws no touch crouch disc,
  and the keyboard works only through the Player's raw KeyC/Control
  keys (the old controller pushed its input context). A crouch disc is
  a page row the format doesn't have yet.
- Held: the grid's home page answers crouch on the page scope (it
  outlives a cell) and a regional runtime entry, which runs the client
  plan directly, doesn't install the answer at all. Both want the
  answer on the client plan's entered scope; next row.
- Held (format): plan admission still requires `player/stealth` for a
  `stealth.entry` row.
- Noted: the parity test proves two scripted server cases (the bytes
  and the prey's senses injected, crouch sent as a command, no noise
  row). Cook, page and noise are covered by their own tests, not it.
