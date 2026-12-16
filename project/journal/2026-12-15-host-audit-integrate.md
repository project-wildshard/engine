# HOST-AUDIT integrate: the engine's 0.118 trial branch

Lane integrate. `plan/int-0118` off main f7a4dea8d carries one format
patch over 0.116.0 and every lane's engine commits for 0.117 and 0.118
in the noted orders. Each lane's own patch and lockfile change is
dropped (a keep-ours merge driver on the two files while picking).
The patch moves twice: to format `plan/int-0117` first, so the 0.117
readers (ending at engine `plan/int-0117`) typecheck against 0.117
alone; then to format `plan/int-0118` after the 0.118 readers. No
delete commits. When main pins 0.118.0, drop the patch and its
`patchedDependencies` row. Full record: meta W4-integrate.md.

- dw-books' two SECTION_HOSTS rows (`models/baked-blocks`,
  `models/displays`) go in with the 0.117 patch, as its checklist asks.
- The patch moved twice more inside conflict commits: to the quest
  rows through 0898cb48 at dw-quests-2's ac124723d, and to all of
  format `plan/int-0118` at ha17-3's 1d933f07c (with ha14-3's package
  exports). The last move takes the format's own fixes (oxfmt on
  encounter-brain.ts).
- `lint:game` zone-words: ha14-3's `test/ha14-3-pine-items-product
  .test.ts` names a zone; renamed `ha14-3-items-switch-product.test.ts`
  (the items switch, on vs off; contents unchanged).
