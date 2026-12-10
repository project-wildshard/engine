# HOST-AUDIT engine readers, eighth session (2026-12-10, lane ha-engine)

Main sat on b3ba2a728 (ha-engine3's camps and senses, the 0.101 pin,
the r5 open-plot pins) with its full `ci` still running, so this
session built in the worktree and held its lands until the v0.1.134
cut had its sha.

## HA14: arms from `items.arms`

- `armsSlots.ts` projects `combat/items` `arms` onto the held slot
  grammar the server's arms (`prepareHeldArms`, the arsenal the
  engine stands when no plan names a held host) and the page's claims
  (`held.claims.prepare`) already read. Each slot's held document is
  its item row's `held`: a blade's passes, a bow's, a polearm's or a
  firearm's page. A firearm keeps its muzzle light (the presentation's
  own default); the arms carry no polearm `geometry` or blade starter,
  so neither is written.
- The arms win over `held/slots.json`, so a ported shard can keep its
  client plan row naming the file it dropped. Slot ids are the arms'
  own, and the arms id gives the step and input namespace as the
  file's did, so saves restore either way (the test plays the pinned
  arsenal both ways tick for tick and swaps saves).
- A tool (grapple) slot is refused by name: the arms carry no
  presentation file for it. No shard has one today.

## HA14: heal and other ticks

- A timed effect's `tick` that isn't health damage is now a
  `tickChange`: a heal raises health to at most max health, and any
  other attribute moves its base, so the effect's own modifiers still
  scale over it (two stacks of +5 stamina under a x2 modifier read
  (10 + 10) x 4). Both the room's status owner and the page's player
  binding run it, per stack, for any target the owner holds.

## HA18: scripted fights begin on a verb

- `Do.encounter(5, 0)` (`ENCOUNTER_BEGIN_VERB`, beside the guard's
  4) begins a `scripted: true` fight from its bound decision row: it
  arms if dormant and the intro starts on the next step. Players in
  the arena, or striking, never begin it. After a wipe or a reset it
  waits again, armed, for its row. On a fight that isn't scripted the
  verb does nothing.
- The install refusal is narrower now: only a scripted fight that no
  decision row binds is refused by name, since it could never begin.
- Format: please name verb 5 in the encounter command's docs.

## HA28: setting write-back

- The page now draws the `setting` widgets (`declaredSettings.ts`) as
  option-button rows in the game menu's Settings, in the tab its
  `group` names (game sits in System). They left `waiting`.
- A choice that writes back (an `index` field, or a flag on any
  option) goes to the authority as a new act, `setting` (wire id 12:
  the widget id and the option's place, u8). Only the engine's own
  act table changes. A room built before it refuses the message as an
  unknown act, and page and room ship in one release.
- The room's owner (`settingWrites.ts`) checks the choice against the
  shard's own widget rows: a declared setting that writes back, an
  option in range, a player in the world. Then it writes that
  player's index field through the script state (a new
  `writePlayerField`, in a script effect's bounds) and sets the chosen
  option's flag while clearing the others. Anything else is refused
  and counted. The `writes` string stays the page's: the wire carries
  no words.
- Script state field names allow no `_`, but format's index field
  regex does. Such a field could never be declared, so nothing breaks,
  but format could narrow it.

### Codex round 1 on the write-back (8 findings) and what changed

- The live wire codec is the `@wildshard/wire` package (1.5.0), which
  declares the act arms; it has no arm 12, so the page's send would
  throw `Undeclared arm setting`. The legacy codec in `messages.ts`
  carries it, but rooms read the live one. So the page doesn't send
  yet: its choices stay its own, and the room's owner, route and
  checks wait, tested, for a wire minor that adds the arm (and a page
  that sends only to a room that says it reads it). That's the next
  step, for whoever cuts `@wildshard/wire`.
- An index that can't be written (no script state, no seat yet)
  refuses the whole choice, flags included, and a shard with an index
  but no script lane boots (it used to throw).
- The other options' flags clear before the chosen one sets.
- Left as is, with reasons: the lead's book raising setting flags on
  the world's flags is how every player flag works on the lead; a
  setting's flags are declared quest flags (format rule: each on one
  option of one setting). The dedicated room's per-account documents
  don't keep the index yet (the room snapshot does); that comes with
  the send. Native-plan and grid-cell pages draw the rows with no
  route behind them, which is harmless while nothing is sent. The page
  reads the index by its field name.

## HA7: the page reads baked fields

- A `bake` field's cells now come from its file on the page, decoded
  by the same `bakedWorldField` the server's senses read (ha-engine3
  built it: u8, u16, f16, f32), sampled at each cell's centre into the
  RGBA8 texture. A file the page doesn't hold, or bytes that don't fit
  the layout, leave the field at rest with a warning, never a throw.
- Left for HA7: script writes (`view.worldField`, 106: it needs the
  view lane to lower an id outside `SCRIPT_COMMANDS`) and the mask
  target.

### Codex round 2 on the write-back (4 findings)

- The room claims the setting flags as personal at the first choice,
  not at startup, so the dormant route changes nothing today.
- The page reads the index by its declared scope (`declaredFields`
  `value`), not by name, so a shared field of the same name can't
  shadow it.
- With no send, the wire's index only seeds the page's pick, so a
  click is never painted over.
- Left: grid-cell pages (`dataCellHud.ts`) don't draw settings yet.

## Pins: Thin Ice r6 and three more

- Four pin branches sat on origin: Thin Ice r6 (after its 0.0.5
  upload), Sky Race r5, Starfall Observatory r5 and Nalati r14. They
  ride one line, cherry-picked. Nalati's `staging.json` conflicted, the
  line kept its own copy, and `pins.ts refresh --channel staging` then
  put Nalati's upload 14 back from the live staging release.
- The first land stopped at `host-register-feed`: Nalati r14 now
  reaches `riggedHulls.ts` (the quadruped rig) and stands one more
  single-shard page feature (28 to 29). The register is fed from the
  pinned products (`host-ruler.mjs --feed`) in the same land.

### Codex round 3 on the write-back (7 findings, the last round)

- A refused choice now claims no flags (the claim moved after the
  checks).
- The rest belong to the send, and the send needs all of them first:
  setting flags kept per player (the lead's book raises its flags on
  the world's today), the dedicated room's account documents keeping
  the index, a page that sends only to a room that says it serves
  settings (native-plan rooms install no route), refusing an index
  that is an item-projected field, the page writing the option id to
  `writes`, repainting when the owned index arrives, and grid-cell
  pages drawing the rows. With the page not sending, none of these can
  happen today.
