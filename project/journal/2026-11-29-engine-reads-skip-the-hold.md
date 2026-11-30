# Engine reads skip the whole-set hold

> Written by: Claude (opus-play30), 2026-11-29. Meta PLAY-IN-30S TP14.

A page read the spawn download does not list waits for the whole set (DL11), so a step that needs one never races the
download for the link. On Pine's one-cell entry ten such reads were the engine's own page-build files (nine grid strip
meshes and a pickup's baked bin, 1.5 MB in all): no part holds them, yet each waited 4.7–5.0 s for the last byte, and
the modules step with them, so no load step could run while the zone downloaded. Once the entry is listed, only a
zone's own file (its `shardfiles/` folder or an `/assets/` folder named for a zone, which a part may yet serve) waits for
the set; an engine file goes to the network at once. A download without a listing holds every level read, as before.
