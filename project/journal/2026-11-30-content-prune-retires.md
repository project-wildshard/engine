# 2026-11-30 content-prune retires; the cooked edge check keeps its day

Meta RETIRE-PACKS-BUCKET RP11 (J555). `content-prune.yml` deleted the old page content sets in the packs bucket once no
live page, kept build or cook index read them. Production's kept build read an unnamed set, so it never deleted one, and
the plan now deletes the whole bucket (RP14). The job, `content-prune.mjs` and its test go.

The cooked edge check (`cooked-cdn.mjs --check`, CK8) rode that job. It keeps its daily run in its own
`cooked-cdn.yml`: HTTP only, no secret. CK11 owns the script and what it checks; only its comment moved.
