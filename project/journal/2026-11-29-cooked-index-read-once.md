# 2026-11-29 A bumped boot reads its new index once (CK12)

Meta CACHE-FRIENDLY-COOK-BUCKET CK12 (J545). CK9's first bench found the bumped Pine boot fetching its new 345 KB index
twice. The page reads a zone's index from two places at boot (`entry.ts` for the whole table, `placedCells.ts` for the
entered cell); both missed `ws-cooked-v1` and both went to the network.

`cookedRead` now keeps the read of an immutable cooked key in flight in a map. The first reader claims the key before it
awaits anything; a second waits for it, then answers from the cache. A first try that checked the cache before claiming
the key still fetched twice in one of two bench runs: both readers passed the cache check before either claimed it.

The bench (`cook-bump-redownload.mjs`, local cook of Pine r19 at 1.23.0), two runs: the bumped boot read the index once,
346,386 bytes, nothing from the zone store; the baseline is recorded again. The bench also writes each phase's reads with
their fetch destination and referrer (`reads-<phase>.json`), and its stand-in catalogue keeps every zone with Pine's one
cell, as zone-entry's `alone` does.

Main's `pnpm build:game` has failed in a fresh tree since `1fd90bd5a` (meta ZONE-SIZE-LIMITS ZL16, opus-play30 has the
fix): the bench's page builds ran with that commit's `shardCook.ts` hunk reversed in the worktree, never committed.
