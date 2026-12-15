# The open arena's brain owner is a package export

Lane f114 (HOST-AUDIT HA18). Nalati's Titan readers (its pilots and
CI21 fixtures) read the fight through `openArenaOf`, the old fight's
owner, which a `titan` build no longer has. The brain's owner,
`openArenaBrainOf`, lives in `game/boss/openArenaBrain`, which the
package did not export, so the sdk could not re-export it (sharddev's
public-index lint). `./game/boss/openArenaBrain` now sits beside
`./game/boss/openArenaNative`; sharddev plan/f114 re-exports it for
the sdk release on this engine.
