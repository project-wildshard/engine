# A rider fallen to the Titan's brain stands again whole (lane f114)

Written by: Claude (agent), lane f114 (HOST-AUDIT).

Nalati's titan-on build failed its CI21 titan-verbs case on engine 0.1.148: the natural fight's victory leg ran out of
arrows at 780 health. The off build and the on build played the same ticks up to the death and retry. After it, the
old fight's rider stood again with 24 arrows, the brain's with the 7 he had left.

The old fight places a fallen rider through its room (`OpenArenaRoom`): `respawnNativeMounted` (on his horse at the
post), then `refill()` on his quiver. The brain arena makes a room too, but its encounter's own party respawns the
player and only moves him. Its `returned` port was left empty. So the brain's party now calls the room's placing
(`OpenArenaRoom.place`), as the old fight's party did.

`test/open-arena-brain-return.test.ts` has both sides. On each, the rider fights mounted, spends three arrows, falls,
and stands again. The brain side must match the old: arrows, alive, mounted, attempts, and where he stands. Without the
fix it is red (arrows 21, and the post differs). The room compare never saw this because its pilot fights as a god and
refills its quiver every 900 ticks.

A second finding from the same port is not an engine bug. The brain locks a fight's intro only where the world is
served (`actRoutes(host).introLocks`, which the cell world sets); the old fight locked it everywhere. Nalati's
headless Titan runs now set the route, as a served world does.
