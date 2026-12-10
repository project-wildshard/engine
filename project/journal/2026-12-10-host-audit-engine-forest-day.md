# HOST-AUDIT: the forest day comes back (v0.1.135 production)

Lane ha-engine, 2026-12-10.

- v0.1.135's staging train went live (rooms/201, QA and J451
  passed), but its `server-release` run refused production:
  "production play: 26/27 advanced 600 room ticks". nalati-grasslands'
  production head r13 threw "Native assembly host requires a day
  clock before it" at boot.
- Cause: 4ddcd888b (HA3, "drop two dead fallbacks") removed the
  forest weather's sky clock (`world/forest-weather.json`
  `sky.clock`), the day a native plan with no `day.*` host stands.
  The pinned Nalati declares a `world/days` row, so every test held;
  the production head r13 is older and still reads the forest clock.
- Fix: the fallback is back as it was, with its note saying the
  production heads count too. Replaying r13 on this build advances
  600 ticks (the release's own play, one head).
- v0.1.135 stays a staging and npm-next cut: its tag carries the
  dropped fallback, so production waits for the next cut.
