# HA6: the painted sky's clock may be the world's day

Written by: Claude (agent), lane w2-nalati.

Nalati's sky is the forest-weather painted sky, and it ran its own hour clock beside the `world/days` row the native
clock reads: the same day written twice. w2-generic gave the painted look a fallback to the days row
(`paintedNumbers`); the painted sky had none. `paintedSkyClock` (shared/game/looks/paintedRows.ts) is that fallback:
the sky's own clock, else the first days row's (`worldDaySpec`), else refused by name. keyedSky's `paintedSky` builds
its DayCycle from it, so a sky with a clock reads as before. The format side is plan/w2-format-nalati b8ac53e (clock
optional), read loosely here as the pinned format still requires it.

Nalati's two clocks agree on hour, phase, day phase, sun elevation and pause over 32,004 readings once the days row
carries `pauseOnPin` (the shard's probe); only a segment's progress differs in the night the days row splits at
midnight, and nothing outside DayCycle reads it.
