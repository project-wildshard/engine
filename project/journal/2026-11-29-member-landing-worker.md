# Part members are checked and kept off the page thread

> Written by: Claude (opus-play30c), 2026-11-29. Meta PLAY-IN-30S TP18.

TP14's profile of Pine's CPU/4 boot put the spawn download at 1.15 s of main-thread self time, the largest piece the
engine owns. Two parts of it were per member. WebCrypto's digest copies and hashes on the calling thread (94 MB took
145 ms at CPU/4 whether hashed as 940 members or 31 parts), and each `Cache.put` costs a fixed slice of it (940 member
puts 233 ms, 31 part-sized puts 78 ms).

`memberLanding.worker.ts` now takes both. Each member goes over as its own transferred copy with its listed sha256; the
worker hashes it, keeps it in the spawn cache when it matches, and answers. The page trusts that answer exactly as it
trusted its own check: a mismatch fails the read, a full disk is the card's "Storage is full", any other keep failure
fails the read. With no worker, or after one fails, the page lands members itself as before.

The download's main-thread time went from 1.15 s to 0.73 s. The saving shows as a shorter download (6.2–6.4 s to
5.6–5.9 s at CPU/4), not a shorter load after it: home's own CPU still sets that.
