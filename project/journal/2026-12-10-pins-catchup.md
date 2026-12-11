# The release put production back on the pins; the uploads' pins land (lane pins-catchup)

> Written by: Claude (agent), lane pins-catchup.

v0.1.139 went live at 04:39Z. Its signed file names each baked zone by engine's pin, the rooms start a release on that
file, and `production-pointers` flips the API's production pointers to match. So every upload made since the last cut
that nobody had pinned went back: production serves Dunes 0.0.12 (r13), Nine Dragon 0.0.15 (r16), Far Reach 0.0.13
(r13) and the open plots' 0.0.6, while the proven uploads are Dunes 0.0.15 (r16), Nine Dragon 0.0.18 (r19, the PACK
tab back), Far Reach 0.0.16 (r16) and the plots' 0.0.7. Staging's rooms restarted on the same pins (serial 205); only
its API pointer still names the late uploads.

Placed zones are not in the signed file: Glowfen r14, Mirror Salt r14, Desert Ruin r7 and Thin Ice r8 kept serving
through the placement file, but their pins were two uploads behind (r12, r6, r7).

## Why no re-point

A pointer flip moves the API's pointer, not the rooms: a room takes a late upload only from its activation notice
(`uploadActivation.ts`), and a restart reads the signed file. Flipping production's pointer ahead of its rooms would
leave the page looking up a hash the pointer no longer names. Re-publishing with no content change would mint new
uploads (auto versions) that then need their own pins, racing the cut lane w3-cut is about to make. The pins below
put every one of them back at that cut.

## The land

The shard-pin runs had already pushed `plan/pin-<slug>-rN` for each upload. As w2-cut did for Wave 1, the land is one
commit: each branch's own change (parent to tip, staging snapshot aside) applied onto main with `git apply --3way`,
all 22 clean. `pins.ts refresh --channel staging` found the snapshot already current. `pnpm pins` admits 27 of 27;
the host register's feed check is clean. Ring 1's digests are unchanged on all three Ring 1 branches.

Pinned: Dunes r16, Far Reach r16, Nine Dragon r19, Glowfen r14, Mirror Salt r14, and the 17 open plots (r7; Coral
Drift and Thin Ice r8). Left: Nalati (r14 on production; its r15 and r16 branches wait on Jake's walk), Script Demo and
Stranger (Jake's call), Pine r26 and Driftwood r20 (already pinned).
