# HOST-AUDIT engine readers, lane ha-readers (2026-12-10)

Started at 08:45 UTC on 53348ca9e, from the coordinator's list of E
steps the plan's State cells still name. First question for each: does
a pinned product (repairs applied) or an old engine host need it (HD2,
"migrate the minimum")? A throwaway scan ran every format repair of the
0.101 pin over all 27 pinned products and counted what each step reads.

## What the scan found

| Row | Step left in the State cell | Users after repair |
|---|---|---|
| HA6 | sky drawing | Pine (photo dome), Driftwood (toon dome) |
| HA10 | page reads the server clock | none declare a driver |
| HA12/13 | renderer, collider filter | no `world/pages` anywhere |
| HA29 | travel command | 0 travel posts |
| HA30 | cross-room XP, con colours | no `player/levels` anywhere |
| HA17 | riders, saddles | built |
| HA18 | mover arenas | built |
| HA11 | region shells, native bakes | 90 library rows, 0 colliders |

## HA6: the page draws the `world/days` sky

- The repair writes Pine's keyed sky as a photo dome and Driftwood's
  toon sky as a toon dome with one placed cloud object; Far Reach and
  Sunscar Dunes' painted clocks get a row with no sky, so they draw as
  before.
- `daySkyInput.ts` (shared) reads the repair backwards: the row's
  start, schedule, picks, path, rate, photos, moon key, keys and
  objects become each renderer's input, laid over the look section,
  which keeps what the row has no field for (a keyed sky's response,
  curves, dome mesh, overcast ops and key file patterns; a toon
  preset's lift, rim, night and dusk, taken from the look's preset at
  the same frame). Where the look's number maps exactly onto the row's
  (`sunU` x 360, the rate), the look's own number is kept, so a round
  trip has no float drift.
- `keyedSkyRender` and `toonLook` use it when the row carries that
  dome. A photo dome with no `look/keyed-sky` is refused by name, and
  so is anything neither renderer draws: named keys, metered exposure,
  cloud shadow, textures, objects on a photo dome, anything but one
  placed, lit, seven-number mesh object on a toon dome, a key look
  field with no renderer channel (a key's `exposure`, `fog.distance`),
  an hour clock, `rate: 0`, a row with no `path`, a moon that names no
  photo, photos half packed.
- Photos: each must be packed (texels and horizon given); they are
  the renderer's packed keys, and their unpacked image is still the
  look's (its `keyFiles` over the look key's image id), so a photo the
  look doesn't name, or one not packed, is refused. (Round 1 had
  unpacked photos carry their own files; round 2 found a trimmed page
  wants packed keys anyway and that product paths went to `fetch`
  raw, so they wait for a renderer that reads them.)
- A key's leftovers come from the look's frame at the same place in
  the list when it stands at the same point (an unedited row), else
  the frame nearest in point, so a rebuilt row with keys added or
  dropped still finds them. Keys that make the same preset share one
  (the toon renderer caps presets at 64). No `rate` means 1 and no
  `dayFraction` 20/24, as the server's clock reads them.

### Codex round 1 (six findings)

All fixed as above: unpacked files, mixed packing and the stale
packed fallback; leftovers by index; `rate` 0 and absent, hour keys
and a row with no path; a moon that names no photo; toon objects
dropped or of four numbers; key fields never drawn. The clock's
`mode` stays the server's (the page follows the published day).

### Codex round 2 (seven findings)

- Fixed: 65 frames sharing one preset made 65 presets (over the toon
  cap), now deduped; two frames at one point took the first's
  leftovers; unpacked photos on a trimmed page, and their raw product
  paths (unpacked now refused); `dayFraction` and `path.moon` falling
  back to the look's while the server used its own (the server's
  default now, and `path.moon` required); a row whose dome the look
  can't draw falling through to the old sky (refused by name now).
- Not this change: a `fixed` or `scripted` clock drifts on the page,
  because the wire's day follower skips a repeated phase
  (`wirePage.ts`). That was already so for every look clock; no
  pinned zone runs one. Next step for whoever builds `mode` on the
  page.
- Kept: photo `sunEl` and `paint` reach the style as the look's own
  did; the renderer reads what it read before.

### Codex round 3 (five findings, the last round)

- Fixed: a single key (both renderers blend two or more) and a row
  with no `times` (the look's old pick names stayed on the page) are
  refused or cleared; a toon dome graph or cloud model other than the
  look's is refused, since the look's numeric channels target those
  graph ids.
- Kept, said here: an unpacked keyed look (no `packedKeys`) that the
  repair gives a row is refused, not drawn the old way; no pinned
  product is one. On a page that doesn't trim, the renderer loads the
  look's unpacked images, so a row edit to a photo's `file` or
  `horizon` shows only where keys are packed (phones and grids).
  Both close when format gives the photo an unpacked file of its own.
- Cost: one mapping at boot, nothing per frame.
- Proof: `test/world-days-sky-parity.test.ts` runs the repair on every
  pin with a look sky and holds the drawn input equal to the look's
  (frames compared by the preset each shows, since frames name their
  presets `key.<i>`); an edit to the row reaches the drawn input; the
  refusals.
- For format: the look sections can't go at HA6's D step until the
  leftovers above have a home (fields on the row, or engine defaults
  format names). And a repaired photo's `file` is the packed key while
  its `gain` belongs to the unpacked JPEG, so the row alone can't say
  where an unpacked key lives; the engine still takes the look's
  `keyFiles` for that.

## The rest: built already, or no user (HD2)

- HA17 riders and saddles: 403778793 (and the deck, 5cbc5ab5b).
- HA18 mover arenas: a7c0490c8.
- HA12/13 collider filter and the page view: 91db9038b. Left: a
  backdrop's model and band, exits, an interior's look and lamp map.
  No pinned product has `world/pages`, no repair writes it, and the
  old `world/scenes` of Pine, Nalati and Driftwood hold no interior,
  backdrop or exit, so nothing old needs them. Deferred.
- HA10 the page on the server's clock: 8f577b290, c13a822e7 (one
  water clock both sides, `test/water-clock-agree.test.ts`). No pin
  declares a water driver. Nothing left here.
- HA29 travel command: the repair writes respawn posts only (every pin
  has one to four), none `travel`, and the engine has no old travel
  host (`travel` on the wire is a cell crossing). Deferred.
- HA30 cross-room XP and con colours: no pin has `player/levels`, no
  repair writes it, and no old engine code keeps XP across rooms or
  colours a name by level. Deferred; `conOf` waits in
  `playerLevels.ts`.
- HA11 region shells and baked native plans: the repair gives
  Driftwood 90 library rows, each id and file only, so nothing places
  a library row with colliders. Driftwood's solids stay in its bake.
  Deferred.
