# Brasscap r22 pinned: the last encounter `respawn` leaves the pins (HOST-AUDIT HA29, lane ha29-zones)

Brasscap Mesa 0.5.24 (shard-brasscap a17ad30, sdk 0.10.11) is live on production as r22. It is the same world as
0.5.23 (staging r21, walked in WebKit). The Dust Wyrm's fight names no `respawn` now; its `world/waypoints` respawn
post stands at the same pose. With this pin, none of the 27 engine-pinned heads writes `combat.encounter-respawn`
(Mossgate r33 and Pine r31 were already off it), so HA29's delete can follow: engine's `postedEncounters` reads only
the post, and the format drops the field.

Proof (shard-brasscap journal 2026-12-13-wyrm-respawn-post.md): the upgrade-only build and the posts build are equal
every tick, both ways, with one player and with two, and saves restore exactly both ways. An r20 save's exact restore is
refused, and the HA29 fallback carries flags and quests equal.

The pin commits are shard-pin's (the pin and its darwin Ring 1 digest), carried with ALLOW_CARRY=1 as other pin landings
are.
