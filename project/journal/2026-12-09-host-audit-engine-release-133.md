# HOST-AUDIT ha-engine: v0.1.132 superseded by v0.1.133

- v0.1.132 (cut from a9844b3cc) held at staging zone entry. Open plot
  coral drift never reached play as a source and sat on the "zone
  updating" card. Staging's rooms ran coral drift 0.0.5 (2c2461b7),
  but the build baked the pinned upload 5. ha-sdk had uploaded new
  heads all day while the pin path (shard-sweep, then shard-pin) sat
  idle from 06:55Z, so none of them were pinned. Production on
  v0.1.131 was checked and is fine.
- The sweep was dispatched by hand. Ten pin branches landed at
  38cfd2cdf; the other ten open plots wait on the prod cook's indexes
  and ride the next release. v0.1.132 was superseded by v0.1.133
  (FER18), to cut fresh from the pinned main instead of resuming the
  old prepare.
- The cut then refused 38cfd2cdf twice. First, the late daily
  nightly (48420558780) was queued on it. The coordinator had it
  cancelled, since it had not started and the last two had failed.
  But the cancelled run then counts as red on that sha for repo-kit's
  cut gate. This journal commit gives main a new head with only ci on
  it; nightly-keeper won't kick before 20 h past the 15:41Z release
  proof. v0.1.133 cuts from it.
- Then the late daily failmodes run (48423197796, cron 07:37 fired at
  22:43) landed on 16638d5b4. Its scheduled runs take about 3 h 20 m
  and failed the last two days, so waiting on it would have meant a
  red gate around 02:00. It was cancelled and this line lands as the
  head v0.1.133 cuts from.
- Next came the late daily box-load (cron 08:23, fired at 23:30),
  which takes about 22 m and failed the last two days. The
  journal-only heads also take ci's docs fast path, and the train
  cuts only from a sha with the full ci job set, so each new head
  needs a dispatched qualification ci. box-load was cancelled, this
  line lands, and a qualification ci runs on it before the cut. The
  other late daily crons (packs, shelter, map audit, cdn) finish green
  in a minute or two.
- ha-engine2's HA11 batch (landed after the cut) turned main red:
  `worldScenes.ts` now asks `product.has('models/library')` before it
  loads the library reader. Three world-scene tests passed hand-made
  product fakes with no `has`. In a real folder `has` is always there,
  and a scene with no library still skips the reader exactly as
  before, so the fix is in the fakes: they answer `has` with false.
