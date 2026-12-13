# HOST-AUDIT W4: the riding.mounted delete (lane w4-deletes-2)

HA17's first D step, built ahead on `plan/w4-deletes-2` (from main
765c22ae9), beside format's branch of the same name. Held as a patch:
Nalati r14 is the pin and the production head, and it names the host.

- `prepareAssemblyFeature` loses its `riding.mounted` case and the
  install order its entry. The declared mount (a species row's `mount`,
  Nalati's `ride` switch) now stands beside any roster whose species
  declares a mount, after the population's hosts (`riding.hunt` the
  last), which is where the old host stood, so the steps keep their
  order and digests.
- A world that still names the host (a `server/riding` section or a
  kept plan file) is refused by name at load (`DELETED_HOSTS`), so this
  typechecks on npm format 0.111 and on format `plan/w4-deletes-2`,
  whose pin then drops the literal from the type.
- Kept: `adoptMountedSeats`, the old law's save conversion (a room
  saved under the host restores its riders onto the declared mount's
  lent seats), and the old law itself (`riding/native.ts`), which the
  lent seats and the reins compare (`mount-reins.test.ts`) still read.
- Gate: every test that boots the Nalati pin refuses r14 here. To land:
  Nalati's `ride` build pinned and the production head (r16 or later),
  then replay the 27 production heads on this branch (rule 11).
