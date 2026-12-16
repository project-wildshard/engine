# Main red after int-0118: two tests behind ha14-3

Lane f114, 2026-12-16.

Engine main went red on 87cd99aca and d981a5f56 (int-0118, which I
pushed). Bisect named ha14-3's 4ed2092fc (Nine's arms from the item
rows) for both:

- `held-arms-from-items` still asserted that `armsSlots` refuses a
  tool slot. ha14-3 admits one on purpose: a grapple's one held
  document is both its rows and its view (Nine's fei zhua). The test
  now checks that slot's grapple row.
- `client-kit-entry` gave `held/arms` as `{}`. ha14-3's admission reads
  the section through `heldArmsOf` (HeldArmsSchema) instead of only
  touching it, and `{}` is no held arms row ("Expected Object but
  received Object" is valibot's union refusal). The fixture now
  carries a declared primary, as Nine's does.

The integrate lanes ran the changed test files only (lanes may not
run the full suite); neither file changed, so neither ran there.
