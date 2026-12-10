# HA17: one rider seat, whichever law keeps it (lane w2-nalati, fourth session)

The old ride law (`installMountedPlayer`) was the only thing that knew where a rider sat, and every law beside a ride
read it by name: taming, the held arms, the senses and the old stealth, the weather's listeners, the population's
focus, the chapters' carried round, saves, respawn, the cell and the rooms. So the declared mount could ride a horse
tick for tick (the third session's reins proof) and still not stand in for the old law in a native world.

Now the seat is its own thing (`riding/mountSeat.ts`: `MountSeat`, `mountSeatOf`, `lendMountSeats`). The old law
lends its seats there; every reader reads `mountSeatOf`; `mountedPlayerOf` stays as an alias for the tests that name it.

The declared mount keeps seats too when a host lends it a saddle list (`DeclaredRidingWorld.seats`): one body a seat
across rides (steed and wind carry; speeds change only with a saddle), the old law's reset list at each mount, the
herd's one `ridden` slot (`groupHerdOf`) and the rear, buck and turn-lead memory on a dismount, the bond rules (a lent
body anyone rides, a claimed one only its owner, a herd's stallion only to break it), the walk's crouch and sprint
decided ten times a second on the seat's own cadence, the on-foot rider velocity, a mount's death throwing the rider
to the thrown side, and on-foot seats in the save (`afoot`, each seat's `walk`). A native body has no species id, so
the declared mount finds its row by kind. A page with its own ride law (`predicted`) is sent the ride's words and the
server never leads it.

A native world whose plan names no `riding.mounted` while a species declares a mount stands the declared mount in that
host's place (after the hunt), lent the boot rows' `mountable` and the population's bonded bodies; taming stands with
it as it did with the old host.

Proof: `test/mount-seat.test.ts`, the old law against the lent declared mount on one 1200-tick tape (walk with sprint
taps and crouches, mount, gallop the steed down to 79.55, dismount, the spare body at 80.05 steed, a thrown dismount,
remount), every tick equal at 1e-9: player place, mode, ridden body, steed, winded, crouch, sprint, rider velocity,
stride phase and every body's place and ridden/rear/owned memory. Saves mid-ride (400) and on foot (730) go on 300
ticks equal. The reins, ride-field, water and native riding tests are unchanged.

Not done here: the shard's switch build and the whole-zone tick-for-tick run (taming rounds, fights, senses, weather)
on it; the argymaq (no mount row of its own) breaks at the seat's speeds with no stride.

Push gate, first try: `test/host-ruler-server-roots.test.ts` read `nativeAssemblyHosts.ts` statically and found
`installDeclaredRiding` reached by no host case (the declared mount's step is spliced in by `nativeAssembly.ts`, not
a plan row). The step now lives in `declaredMountStep.ts` and the ruler roots it under `riding.roster`
(`NATIVE_GATED`), since only a roster with no `riding.mounted` row stands it. Honest for the ruler: a product with
no roster never pays for it.

Whole zone, first numbers (shard `src/scripts/ha-ride-compare.mjs`, Nalati built off and with `WS_HA_PORTS=water,ride`):
the approach, every breaking try (1800 breaking ticks, thrown five times), the bond at tick 12236, a 1200-tick ride
with lightning, a scare and a bite, and 300 ticks on foot crouching: 13736 ticks, every body and the rider's seat
equal every tick, the same 14 blows; a save mid-breaking restored and played on 8715 ticks equal. Two things the
first run found: the old law never lifts a ridden body's own capsule (the mount's capsule meets it where it was
mounted), so lent seats leave it too (`holdOwnBody`; a possible fix for Jake, like `thrown`); and the declared river
(HA10) is wetter at its banks than the old ride's wet raster, so a ride along the bank wades a few ticks early
(7 cm apart after 650 ticks, a water-port difference: water-only against water-and-ride rides the same).
