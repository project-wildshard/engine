# 2026-11-30 Carried builds that read a content set drop out

Meta RETIRE-PACKS-BUCKET RP2 (D1: "stop keeping them"). A page Worker carries the four builds before it so an open tab
still finds its code (PV10). A build from before PV17 read its zones from a content set in the packs bucket and marked
its graph `content: true` without naming the set, so `content-prune.mjs` kept all 264 sets (472 GB) while any channel
carried one: production's `48084eb2` did on 11-29.

- `previousDeploy.mjs`: a marked build is no longer carried; it drops out whole with a warning, and a tab on it reloads.
- `content-prune.mjs`: a channel's readers are its live page's content base only; it no longer reads deploy-chunks.json.
  `--dry-run` is accepted (the default anyway).

Local dry run, 11-30: every channel's live base is none; 264 sets and 29 C8 leftovers unread, 558 cook indexes read. The
daily `content-prune.yml` starts their clock on its next run and deletes them a day later.
- RP17 (check 1, 11-30 17:44 Cancún): kept builds older than client 0.1.107 read placed slugs and the doctor's book from the
  packs bucket, so check 1 found 12 of them (0.1.101 to 0.1.105). `previousDeploy.mjs` drops a kept build whose
  `builds/<version>/` folder is older than `FIRST_COOKED_CLIENT`, whole, as RP2 does; each channel's next deploy sheds them.
