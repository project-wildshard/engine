# Prefill cooks a pin no stage heads

- v0.1.106's train held in cook-prefill on mossgate. Placed zones move by
  the production-placements flip, not by the release file, so after
  v0.1.105 flipped mossgate every stage heads upload 29 while engine's pin
  is still upload 27. The prefill only cooked pins some stage headed.
- Fix: `prefillHeads` adds a pin no stage heads to the last stage's list,
  cooked from its own upload (the API keeps every upload by hash), and the
  room sweep protects it. Test: `test/cook-prefill.test.ts`.
