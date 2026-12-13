# The tests follow Nalati r19 (lane nalati-pin)

Written by: Claude (agent), lane nalati-pin (HOST-AUDIT).

The r19 pin (237906628, f7a61dc96) went red on 12 tests in main-push's gate. r145's bisect found the same 12 red at
v0.1.144 plus the pin, so engine main's newer code (HA18/HA19 halves, the panels fix) is not the cause: the tests read
r14's shape. r19 is the first Nalati with the HA ports on. It rides on the declared mount (`riding.declared`, HA17)
in place of `nalati.mounted`. It hides on `actors/senses`, a tall-grass field cover over a baked `look.fields` grass
file, beside its `player/stealth` rows (HA20), so the old stealth host installs nothing.

Production first: the box's production log since the v0.1.144 restart (20:14Z) holds no warning, refusal or
start-over failure, and players stayed at 0. Staging revised to b11269d7 at 02:46Z cleanly.

## Each failure

| Test                     | Cause                 | Change               |
|--------------------------|-----------------------|----------------------|
| dedicated-rewards rider  | mounted unseated body | seat a real player   |
| ride-verbs               | read nalati.mounted   | read riding.declared |
| net-sneak-shot           | read old stealth seat | read senses cover    |
| senses-stealth-parity x2 | old side gone         | old: senses out      |
| save-host-ports x2       | old side gone         | old: senses out      |
| native-ground-assembly   | fixture lacks field   | serverFieldFiles     |
| headless-population-raid | owner list            | riding.declared      |
| room-frame-bytes x2      | r14 digests           | re-taken on r19      |
| host-register-feed x2    | counters 14, 28       | refed: 13, 26        |

Three worth a second look:

- "No seat for actor.player": the declared mount's saddle reads the rider's bag (`hostBags`), and in a dedicated room
  a bag is a seated player's. The test mounted the bare `actor.player` body, which no client had joined. A rider in a
  room is always seated. With the player seated through `room.seat`, the checkpoint keeps them mounted and the restore
  stands them on foot, as before. It is not an engine bug.
- "no server stealth": the sneak shot's x2 already landed (its damage asserts pass before the old seat is read). Only
  the seat read was r14's. The senses have no 4 s window: the ambush is per blow, so the test now checks the cover
  instead. The player is hidden crouched in the grass and seen once standing, and the standing shot after lands plain.
- The baked grass file 406a28d2 is in the product (`blobs/bin`), and `serverInputFiles` hands it to every room
  (`serverFieldFiles`, Codex HA20 r1). The test's own asset pick held only navigation and sampling.

The HA20 proofs keep their meaning the way Pine r25's camp proofs did. The old side is the shipped product turned
back (its `actors/senses` taken out, so `player/stealth` stands the old host), and the new side is the shipped
product itself. The hidden spans follow within the old 12-tick lag, and the shots deal what they dealt. A room saved
before the port restores whole on r19, its stealth seats retired, with the same bodies and blows.

Ring 2 (the nightly) runs 7 Nalati tests that the local gate skips. bot-ride read `nalati.mounted` the same way and
now reads the declared mount's seats. All 7 pass on the pin.

ALLOW_CARRY=1 again carries shard-pin's own 237906628 and f7a61dc96, with nalati-ship's journal f6891969.
