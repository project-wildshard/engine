# 2026-11-30 A figure atlas's source GLBs stay listed

Meta ZONE-SIZE-LIMITS ZL20 (Cook 1.32.0). A local build that serves only the files a cooked zone's sets list failed Nalati Grasslands'
desktop boot on five 404s, one per camp person (`models/people/*.gen.glb`). A debug build showed the page already loads
KTX2, so the texture mode was not the cause. The camp's figure atlas reads each source GLB in image form: `atlasFigureSkin`
calls `loadRigFile(url, undefined, 'img')` and copies the pixels onto a canvas. The desktop texture pass had made each one a
KTX2 copy, and since ZL14 the sets list that copy in place of the source, so nothing listed the file the atlas reads. Staging
played only because R2 holds every mount.

The cook now scans the shard's JSON files for figure atlas rows (`FigureAtlasSchema`) and leaves their `sources` out of the
desktop pass, so they get no KTX2 copy and the sets keep them. Nalati's desktop whole set went from 124.1 to 123.5 MB, since
the unread copies were larger than the sources. A local build boots Nalati and Pine on desktop and phone with no bad read.

Guard: `test/figure-atlas-sources.test.ts`.
