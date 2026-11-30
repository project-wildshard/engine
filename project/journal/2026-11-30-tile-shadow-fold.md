# A fine tile's merged props cast one shadow

meta ZONE-SIZE-LIMITS ZL28 (J551: the engine draws a material once). AP8 already drew a fine tile's plain props once a
material a 250 m block, but every member still cast its own shadow, one call each per shadow light. Each tile now folds
its merged casters into one position-only shadow mesh a cast side (`tileShadowFold.ts`), on SHADOW_LAYER and unpickable
like Cabin's depth proxies; the tile's shadow disc toggles it in their place. A caster whose depth reads its material (an
alpha test, an alpha or displacement map, a custom depth material) keeps casting itself. With the sparse-cluster
remainder (6ac2ce2b8) and sharddev's colour fold (ZL30), Mossgate's hollow centre went from 789 calls to 548 on desktop
and 424 to 277 on a phone, the same frame on both.
