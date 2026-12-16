# HA19 quest-chain: a headless driver for a zone's main chain

Pine's witness died with its in-engine source, so nothing could play a
native chain to its end, and HA19's `quests` switch had no chain proof.
`src/test/game/questChain.ts` plans the legs from the built product (the
quest table's steps, the interaction rows' sets and needs, the speakers'
lines, the guides, the kit's gates, the cable) and drives them on a room
resident: it places the player (no routes between Pine's spots), sends
the page's talk acts within reach, steps the clock to night and dawn,
and wins the King with god mode and scripted blows, as the trophy room
test does. The host now lends its quest spots, speakers and server lead
(read-only registries), so the driver reads no file of spots and works
the same whether the parts live in files or in the table.

Pine r37 (c2f9f743): the chain completes, 13 legs in 2,984 ticks, under
3 s. The product tests skip on CI; the planner's unit test runs there.

Off against on: Pine plan/ha19-2 47659bd built twice (off; on with
`WS_HA_PORTS=quests` on a scratch overlay of the 0.10.14 toolchain with
format c8779097, its bundle's quest schemas loosened, the store
untouched), driven on engine plan/ha19-2 plus this driver. The legs plan
the same and every record (tick, current step, flags) is equal, through
the chain's end. The dawn needs no clock step: it comes 720 ticks after
the King falls, so a flag nothing raises is plain waiting. The compare
is two files (the day's legs, then the whole chain), each about 6 s.
