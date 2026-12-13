# The Titan's room compare runs to the win, with two players (titan-6)

The room compare's line now carries everything a tick changes that a
player or a page could see: every player and their seat, the fire's
cells, the whirls (drawn and their laws), the toasts, the feeds, the
boss and elite records, the feat counts and the published encounter
row. The pilot rides on past the riders to the heart's fall, walks to
the reward and takes it. Old fight and brain branch match on every
tick, alone and with a second player who waits by the spawn until the
fight starts and then stands in the ring; each of the two takes the
reward once, the second press finds nothing.

What the wider line caught:

- The brain boss never fed its phase name card ("JEL ATA · THE STORM
  TITAN · ...") nor toasted a paid win: `installBrainEncounter` gave
  `BossBrain` no `feed` or `toast`. It does now.
- With two players the brain branch dealt with the player nearest the
  ring's centre, the old fight with the room's contender (the first
  player in the ring). The brain encounter takes `foe: 'contender'`,
  and the fire and the whirls sense the contender too.
- The old fight's boundary moved the nearest player to the contender's
  spot every step (its answer always carries `x`, `z`), so a second
  player was dragged onto the first. Both sides now hold the contender.
- The old rider damage share read the contender caught when the rider
  spawned (or when a save reopened). It reads the contender as the
  blow lands. Both of these change only rooms of two or more.
- The brain branch awarded its heart's earners to the room's own bounty
  but took from the encounter's, so in a room nobody could take the
  reward. It awards the encounter's, and asks the bounty whether this
  is a room, as the old fight did.

Next: G8 (the page follower), then the Titan's law in AssemblyScript
in Nalati behind `haPort('titan')`.
