# Report world finds an encounter's respawn post

- `installRuntimeCreatures` called `postedEncounters(shard)` with no sections, so it read the shard's own descriptor. The
  report world (`wildshard check`) hands its sections in, and a shard with the respawn switch on (Dunes, Far Reach) has
  its post only there: check refused with "names no respawn". Now it passes `sections`, as `simulation.ts` already does.
- The only other caller (`simulation.ts`) already passed `ports.sections`; nothing else calls it.
- Test in `runtime-declared-encounters.test.ts`: a respawn-less encounter whose post lives only in the given sections
  installs; with no post it is refused by name. Fails without the fix.
