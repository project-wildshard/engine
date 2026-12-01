# A main red reaches the session a lane runs in

Engine main red run 46530522723 reached no terminal for opus-fer: lanes are subagents inside a Claude session, and
main-watch matched only a terminal named or tabbed for the lane. lane-session.mjs finds the live session whose transcript
briefed the lane, else the one that wrote most of its receipts; meta ship-nudge uses the same rule (meta 1fff1856).

- 00:30 UTC 12-01: main red run 46541792087 sent opus-fer-nightly's note to t1dq, a session that only tailed its receipts; the lane was briefed by a subagent, whose transcript sits in `<session>/subagents/`. `sessionLookup` now counts those transcripts as the session's (`transcriptFiles`); live: opus-fer-nightly resolves to t1dv.
