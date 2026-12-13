# The open arena stands the Titan's brain from the product (titan-11)

HA18 steps 2 and 2b. Nalati's `king,titan` build now ships the Titan's
brain as rows: the `storm-titan` encounter (its brain, its respawn and
reward places), the brain's module in titan's `actors/return-scripts`
row, and a fight file that names no attack program (format plan/titan
bc89bc08 makes it optional). So the arena finds the brain the way the
room entry finds the King's (`openArenaProductBrain`), with no loan;
a test may still lend one.

The brain path stopped reading `programs.attack` in all three places:
the reward and respawn points are the row's (the scratch life's
`bossPoint` is gone; a product test proves the row equals the law's own
answer), the whirlwinds' gate takes `UNASKED_PROJECTION` (the brain runs
the gate; asking it throws), and the page's follower pages no attack
program when the fight names none (it already asked it nothing, G8).
The old fight still needs it and says so.

Failing first: the product test stood the old fight and died on the
missing attack program. The products are scratch builds under
`out/nalati-titan` and `out/nalati-titan-off`.
