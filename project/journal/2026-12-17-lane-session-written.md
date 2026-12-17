# main-watch: a lane's session is the one that wrote its lines

Main red run 50095746408 (12-17) sent the note for the shard-pin lander to
the MacBook's board session (t1dz). That session runs no lanes. It reads
the whole receipts log every night, so it held more `UTC shard-pin ` lines
than any other session, and lane-session's fallback picked it.

Now the fallback counts only the lines a session wrote itself: assistant
turns, whose top-level `"type":"assistant"` sits unescaped on the line.
A tool result it only read has every quote escaped, so it never matches.
The count also reads `WS_LANE_NAME=<lane> `, because a lane's receipts are
mostly written by land.mjs, not by the session itself. The session that
started land under that name is its owner. f114's session holds 98 such
lines and no `UTC f114 ` line of its own.

Both needles go in one `grep -F` (a newline reads as "or"), piped to a
fixed-string grep for assistant lines. A regex over the 1.3 GB of
subagent transcripts took minutes.

A session that quotes lane names in its own turns without running them
(the board, a plan desk) opts out with the hc label `owns-lanes=no`.
The board session carries that label now.

Live check on the MacBook after the fix: shard-pin and f114 both resolve
to t1dv, the HOST-AUDIT session that lands them.
