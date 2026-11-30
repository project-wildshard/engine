# FER15: Pine cooks alone, from kept encodes

Nightly 46496009417 cancelled `webkit heads 1`, so `webkit/pine-hollow`
had no receipts at all. Its timeline: 7 minutes of setup, 14 minutes on
the group's six other heads (Driftwood's 330 s cook among them), then
Pine's cold cook: 1500 s with 247 new encodes kept, a second 1500 s with
246 more, and the job's 75 minutes ran out. On Chromium, where Pine
already has a job of its own (FS30), the same cook took 3685 s across
three tries and the job finished with five minutes left.

Pine's images-only upload 19 makes the cook encode about 800 textures
(desktop KTX2 and the phone's 6x6), and every nightly encoded all of
them from nothing, twice (once per browser). The encodes are already
input-addressed (SF21, `src/cook/game/encodeCache.ts`: the key covers the
encoder and its revision, basisu's build, the settings, the texel read
and the input bytes; a hit is used only when it is a whole KTX2), and the
workflow says "pure input-addressed encodes are reusable; each head's
cook store remains cold". So:

- Pine has its own job in both browsers (`headGroups`), not only on
  Chromium.
- A lone head's job restores its texture encodes from a cache named for
  it (`nightly-cook-encodes-pine-hollow-<pins and encoder files>`, falling
  back to Pine's last one), points the cook at it (`COOK_ENCODE_CACHE`),
  and saves it after the cook, even when a phase or the job's clock fails,
  so a timed-out night leaves its encodes to the next. Both browsers share
  the one cache; shared groups keep none, to stay clear of the repo's
  10 GB of Actions cache (11.6 GB in use today).

Nothing is weakened: the cook store is cold, the cook's limits, retries
and every phase (cook, boot, hover, draw, Explorer) run as before, and the
75-minute job limit is unchanged.

Guard: `test/nightly-plan.test.ts` (Pine alone in both browsers; only a
lone head keeps encodes; the workflow restores before the cook, the cook
reads the folder, and the save runs on `always()`).
