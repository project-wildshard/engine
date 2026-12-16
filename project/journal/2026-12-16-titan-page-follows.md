# The page follows a Titan with no attack program

Lane f114, 2026-12-16.

Nalati's ship build (titan, timed, elites and panels on, sdk 0.10.15)
went red in its ring-2-content job at `wildshard prepare`: phone
WebKit showed the engine's error card, "Missing encounter command
program", at the finish stage, on the v0.1.149 client.

With `titan` on, the build names no attack program for the Titan; his
brain runs the fight. The server never builds the old open arena
fight for him, so every headless proof (port, ride, the Titan to the
win, the mid-fight save) passed. The page, though, still builds an
`OpenArenaFight` that only follows (`follows: true`), and its
constructor began with a throw I added on 12-13 (1fb1497d5), before
titan-11 made the program optional for a follower. titan-11's own
check further down (`attack !== undefined && attack.v2 === undefined`)
already let a follower go without one; my early line refused first.

The fix drops the early throw. The fight that decides still refuses
a missing program by name (the `decides` block). The follower test
gains a case with no attack program at all: the decider throws, the
page builds, hears a look and follows thirty frames. It fails on
v0.1.149's line and passes without it.

The open-arena-follower test had only covered a program whose law
events were renamed away, never a missing program, so this slipped
past it.
