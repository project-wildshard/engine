# 2026-11-29 A cook bump costs a returning phone the new index (CK7, CK9)

Meta CACHE-FRIENDLY-COOK-BUCKET CK7 and CK9 (J545). `src/scripts/cook-bump-redownload.mjs` boots Pine Hollow on a
headless WebKit phone (402x874, sound off) from a local cooked folder, across a cook bump with unchanged content, and
counts what each boot fetched from the bucket.

The bump republishes cook A's files through `publishCooked` at the next patch version, so the bench measures the real
key function: a layout that ties a file's key to the cook version writes new keys and the bumped boot fetches them.
Each cook gets its own stand-in page build, a one-cell Pine world (zone-entry's `oneCellCatalogue`) with a zone table
naming that cook's index at the local bucket. The catalogue file is named `.ring-catalogue.json`, so the grid strip
budget reports rather than refuses for a page that never ships.

First run, on a local `ring-cook.mjs --ring2 --versioned` cook of Pine r19 at 1.22.0 (314 zone-store files, nothing
else but the index):

| Boot | Reads | Bytes | Zone store reads |
|---|---|---|---|
| cold, worker not yet in control | 239 | 706.7 MB | 237 |
| warm, worker in control | 61 | 223.0 MB | 59 |
| after the bump | 2 | 0.69 MB | 0 |

Before the bumped boot the bench deletes the page's built-home cache (`ws-built-home-v1`, homeBuildCache.ts): it restores
the home's geometry while the geometry code holds still, so with it the bumped boot read no file at all, whatever the keys.
A release usually moves that code. The bump also removes its own index first: a publish keeps an index already at its
address with the same output digest (`writeVersionedCook`), which hid a changed key set from an earlier run.

The bumped boot fetched the new 345 KB index twice: meta CK12 owns that. The cold boot's 706.7 MB against a 478 MB
folder is repeated reads of the same parts, play-in-30s's (QA 11-28 row 2).

`ring-cook.mjs --versioned` writes the versioned layout into `<out>/cooked` beside the build layout, for this bench
and for CK2's local proof. The budget key is `cook-bump-redownload/<slug>` in `budgets/caps.json` (no hard cap; the
baseline guards it). The red check: with the cook version hashed into every file's key, the bumped boot fetched 224.0 MB in 64 reads (62 from
the zone store), the bench exited 1 and `budgets/cli.mjs check` reported the key regressed against its 0.69 MB baseline.

The cook record is 1.23.0: main issued 1.22.0 meanwhile, so the rebase onto it recorded 1.23.0 (`--bump 1.23.0 --base origin/main`). The bench ran on the local 1.22.0 cook; the version does not enter any file key.
