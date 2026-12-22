# Prompt audit fixes (12-21, prompt-audit)

Jake ran /doctor prompt-audit on engine's agent instructions, then
answered each proposed fix one by one. This commit is engine's own
files:

- AGENTS.md: land regenerates the git-ignored boot stamps, it doesn't
  commit them; the phone benches live in src/scripts/memory/iphone/;
  the notes about retired land modes are gone; plan/* branches are
  never pushed, so the --force-with-lease exception went too.
- mockup-to-model: it still taught registerModel, which no longer
  exists. It now teaches defineModel, place and listModel.
- goldens: one trigger per case in the description.
- breaking-release: a save wipe is declared with an issue and the
  release notes. The file it named, test/pins/known-breaks.json, never
  existed.

write-plan, look-loop, prepare-to-exit, plan-overview, codebase-design
and grill-me come from repo-kit. They are fixed there and synced here
after. Jake wants grilling to come only from his user-level skills, so
the project grill-me goes.

Exit: repo-kit's session had not committed its skill edits yet, so the
sync is row SS1 of `docs/plans-jake/2026-12-21-opus-shared-skill-sync-PLAN.md`,
with the agent-browser pin. Also fixed the old plan filename in the
plans README and "once M0 lands" in the image-to-threejs review.
