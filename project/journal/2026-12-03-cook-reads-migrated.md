# The cook reads stored migrated shardfiles (lane opus-crm-build, meta COOK-READS-MIGRATED)

- CM6: `runCookJob` ran the format's chain twice on a raw the validator refuses: once in `admit`'s
  `chainedCopy` for the copy it cooks, then again in `cookProvenance` for the record. `admit` now
  keeps one memoised chain run (`chainRun`) and the provenance comes from it (`provenanceOf`); the
  copy's tar is written once too. A counting step in `cook-provenance.test.ts` sees one run for a
  refused raw and one for a valid raw (two before). The golden cook is unchanged: `--same`.
