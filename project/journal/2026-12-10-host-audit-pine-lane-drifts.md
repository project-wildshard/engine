# HOST-AUDIT, lane ha-pine: four small drifts closed (2026-12-10)

The forest zone's last HA16 lane left four known differences between its new view modules and the old page-life host.
The plan's bar is "plays unchanged", so each one gets a generic fix here, not a shard workaround.

## A hold left mid-way gives the body its coat back

The old beat, on leaving a retained home mid-skin, put the carcass's fur back and forgot the skinning. The new module's
memory is per entered page, so its dim stayed on the body. Two things:

- `TimedHold.interrupt` now restores the held body's coat (`restoreCoat`): a harvest that never finished leaves the
  body as it was.
- The coats a view program tints are remembered per body, not per program (a retained home's next entry makes new
  programs). A new program's `1` reaches only bodies it tinted itself, so a carcass the last entry finished skinning
  stays dimmed, and a dim it writes again is a share of the body's own colour, never of the already dimmed one.

## The kneeling step's surface

The old beat always sounded the needle litter; the engine's hold sounded the ground under the player. A species'
`harvestTime` may now name its `step` surface (format 0.108; read off the row, so it lands on any pin); absent, the
ground's, as before.

## A kick spring on real time

CameraFX springs its kicks on `worldTime.realDt`, so a hit-stop doesn't slow them. A module only had the frame's
(scaled) dt. Every page now lends the value source `time`: `realDt` and `scale`.

## A program owns what it shows

A lent object a `visible` channel claims is hidden at the claim, so it never draws a frame before the program's first
landing (the old quest views hid the pool's trickle at install). The claim still restores its own state at the end.
