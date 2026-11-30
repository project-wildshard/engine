# 2026-11-29 A tier the cook gives KTX2 rows declares KTX2

Meta ZONE-SIZE-LIMITS ZL19, a finding from ZL17's boot check. Since ZL14 a tier's sets list a cooked image or GLB as its
cooked file alone, on the reasoning that the tier reads the cooked file. Nalati's `data.tiers` names no `textures`, and a
headless desktop boot of staging (0.1.104) reports Nalati in image mode, "auto: nalati-grasslands has no KTX2 set for this
tier": it reads raw files its sets never counted. Nine Dragon's desktop names `ktx2` and still reports the same.

The cook now writes `textures: 'ktx2'` into each tier of `data.tiers` it gives KTX2 rows, keeping an author's own value.

Not fixed here: a local build serving only the listed files still boots Nalati's desktop in image mode, and its NPC models
(`people/*.gen.glb`, through `loadRigFile`'s URL modifier) ask for their source GLBs and 404. Every cook since ZL14 lists only
the cooked GLB (Nalati's cooks before ZL15, after it and after ZL16 alike), so main does the same; staging plays because R2
holds every mount. The page's own policy, which those reads resolve under, is not the zone's: meta ZONE-SIZE-LIMITS ZL20.

Guard: `test/cooked-tier-textures.test.ts`. Cook 1.27.0.
