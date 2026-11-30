> Written by: Claude
> State: building, 2026-11-30 (PLAY-IN-30S TP19, lane opus-play30e).

main-watch's budget receipts said `81826 B` for a boot time: the unit was guessed from the key (render counts, else
bytes). It now reads each cap's `unit` from budgets/caps.json, as meta's memory-gate-qa already does.

Why CI read Pine's boot at 51 to 86 s when the MacBook reads 10 to 20 s: not the link. play30's own split on budgets
run 46453158630 has the same ~5 s download as the MacBook (link 83% busy) and a 78 s load against 4.6 s. The ubuntu
runner has no GPU, so Chromium and WebKit draw WebGL in software. Proof on the MacBook with the same pinned client
(ci 46471943675): Chromium CPU/4 in Metal 19.9 s (load 12.5 s), the same in SwiftShader 64.9 s (load 58.6 s), same
CPU probe (146 and 144 ms). The rest of CI's 81.8 s is a slower CPU under the fixed 4x.

So the boot moved to its own job on hosted Apple Silicon (virtualized Metal), and play30 reads its host first: a
fixed CPU probe (cpuProbe.mjs) sets Chromium's throttle to the MacBook's phone CPU (boot-reference.json) instead of 4x
whatever runner it got, and a software renderer or a too-slow host is refused (exit 3, no measures) instead of filed
against a pusher.

Fix forward, same day: hosted macOS was no better. Budgets run 46480806776 read the same client on macos-15 at 50.7 s,
29.1 s and 84.3 s (download 14 s, the 3-core VM's CPU; load 35 s, its virtual GPU), and the next push's boot job got no
runner at all ("not acquired", 46483396838), so that run judged no boot. No hosted runner stands in for a phone. The boot
job is back on ubuntu (reliable), and a host with no phone-class GPU writes `boot/hosted/*`: a regression line on that
hardware with no hard cap, never the phone's 30 s. The phone keys are written only by a real Apple GPU host. A run whose
boot went unread now fails with "Boot not measured". Which machine reads the phone cap in CI (a native macOS runner on
the mini's M5 Pro, outside the colima VM) is Jake's call: it opens his machine to a public repo's jobs.
