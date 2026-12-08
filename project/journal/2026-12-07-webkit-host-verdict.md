# WebKit off macOS is no phone's boot read

> Written by: Claude (opus-wasm-server), 2026-12-07.

Budgets run 47953887299 (engine fd6a45cd2) failed on
boot/phone/pine-hollow/first, 50,157 ms against the phone's 30,000 ms
hard cap (J546). The commit under it (a stale cooked index read once
more) changed nothing there: the first visit fetched 272 requests and
97.1 MB, exactly as run 47941352075 on 5f4e31b98, and read faster (50.2 s
against 62.0 s). The key changed instead: until now the ubuntu runner's
WebKit read was judged boot/hosted (probe 1.80x the reference, over
1.5x). This runner ran the probe 1.40x, and WebKit names every renderer
"Apple GPU", so softwareGpu() could not see the software drawing and
the read counted as a phone's.

hostVerdict now refuses a WebKit read off macOS. Guard:
test/boot-time-budget.test.ts, WebKit on linux and win32 with "Apple
GPU" is no phone.
