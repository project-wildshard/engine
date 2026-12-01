# A spawn download never waits on its book for good

> Written by: Claude (lane opus-fer29), 2026-12-01. Meta FAST-ENGINE-RELEASE FER29.

v0.1.112's staging attempt 4 held on its zone-entry tour: "The source
open-plot-4-2 did not reach interactive play (Now waiting for: Spawn
download · 0 / 0 files)". The spawn set was not empty. "0 / 0" is the
packs download's placeholder before the packs book names the level's files
(Open Plot Mosslight Ruins lists 292 at phone). The page was still on the
shell card: the book read had not settled, the selected discovery read sat
behind the listing, and Loading never took the card.

A local fault probe on the same build (headless WebKit, phone, the tour's
source boot) shows the same foot only while the book read is unanswered.
A 404 shows no such foot, and a 503 shows the book line. When the fetch's
own 20 s abort fires, the load goes on and stops at "Application modules"
under the boot's fatal card. That card the tour never looked for, so it
waited 90 s and named the stale foot. The fetch's abort was the only bound
on the read. On staging, after 90 s, it had not ended the read. The kept
evidence (no console or network log for a source boot) cannot say why.
Seven local runs of the leg on 4f843a29e1 passed; it is not FER27's redial.

The fix:

- `readPacksBook` races each read, body included, against its own timer
  (`bookLimit`), so the book is a named refusal at 20 s whatever the fetch
  does.
- `awaitSpawnListing` runs a refused listing again once (FM6, as
  finish.ts does for the whole set), so a stalled book costs 20 s, not the
  start. Refused twice, the boot's fatal card names it.
- The early card says it waits on "the world's book", or "Spawn download
  stopped" with the reason, never "0 / 0 files".
- The tour's source boot reads the fatal card (`#wserr`, no KEEP PLAYING) as
  a refusal and names it, instead of waiting out its 90 s.

An empty spawn set (a book row of 0 files) completes and lists at once; a
test holds it.
