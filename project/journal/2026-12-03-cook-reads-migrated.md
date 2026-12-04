# The cook reads stored migrated shardfiles (lane opus-crm-build, meta COOK-READS-MIGRATED)

- CM6: `runCookJob` ran the format's chain twice on a raw the validator refuses: once in `admit`'s
  `chainedCopy` for the copy it cooks, then again in `cookProvenance` for the record. `admit` now
  keeps one memoised chain run (`chainRun`) and the provenance comes from it (`provenanceOf`); the
  copy's tar is written once too. A counting step in `cook-provenance.test.ts` sees one run for a
  refused raw and one for a valid raw (two before). The golden cook is unchanged: `--same`.
- CM1: under `COOK_READS_COPIES=1` (worker option `readsCopies`, off by default) the worker routes each
  head by the API's record (`cookRoute`): a copy whose hash differs from the raw's is downloaded
  (`apiSource.download` checks its sha256) and the job cooks it with no chain run (`admitCopy`,
  `validateMigrated`), its report keyed by the raw hash and its provenance the cook's own chain id
  with the copy's digest (`source: 'copy'`), so `provenanceRefusal` still refuses another chain by
  slug (CM3). Raw bytes the record vouches for (identity, or a copy that is the raw) cook with no
  chain run when the validator reads them. A failed download or a copy the job can't take
  (`CopyRefusedError`, exit 3 with `copy: true`) cooks the raw; the log says `from copy <hash12>` or
  `from raw: <why>`. D4: with the switch on, an index cooked from the raw of a head with a copy is
  cooked again, once (`routeHolds`); canaries cook the way their head cooks.
- Surprise: the live catalogue (12-03) lists only two real copies, both production-only open plots
  (desert-ruin 1f5b42894c06, thin-ice dcf56eddafd4). Every other non-identity record's copy is the
  raw itself; six zones are identity rows. So on staging most heads take the no-chain raw route.
- CM4 (D2): a test-only row. `publishProduct` already keys by the head's raw hash and raw
  shardVersion; a versioned worker cook from a copy, read through `apiSource` from a catalogue whose
  migration row carries the `+migrated.1` label, publishes `shards/<slug>/<raw version>/cooks/...`
  and content objects under `shards/<slug>/common/`, nothing named `migrat*`, and passes the raw
  shardVersion check. The copy's own `shard.json` keeps the raw's `shardVersion` (the chain leaves it).
- CM2 (D5): the live identity records (12-03) are exactly the six originals over 24 MB (mossgate
  32.8 MB up to nalati 236 MB); api-server gives them no copy (`ADDITIVE_BYTES`). Under the switch the
  worker now says `from raw: over the copy cap` for them (`COPY_CAP_BYTES`, the API's number), and
  when today's validator refuses such a raw the job runs the chain itself and records
  `overCopyCap`, which `provenanceRefusal` takes in place of an API digest. Under the cap an identity
  record whose raw the chain changes still refuses (CM3): the API should have copied it.
- CM5, first half (D8, staging first): the switch now names stages, and its default is every stage
  but production (`COOK_READS_COPIES_DEFAULT`: preview, staging). The worker remembers which stages
  advertised each head (catalogue reads, notices) and reads a head's copy only when all of them are
  on, so a head production also serves keeps its raw cook: the cooked store is shared, one key per
  raw revision and cook, so a staging-only copy cook of a production head would reach production.
  `COOK_READS_COPIES` (`1`, `0` or a stage list) still overrides. The next release's staging cook
  runs it; a later commit adds `live` once staging plays twice.
- v0.1.121 held twice in its staging train on "Could not run gh run": GitHub answered the cut run's
  jobs list (runs/47228051409/jobs) with HTTP 502 on every try, while the attempt's jobs list
  (attempts/1/jobs) answered. release-train's runView now falls back to those REST answers
  (runFromRest), a failed command names its stderr, and gh reads get five tries over ~75 s.
  The D9 removal waits on branch crm-d9-hold until production proves the copies.
- v0.1.121's box cook read both production copies (`from copy f528609632aa` for desert-ruin
  1f5b42894c06, `from copy cd3d4d40ecc3` for thin-ice dcf56eddafd4) and cooked them, but every
  publish failed "Cook output differs at shards/<slug>/<raw version>/cooks/1.37.0/e430ccf3.../
  index.json": the worker sits outside the cook hash, so turning the switch on kept cook e430, whose
  immutable index key the raw cook already held. A versioned raw cook now stands at its own key
  (present, "the copy cooks at the next one"); the next cook hash finds it no donor and cooks the
  copy. D9 moves the cook hash, so its release is where these two zones cook from their copies.
- CM5, second half: v0.1.120 (cut b5d4371e6, staging 1f8e6556f, cook e430ccf3) carried every
  staging head from cook 2e206326 (no staging-only head has a real copy; production heads kept
  their raw cook), indexed under raw shardVersions (desert-ruin and thin-ice under 0.0.4), and
  played twice on staging: driftwood-isle and sunscar-dunes, desktop and phone, second visit and a
  second player. d6e141ce4 then turned `live` on; its release reads the two production copies.
- D9: the switch is gone. `readsCopies`, `COOK_READS_COPIES` and the stage bookkeeping left the
  worker, job and child; the job takes the API's record wherever it vouches for its bytes, and the
  raw fall-back (no copy listed, identity, the copy is the raw, a failed download or a refused copy)
  stays. The cook hash moves (cookJob, cookRunJob, cook-job.mjs).
- Main went red at 4d5621710 on the CI file budget: cook-reads-copies.test.ts ran 129 s against
  60 s. The job's tests stay there; the worker's copy route and same-key tests moved to
  cook-reads-copies-worker.test.ts and its raw fall-backs to cook-reads-copies-fallback.test.ts,
  with three fewer cooks (no raw-first or unlisted cook in the copy test, no cook in the label
  test). Locally 9 s, 9 s and 5 s.
- v0.1.122's prefill (cook 1cde64d6) cooked open-plot-desert-ruin and thin-ice from their copies
  and published them under 0.0.2 and 0.0.3, then held: neither index had a verdict. The API's
  copy carries no validation.json (the chain drops the author's receipt; shard.json changes too),
  so a cook from it has no admission row and the page would leave both zones out. Their raw cooks
  (chain ran, digest f528609632aa and cd3d4d40ecc3, the copies' own) carry the raw's verdict, but
  the D4 rule refused them as donors because they were not cooked from the copy. `holds` is now
  the API record check alone: a raw cook whose chain made the listed copy is that copy's cook. A
  raw the validator reads never matches a copy unlike it (its digest is its own), so D4 still
  holds. `routeHolds` and the same-key branch are gone; the cook moves to 828bb2a7, so the two
  verdict-less 1cde indexes stay unread. A fresh cook of any migrated product still has no
  verdict, from either route; that is a format question, outside this plan.
