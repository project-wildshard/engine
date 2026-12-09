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
