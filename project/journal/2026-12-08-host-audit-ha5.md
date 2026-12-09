# HOST-AUDIT HA5: engine renames and moves

Lane `ha-engine`, meta plan `docs/plans-jake/0review-2026-10-22-opus-host-audit-PLAN.md` row HA5
(SILLY-LIST S57–S61). One commit per move.

## Zone mockups (S60)

The ten JPEGs under `src/client/engine/explore/img/mockups/` had no
reader in engine, and each is byte-identical to a file its shard
already tracks (`shard-nalati` `src/explore/compare/`,
`shard-nine-dragon` `src/explore/`). So this is a plain delete;
nothing to hand to a shard repo.

## steppeWind to worldWind (S58)

`shared/engine/world/steppeWind.ts` is the one wind every world reads
(grass, arrows, clouds, weather), named after the steppe it was first
written for. It is `worldWind.ts` now (`windField.ts` was taken, and
`world/wind` is the client's export key), export `./world/worldWind`,
and the local `steppeWind` aliases follow. Its comments cite the
mechanic, not Nalati or Pine.

## world/forest to world/trees (S57)

Tree placement, specs, species and the instanced tree field are
generic: every world with trees uses them. The folder was named for a
biome. Both sides' `world/forest/` are `world/trees/` now, export keys
`./world/trees/*`; the `Forest` class and the `World.forest` field keep
their names (HA28 takes the field).

## game/plugin/ dissolved (S61)

`game/plugin/` was the name of the old hybrid-runtime host; what was
left under it is ordinary game code. Every file went to the folder its
subject already has, one commit per side or family:

- shared: creature poses, channels and the creature frame to
  `animation/`; the boss body and record to `boss/`; borrowed
  capabilities, module hashes and the director lane to `shard/`; the
  quest bridge to `quest/questBridge.ts`; runtime rows to `shardfile/`.

- The isolated-declaration tests name modules in a short `shared/plugin/<name>` form that the move script missed; they follow the move now.
- server/game/plugin/ dissolved the same way: brain to ai/, bossPhase to boss/, mover to movers/, the native weapon seats (nativeItems, nativeSwept, nativeRewind, playerSeats) to weapons/, simulation and scriptSeats to shard/, vehicleRuntime to vehicles/, the quest tests to quest/.
- client/game/plugin/ dissolved in three commits (one lint budget each). Vehicles first: followed movers, mover views and the mover-events merge to movers/; followed vehicles, vehicle fx, prediction, sounds, the seat view and steering to vehicles/.
- Then the held weapons: bladeMoves, heldEquipment, heldFirearm, heldRecipe, heldTool and weaponFamily to weapons/.
- Then the rest, and with it every folder called plugin: audio.ts to audio/runtimeAudio.ts, ui.ts to ui/scriptViews.ts, context, headless and their tests to shard/, geometry and scene to models/, shaderFamily to looks/, bossStorm to boss/, the channel view to animation/. No plugin file was dead (every one has an importer).

## Grapple loads only where a zone declares it

- clientWorker no longer imports the grapple tool or the wire claw: it finds the tool by its claw slot (`useClaw`), with the tool type imported as a type, and loads netClaw only when a tool is there. A zone with no grapple loads neither.
- The guard a world piece reads (`grappleGuard`) moves to grapple/guard.ts, so worldEntry no longer pulls the tool in. The practice course finds the tool the same structural way.
- The page grapple and the data-cell grapple were already dynamic imports behind a `modes.grapple` row with a profile. The ruler follows those imports, so it still names Driftwood and Nalati as reaching tool.ts; at run time only Nine (the one pin with a grapple row) loads it.
- Left: the server. simulation.ts installs the declared grapple synchronously from a static import (all 27 products reach server/game/grapple/native.ts); making it lazy needs an async prepare step. Noted for later.

## ShardPlugin goes

- The abstract ShardPlugin class is the PageStages interface (optional world, kit, play). GridPageShellPlugin and RuntimePagePlugin are GridPageShellStages and RuntimePageStages. A resident runtime is a factory (`PageRuntime`) rather than a constructor, so the empty ClientPlanRuntime class became a function returning no stages.
- Fix forward (main red, run 48234646929): the client move wrote the `./game/shard/context` export key twice in package.json; wrangler warns on the duplicate and test/page-workers.test.ts fails. One copy goes; no other key repeats.
