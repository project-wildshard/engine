# 2026-11-30 The box cook writes only wildshard-cooked

Meta RETIRE-PACKS-BUCKET RP6 (J555). `cook-worker.mjs` chose its store with `COOK_VERSIONED_STORE`: the packs bucket's
build-keyed store (`R2_BUCKET_PACKS`, `R2_PACKS_*`) or `wildshard-cooked` (`R2_COOKED_*`). The box has run the second since
PV25. Now it is the only one: the worker always cooks at the tree's recorded cook version into `wildshard-cooked`, or into a
folder laid out the same (`COOK_STORE_DIR`). The commands that only made sense for the packs bucket go: `bake` (copy a
build's live heads onto its page), build-key `gc` and `reclaim`; `gc --dry-run` shows the cooked store's sweep.

On the box: `rebuild.sh` waits for the cooked bucket's three rows (or a folder), its `cook.env` template names only those,
and a step drops an older `cook.env`'s packs-bucket rows and the switch, every other byte kept. `wildshard-config` writes no
store switch on a cook move (and drops an old one), has no `cook-store legacy`, and `show cook` says whether `cook.env`
still names a packs-bucket row, by name only.

Proof: vps-rebuild (a new test drops only the retired rows), vps-agent and cook-worker tests pass; `cook-worker.mjs report`
runs on a folder store with no `R2_PACKS_*` in its environment, and with neither a folder nor the cooked rows it asks for
`R2_ACCOUNT_ID`, then `R2_COOKED_ACCESS_KEY_ID`.
