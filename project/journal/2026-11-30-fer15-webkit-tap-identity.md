# FER15: a tap stays its document's on WebKit

The nightly's WebKit Explorer proof stalled for 180 s about once a night,
on a different zone each time (Mossgate on 11-29, Glowfen on 11-30). The
failure evidence was the same each time: one document, 47 requests in the
first 0.6 s, none pending, the boot timeline stopped after
`app:page-entry-import`, and the screenshot was the title. That is the
plain-title path: the entry found no tap, though the proof wrote one.

The tap is a one-shot record in the tab. index.html's first script takes
it by stamping `taken` with this document's start, `performance.timeOrigin`,
and the entry (`titleArrival.ts` `ours`) and the loading card later check
`taken` against the same property. WebKit recomputes timeOrigin from the
wall clock on every read (bugs.webkit.org 258572, which the Explorer proof
itself already works around since 069041c86), so a later read can differ
by a hair, the entry decides another document took the tap, and the zone's
page shows the title instead. A Safari player's tap can do the same.

The first script now reads the start once and keeps it on the page
(`__wsDocumentStart`); the loading card and `ownDocument()` read the kept
value, falling back to timeOrigin where no page script ran (node tests,
workers), so the existing CP1 tests that model a new document by moving
timeOrigin still do.

The 180 s guard is unchanged.

Guards: `test/navigation-arrival.test.ts` (a drifted read still owns the
tap the first script took; another document's start still never does) and
`src/client/engine/boot/title-first-paint.test.ts` (the real index.html
with a timeOrigin that moves on every read takes the tap with the kept
read and paints the zone's loading card, not the title). Both fail on the
old code.
