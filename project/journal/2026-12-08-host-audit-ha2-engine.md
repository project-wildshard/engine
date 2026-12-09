# HOST-AUDIT HA2, engine half (2026-12-08, lane ha-engine)

shard-format v0.89.0 shipped HA2 but kept seven dead names because
engine still named them: `boss.held`, `boss.spawned`,
`held.claims.enter` and the island population's four hosts
(`population.mixed`, `.reactions`, `.settle`, `.poses`). No installed
pin declares any of them (I grepped every `out/*/sections`), so this
takes engine's installers out. The pin to 0.89.0 waits: land's
format-api-gate refuses an engine pin ahead of the API (still 0.88.3,
SHARD-COMPAT CP3), and its escape hatch is not mine to use. The code
here compiles on 0.88.3 and on 0.89.0, so the bump is one small
commit once api-server deploys 0.89.0.

- Client: the two boss kinds and the held play entry leave
  CLIENT_FEATURES. clientBossFight.ts goes, and with it the page's
  own keeper fight in ui.ts (`bindDeclaredFight`, `RowBossView`,
  `BossView`, about 200 lines). `ClientNativeBook.fight` is gone;
  a quest summon is now always a declared encounter's
  (`requireSummonEncounter`), and the telegraph needs one too.
- claims.ts lost `enter()`, the held play schema, and its static
  import of the grapple tool. Nice side effect for HA5's grapple row:
  claims no longer pulls grapple/tool.ts in.
- `declaredGrapplePageOwns` no longer looks at features: the held
  entry that once built the claw is retired.
- Server: the four population stubs and ISLAND_HOSTS go. The format
  still types them, so a small `liveFeature` guard narrows them out
  of the switch; it names its own string union, so it keeps
  compiling once the format deletes them, and can go then.
- fieldWater.ts and its test go with `world/field`, which 0.89.0
  dropped (no pin carries the section).
- The client keeps a `RETIRED_KINDS` refusal the same way, so a stale
  upload gets a clear message instead of an undefined installer.
  Both guards are the last mentions; delete them with the format's
  next release.

`combat.targets` and `population.wildlife` stay (HA15).
- lint/page-events.json drops ui.ts as a `boss.attempt` producer: the keeper fight that emitted it is gone, and chapterDirector, Boss.ts and client.ts still produce it.
- The ruler measures it: grapple/tool.ts and ribbon.ts drop from all 27 products to 3 (Driftwood, Nalati, Nine), bossStorm to 2. host-ruler roots keep `world/field` with no host while the pin is 0.88.3.
- 2026-12-09 06:10 UTC: the API now serves 0.89.0, so engine pins it (format-api-gate clear). The host-ruler roots drop `world/field`, which 0.89.0 no longer declares.
- The pin moves the cook hash; the golden cook is unchanged, so cook-version.json records a same-output declaration (as 676cb5377 did for 0.88.3).
