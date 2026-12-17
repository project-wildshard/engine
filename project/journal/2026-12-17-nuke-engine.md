# Nuke engine: the clean-room audit's safe rows

Jake: "nuke nuke nuke delete delete delete". The meta clean-room audit
(`docs/plans-jake/support/host-audit/NUKE-LIST.md`, engine section)
listed dead weight; this lane re-checked each row on main and deleted it.

- Calibration history: `budgets/calibration-reports/` (13 files) and the
  two `budgets/calibration/m5-*` snapshots. Nothing reads them; the
  chunk guard already called them history. The zone-words path list
  shrank by the 11 zone-named reports (`--prune`), and their
  no-binary-json entries went too. The re-record approval files still
  name them as sources, which is fine: they are records, not inputs.
- `test/engine-lift-disposition.json` (16k lines): only an exclusion in
  `retired-zones.test.ts` named it. Git history keeps it.
