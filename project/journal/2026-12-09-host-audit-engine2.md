# HOST-AUDIT, second engine lane (2026-12-09, lane ha-engine2)

A third lane, beside `ha-engine` (Phase B/C readers, releases, the
format pin). This one takes the leftovers of HA3, HA5 and HA27, then
the HA9 climate reader. It lands on main and rides ha-engine's
releases; it cuts none.

## HA27: the last v0/v1 words

- Two tests still built `abi: '1.0'` rows with no pinned bytes:
  the server's view-row filter and the return document's schema. Format
  0.96 admits a `'2.0'` view row, so both are on `'2.0'` now, same
  assertions.
- Comments that called a guest "v1" when it is a decision guest on
  ABI v2: the pasture raid, the decision module's scratch, page life,
  calibration rows, the Pine elite test, the quest parity fixture. The
  worker-folder test's name said it ran a v1 section; it runs the v2
  guest the folder swaps in, so its name says that.
- Left, on purpose: the refusal code and its tests (`frozenLegacyGuest`
  builds an `ws_abi 1` module only to be refused), the W17 restore of a
  v0 module's saved memory (old saves still hold one), and the pinned
  return projections keyed on an `abi '1.0'` input (re-keying them needs
  a sharddev refreeze and changes no behaviour).

## HA3: the comment sweep

- Engine comments named zones as their measuring sticks ("Pine's road
  entry", "Driftwood's 954 draws"). The numbers are the point, the zone
  is not: each now reads "one zone" or names the mechanic, and plan tags
  like DRIFTWOOD-FPS DF8 keep only the row id. Comments only; a scratch
  check compared every file's comment-stripped tokens before and after.
- Batch 1: render, core, models, entities, boot, bag, physics motor.
- Batch 2: the same files again plus audio, ui, world, grid, cook.
  The first pass's scanner tripped on regex literals and missed most
  comments; a parser-based one found 1025 comment names where the
  scanner saw 850. Display names now go through a scratch rewriter (one
  zone / a second zone, kept apart within a comment so a repeat still
  reads as the same zone); slugs, paths and plan files by hand.
- Batch 3: grid, shardfile, ui, physics, loot. Jake's quoted QA lines
  keep their words with the zone in brackets ("[one zone] is fucked on
  desktop"); plan tags with no row id (DRIFTWOOD-TOP10 row 1) keep the
  row.
- Batch 4: the long tail of one- and two-name files (sim, loot, quest,
  explore, settings). Usage examples in JSDoc take `<slug>` where they
  named a zone's slug.
- Batch 5: one-name files across server ai, cook, audio, input, core.
  Left: comments that cite an identifier that is itself a zone name
  (PINE_PACK_KINDS, PineHollowSfx, PineDayNight in code); renaming those
  is code, not this sweep.
- Batch 6: the rest of the one-name tail (187 files: loot ui, quest,
  shardfile, net, cook). Example calls in JSDoc that passed a zone's
  display name now pass 'Shard Name'.
