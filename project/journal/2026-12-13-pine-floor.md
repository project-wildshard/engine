# Pine r33: the floor switch on, pinned (lane pine-floor)

Engine main pinned Pine r31 (0.0.30, floor off). This pins r33: version 0.0.32, catalogue 33, hash 5a7e5855, Pine
source 2775210. It has sdk 0.10.11 and all ten HA ports on, now including `floor`. The pin commit is 1c68e5f2e
(shard-pin run 49079798699). The register refeed comes with it: single-shard file families go from 64 to 63, because
Pine's forest page no longer names a `ground` of its own.

The floor draws because of ec7fa940f (v0.1.145): a forest page with no `ground` tiles the celled floor placements.
I checked the ground shade on the released client against r31 at six fixed cameras. The shadows hold, and the ground
band is within 1 grey of base. floor-play's darker frames came from its pre-landing build. No engine change was
needed.

The proofs ran on Pine's installed 0.1.144, main's build against the floor build. Everything matched: the tape, the
walk (1440 rows), the four fights, rain, rivals (1000 rows), and the tick-900 old save. Only render sections differ:
`look/look.json`, `look/map.json` and `world/scenes.json`.

Staging r32 (0.0.31, prepared on v0.1.145) was walked in one browser, from the spawn up the path to the cabin. The
floor kinds drew on every leg, there were no holes and no page errors, and shadows reached the ground (switching the
casters off brightened the ground by 14 to 18 grey).

Before the push, these ran alone in a fresh clone of the pin branch: net-secrets, host-register-feed,
pinned-restore-play and forest-page-floor-cover (12 tests), then the host-ruler, forest-ground, map and register
readers (13 files, 80 tests).

HA12's floor delete (engine 712cb1cdb and format 988a5d26 on `plan/w4r2-floor-d`) is now freed. Pine r33 is both the
pin and the production head.
