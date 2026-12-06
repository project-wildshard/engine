# 2026-12-06: crowd rig image form (meta QA 12-06 row 1)

- Nalati died on "Crowd rig failed" on a phone whose GPU vetoes KTX2
  (iOS Simulator, or `textures: 'img'` pinned on headless Chromium):
  `sheep.phone.rigged.glb` 404ed. The sheep rig embeds a WebP, so the
  cook gives it a KTX2 GLB and the sets list only that (ZL14). Images
  are not packable and so always land loose; a GLB is packable, and
  the build wrote packable `/assets/` mounts only into parts, so the
  raw rig an image-mode page asks for existed nowhere. Desktop had the
  same hole for `sheep.rigged.glb`.
- Fix: `ShardHalf.imageForms` (mounts a set may name by a cooked form
  alone) and `looseMount`, which the build's DL14 loop now uses, so
  those mounts are written at their URL. No download list changes.
- Guard `test/crowd-rig-image-form.test.ts`: every pin's crowd rigs,
  cooked with `defaultCookTiers` (WebP needs the prepared pass), must
  be listed or loose on both tiers. Fails on the old rule, ~30 s.
