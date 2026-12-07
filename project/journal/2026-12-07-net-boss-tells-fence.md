# net-boss-tells: a hang fence, not a speed check

> Written by: Claude (opus-wasm-server), 2026-12-07.

Main CI went red on abf1ed3eb (run 47896269629): "the Antler King says
its room, its lanes and its tells" hit its 10 s timeout at 10.1 s.

It is not a slowdown. Five runs each on the MacBook: 1.44 to 1.47 s at
abf1ed3eb and 1.44 to 1.47 s at f43882827, the commit before H18, so
neither H18's sim reads nor ports' sim/reads schema read moved it.

It is hosted runner variance. The green run 47865761078 that morning
had the King at 5.0 s and the elite at 4.9 s in the same shard; the red
run had them at 10.1 s and 9.1 s, the whole shard about twice as slow.
loadScaledMs keeps the base on a hosted runner, so a 10 s base left
2x headroom over a normal CI run.

The four tests prove what a fight tells its views, not its speed, so
the base fence is 30 s (FENCE_MS): 6x a normal CI run, 20x the
MacBook. It still stretches with load as row 12b set up.

## The Playwright install gets a time limit

The dispatched main CI on 950b84bf2 (run 47905707773), right after a
GitHub Actions outage, lost explore-e2e to its 10-minute job timeout:
the Explore tests ran fine (24 s for the first), but `playwright
install --with-deps` took 6 minutes because the Ubuntu mirror served
35 MB at 99 kB/s. ci-playwright-install.sh already fell back to the
browser alone when apt failed; a slow apt never failed. The
--with-deps half now gets WS_PLAYWRIGHT_DEPS_SECONDS (default 120 s),
its process group stopped by a watchdog, then the same fallback.
src/test/ci-playwright-install.test.mjs proves the fast, failed and
slow cases with a fake pnpm.
