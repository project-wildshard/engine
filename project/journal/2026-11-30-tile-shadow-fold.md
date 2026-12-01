# A fine tile's merged props cast one shadow

meta ZONE-SIZE-LIMITS ZL28 (D3: the engine draws a material once). AP8 already drew a fine tile's plain props once a
material a 250 m block, but every member still cast its own shadow, one call each per shadow light. Each tile now folds
its merged casters into one position-only shadow mesh a cast side (`tileShadowFold.ts`), on SHADOW_LAYER and unpickable
like Cabin's depth proxies; the tile's shadow disc toggles it in their place. A caster whose depth reads its material (an
alpha test, an alpha or displacement map, a custom depth material) keeps casting itself. With the sparse-cluster
remainder (6ac2ce2b8) and sharddev's colour fold (ZL30), Mossgate's hollow centre went from 789 calls to 548 on desktop
and 424 to 277 on a phone, the same frame on both.

ZL34: Brasscap Mesa's ledger control grew 130.6 to 150.8 MB at this commit (budgets runs 46547420792 and 46547533074).
Reproduced in headless Chromium on SwiftShader, as CI reads it, the growth at control was the fold's own arrays (about 4
MB, more where the shadow chunker split a fold into pieces with their own index), far-LOD copies of the folds (3.2 MB:
farLod took them, as it never took the merged members), and the members' channels, which no longer draw in the shadow
pass, so the Memory saver no longer lets them go before control. A fold now casts whole (`keepShadowWhole`: split, the
disc's switch reached only its silent parent), its positions are GPU-only at upload, and farLod refuses a shadow-only
mesh.
