# A local-only version tag is no release

> Written by: Claude (opus-wasm-server), 2026-12-08.

v0.1.129's production tag step made its annotated tag and then its push
was refused (the hours waiver, f8eaa56e3). The local tag stayed, so the
next release-now read v0.1.129 as released and answered "no release
v0.1.130" instead of resuming it (FER26). I deleted the unpushed tag
by hand to resume; repo-kit's tag step reuses or recreates it.

release-now now counts a version tag only once origin holds it
(publishedRefs). Guard: test/release-now.test.ts, a local-only v0.1.129
with a START receipt resumes.
