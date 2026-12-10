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

## A shard row over camps runs on a native assembly

The forest zone's rain shelter moved into its own decision row (one shard-bound row naming its camps, `camp.goal` and
`camp.centre`). On a zone with a runtime plan it never ran: the assembly's keeper takes every actorless row, and nothing
of the assembly runs a shard row with no bodies (the body scripts run only rows over `sim/bodies`, which is why the
keeper takes them: so the declared host never runs the island's barrel row twice). Now a shard-bound row binding no
actor and no body is the declared host's. Shipped products: the one such row anywhere today binds bodies, so it stays
kept; nothing else moves.

## The hares' zig-zag run

The coordinator held the hares to "plays unchanged": the old forager bounded away in a zig-zag (every bound a turn;
every two to four a fresh angle up to 0.7 rad off straight away, between them a fifth of the way back), and the hunt
brain ran straight. A hunt's tuning now takes an optional `zig` beside `motion` (every, stepsMin/Max,
spreadMin/Max, steer), parsed by the engine as `motion` is, so the format's open tuning record carries it with no
release. Only a body of a zig-zag kind gets the three memory fields, and only it draws on the stream, so every other
save and run is byte-for-byte what it was.

## Keep-away camps, and a body that vanishes

Two more of the hares' gaps. Page life seated its five hares out of the viewer's sight and re-seated them as they fell
behind, so a walker seldom met one; a camp's fixed points sit in the walker's path. A camp's `keepAway` (format 0.109:
`near`, `far`, `places`) moves a calm body that no player sees and that stands nearer a player than `near` to a free
named place no player sees, at least `near` from everyone and within `far`. A camp's points can't be the places: the
format holds one body per point, so none is ever free. The step keeps no state (the host's tick is its clock, a hash of
body and tick its pick), so a restored room moves the same bodies. And a shot forager vanished at once, where a body
fades over 1.5 s: a species view slot's `hide` takes a body out of the draw at once, back at 0.

The first keep-away picked a place by a hash of body and tick: out of the walker's near ring, but anywhere, and the
ones sent behind fell out of range, so the camp thinned round the walker (3.5 hares within 95 m against the old five).
Taking the nearest free place instead lets a body drift no farther than it must: the way ahead clears and the camp
stays as thick (5.1). Over a 600 s walk: within 60 m 0.91 (old 0.98), startles ten (old two; fixed points alone about
twenty-four), the run's end 44.9 m (46.7) and its weave 0.22 rad a bound (0.23).
