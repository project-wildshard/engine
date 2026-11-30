# FER15: the nightly's verdict is a receipt

Meta FAST-ENGINE-RELEASE FER15. Every release nightly since 11-27 but one
was red (ring3 on Pine's own CI, then Pine's Explorer, WebKit Explorer
stalls and a cancelled WebKit heads job), and nobody claimed any of it
until TC22 held a tag's promotion. main-watch already read nightly.yml's
main runs for the 26 h freshness alarm; it now also writes one verdict
per finished release nightly:

- `main NIGHTLY RED <sha> run <id>: <failed jobs>`, naming every job that
  did not succeed (a cancelled heads job never ran its heads, so it is
  named; `report` only when nothing else failed);
- `main NIGHTLY green <sha> run <id>`.

Only the newest finished release nightly (a scheduled run, or a
production `nightly release proof` dispatch) is judged, once, keyed by
its run id in the receipts, so a first sweep does not replay history and
a diagnostic dispatch is never a verdict. Meta `scripts/alarms.mjs` turns
an uncleared red into one Alarm line, cleared by a newer green.

Guard: `src/test/nightly-keeper.test.mjs` (the verdict, once per run, the
newest finished release run only, the failed-job list, an unreadable job
list still writes the red).
