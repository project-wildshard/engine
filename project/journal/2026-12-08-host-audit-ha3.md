# HOST-AUDIT HA3: zone names out of the engine

Lane `ha-engine`, meta plan `docs/plans-jake/0review-2026-10-22-opus-host-audit-PLAN.md` row HA3.

## Part (a), server

- `AnimalManager.ts` deleted (755 lines, no production importer). Its
  test-only helper `src/test/engine/manager.ts` and its own test
  (`animal-retained-physics`) went with it. The tests that typed a
  bodies double as `AnimalManager` now type it as `RowBodiesView`,
  which is what every consumer (Mount, SpawnScript, PageWildlifeView,
  bindEquipmentActors) actually takes.
- `nativeAssembly.ts`: the legacy `server/shelters.json` +
  `server/weather.json` storm path is gone (no pinned upload ships it;
  only old caches did). `HOST_ORDER` is now `HOST_STAGES`, each stage
  saying what its hosts read; flattened it is the same list, so every
  pinned world installs in the order it was proven in.
- Kept, on purpose, because a pinned zone needs them and only a shard
  or format change can supply the data: the forest-weather day clock
  (one pinned zone has no toon or keyed sky and an empty `world/days`,
  so its server clock comes from there) and the population family's
  registered file names (one pinned zone ships those files with no
  declaring section; the format has no `server/population` section
  yet). Both comments now say what replaces them. Handed to `ha-sdk`.
- Four tests drove the dead manager through `src/test/engine/manager.ts`.
  The cases that tested the manager itself (its residency scheduler,
  herd refill sim, frame guard) went with it; the ones whose subject is
  production code (PageCombatSession, Animal binding to AnimalSim) now
  spawn through `RowBodies`, the real `play.animals`, in the same
  fixture.

## Part (b), client and shared

- HUD: the status words (No bolts, Spanning, Nocked...) chose their
  kind by testing the ammo label against one zone's three bolt names.
  Now `ammoKindOf(weaponUi)` reads the item row: a `bow` touch row is
  arrows, a `ranged` row with no magazine spans single shots (bolts),
  anything else is rounds. Same answer for every pinned weapon; a
  format `ammo.kind` field (G7) can replace the derivation later.
- The grid's `nineDragon` mode flag is gone. It only filled the third
  digit of the entry-download key, and G972 made every layout one, so
  that digit never changed a row. `gridModeKey()` keeps the key shape
  (`xx0`), so cooked banks and the `'000'`/`'100'` readers still match.
- `world.assembly` preflight moved out of `islandBook.ts` into
  `worldAssemblyPreflight.ts`; `clientPlan.ts` no longer imports the
  book loader for every zone.
- 135 engine strings had no reader anywhere (every zone place name,
  creature name and the old explorer menu rows among them). Deleted.
- Three legacy save keys of one zone left the reset list (J190; epoch
  2 never reaches that reset anyway).
- Kept for `ha-sdk`: `WILDLIFE_FILES` (the zone should write its own
  `population.wildlife` plan row, a kind that already exists) and the
  island creature synth calls in `Audio.ts` (the zone should declare
  them as `audio/audio` synth rows).
- Not done this session: the cabin/pond/trail globals and the
  `World.forest` field. The HUD cabin compass and minimap roofs that
  read them belong to HA28, and the trees field has ~25 readers
  including generic culling; both need G28/G25 rows first.

## Land 1

- The push gate went red on two files: the host register still named
  `islandBook.ts#preflightIslandBook` (moved; key renamed to the new
  module), and the nine-dragon save/restore walk, which passes alone
  and in its file (3.2 s of a 10 s budget) and timed out at load 15.

## The sweep and its lint

- `src/scripts/zone-words-guard.mjs` runs in full lint: zone names
  (slugs and display names, camelCase/kebab/snake split, comments
  included) in src/client, src/shared, src/server and src/cook, tests
  and generated files left out. Shrink-only baseline beside it, like the
  chunk-param guard. Starts at 1,678 names in 606 files: almost all
  comments citing which zone a measurement or fix came from.
- First sweep batch: Atmosphere (`pineWeather` is `wetWeather`, it was
  always the `wetSurfaces` policy), AnimalHerdView (`inFarReach` is
  `inFarBand`), HUD comments. Code hits outside comments in production
  are down to one: `'pine_bark'`, a tree's texture id, not the zone.
