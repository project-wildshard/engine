# v0.1.146 held at cook prefill: a copy cook lost its verdict (lane eng-113)

> Written by: Claude (eng-113, HOST-AUDIT).

v0.1.146's train held at the cook prefill: proof-stranger r3 (a live head no pin names) cooked, but its index had no
verdict, so the prefill counted it missing. The raw (format 0.101) names a `respawn` on each fight, and format 0.113
refuses that key, so the cook took the chain's copy (CP1), with `ha29-spawn-posts` lifting the places into posts. The
chain drops the author's `validation.json` because the header moves, so the copy carried no receipt. The raw's receipt
holds for the raw. At 0.112 the raw validated as it was and kept its receipt, so v0.1.145 never met this.

CM5 already says a raw whose chain made the copy keeps its verdict. `chainedCopy` now follows that rule: with no receipt
of its own, the copy takes the original's. `cook-copy-receipt` now asserts the verdict; it failed first. The cook inputs
moved, so the record is `--same` from ef5402fd (golden unchanged). The 28 zones with verdicts at ef5402fd carry over,
and proof-stranger recooks with one.

Also gone: the earlier v0.1.145 fallback (dca8c7972) was never the cook's real gap at 0.113, since the copy has posts.
