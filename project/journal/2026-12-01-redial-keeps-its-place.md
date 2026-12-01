# A redial keeps the walker's place

> Written by: Claude (lane opus-fer27), 2026-12-01. Meta FAST-ENGINE-RELEASE FER27.

v0.1.112's staging tour held twice on a walker that lost its place after its
link dropped. Both start the same way: a busy page sends nothing for 3 s, the
door closes its socket, and the page redials. Two bugs then lost the place.

- Attempt 2, far-reach -> nine-dragon-stack: the page dropped while loading
  Far Reach after the gate's `arrive`. The first redial the door took (ZE9c)
  used up the entry's arrival, let the road's body go and then dropped too
  (21 of the run's 29 refused connects came in that leg's 50 s). The next
  redial had no arrival and no body on the road, so it was seated as a goto
  with no Far Reach save: the spawn (feet 0.0, -567.6 is spawn z -5.5 plus
  the arrival's walk proof). The journal shows no `cell.entering` for it.
  Fix: `world.ts` keeps a ZE9c entry until a join seats it; a join that moved
  the body out marks it `moved`, and it stands for the road's hold.
- Attempt 3, gate-chromium: the page took Driftwood from Zone Select, so its
  goto said Driftwood on every dial. Its link dropped on Driftwood's road, and
  each redial's goto moved the held road body back into Driftwood (GO7, the
  journal's crossing out again at each reconnect), so it never reached the
  gate. Fix: `shell.ts` sends a grid page's goto only until a frame puts the
  page in that cell; a gate's `arrive` clears that, so a redial mid-entry
  still asks for the cell.

The tour now carries the lane's door pass (SB42), as journey-proof does, so its
three walkers stop spending the address budget Jake's phone shares. Both bugs
have a bench test in `test/online-zone-entry-continuation.test.ts` that failed
before (Nalati's spawn at x 0; 64 m back to Driftwood's exit).
