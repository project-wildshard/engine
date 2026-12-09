# HOST-AUDIT HA4: the register made true, sediment out

Lane `ha-engine`, meta plan `docs/plans-jake/0review-2026-10-22-opus-host-audit-PLAN.md` row HA4.

## The register is measured now

The register's `users` were history: written at migration, 191 of them
empty by design, never rechecked. The ruler already knew who reaches
each module; nothing fed that back. Now `host-ruler.mjs --feed` writes
each row's users (every pinned product reaching its module, the shell
left out) and `counts`, and `test/host-register-feed.test.ts` runs the
ruler over all 27 pins and refuses a register that disagrees. A pin bump
that changes who reaches a host rewrites the register in the same
commit; the push gate picks the test up through `test-folders.json`.

Users are per module, so a binding row on a module every product
reaches lists all 27. That is coarse, but it is what the ruler measures
and it never lies about a module nobody reaches.

## The counts agree with format's

`host-ruler/declared.mjs` reads the four product counters the way
shard-format's `one-way-products.ts` does (HA1, 7fb179e): server hosts
from `sections/server/*`, `client/plan` kinds, `sections/<name>.json`,
and named-file families through format's own `platformFileFamily`.
Over the installed pins: hosts 15, kinds 28, sections 16, families 68,
exactly HA1's ceilings. Format's fifth counter (zone-noun names) is a
format-source count, not a product one, so the register leaves it out.

## Verdicts

133 pending rows plus the one borderline (`painterly.ts`) took their
SILLY-LIST verdict, named in each note: 48 `silly` (S1, S2, S3, S7, S14,
S15, S17, S18, S20, S22, S23, S25, S29, S34, S38, S49, S66, S67), 85
`game` (generic, or REN under S61/S68, or a KEEP candidate fx.trail),
1 `dead` (`population/shelter.ts`, S41: no pinned product declares
`population.shelter`; HA2 or the S41 rewrite deletes the host). `dead`
is new: a row no product reaches, which refuses if a user turns up.
`pending` is no longer a verdict.

## Sediment

`lint/shard-platform.json` (baselines for `_template`, `pastel-plain`
and friends) and `lint/shard-coupling.json` are gone with their
ratchet branches, `shardCoupling()` (it typed `src/shards/`, which
engine has not had for weeks) and `retiredClassCeilings`. The
custom-section census and the python helper only its own test called
went too; the zero policy stays, `check-platform-ratchets` reads it.
`lint/engine-words.json` stays: shard-format HA1 reads it as its
zone-noun seed.

The sediment went in its own commit after the register one, so the
ratchet diff and the register diff stay readable on their own.
