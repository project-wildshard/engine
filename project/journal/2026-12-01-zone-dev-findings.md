# Zone dev and staging zone findings (lane opus-zone-dev)

- QA 12-01 row 3: Zone Select named card 2i over card i. The strip pages by transform; a focus or scrollIntoView scrolled it natively too. The strip now clips and snaps any native scroll back.
- QA 12-01 row 5: the grapple armed toast said GRAPPLE READY with no hook locked; the default now says NO HOOK LOCKED, and a test keeps READY to the locked lines.
- QA 12-01 row 2: a dev product server kept a platform zone's catalogue frame (Driftwood 3) while the dev page is a one-cell world (frame 1); the player froze. The dev server now installs the same one-cell world in main and the cell worker. Proven with engine 0.1.107 plus this patch built as the dev bundle: Driftwood dev welcomes on frame 1 and walks 9 m.
- QA 12-01 row 4: a quest-host shard's talks read on the page, which sends what they raise as story:<flag>; only the chapters answered story, so Pine's talked:ranger lapsed after the page's 120-tick hold. A quest host now takes a flag the line of a speaker the player stands at sets.
