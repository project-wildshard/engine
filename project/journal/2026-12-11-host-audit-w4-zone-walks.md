# HA24: a two-player phone walk for every live zone

Lane w4-ha24 (HOST-AUDIT Wave 4), 2026-12-11.

HA24's second leg is "every live zone runs on staging on a phone with
two players". The pieces were already here, but only for Driftwood:
`staging-phones-proof.mjs` walks Mobile Safari in the Simulator on a
real touch, and its XR-9 waits for a second phone, which since SQ14
retired the hosted Android runner nobody plays. So:

- `staging-phones-proof.mjs --zone=<slug>`: the walk enters any zone
  (the tap's zone, as before; Driftwood stays the default).
- `staging-peer.mjs`: XR-9's other side as one headless Chromium page
  with a phone's screen and touch. It enters the same zone as
  `XR Android <tag>`, waits to draw the phone, says so in chat and
  waits to hear the phone say it back. That is the line protocol the
  phone proof already speaks, so the phone side needed no change past
  the zone.
- `ha24-zone-walks.mjs`: every zone in the staging catalogue (or
  `--zones`), one at a time, the phone under `sim-lane.sh run` and the
  peer under `browser-lane.sh`, so the Mac holds one Simulator and the
  browser lane's limit. Receipt per zone, `N/M zones passed`.

Wave 4 runs it twice: per zone once its Wave 2 upload is live, and
once over every live zone on the delete release (Wave 3's cut).
