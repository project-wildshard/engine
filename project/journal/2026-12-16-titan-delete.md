# The Titan's old fight goes (HA18 step 4; titan-11, lane f114)

titan-10's census wrote this patch on 12-13 and parked it until
Nalati's pin carried `king,titan` on. r25 does (0.0.24, hash
05dba733), and the patch lands in the same push as that pin, because
neither can go alone. With the r25 pin and no delete, the old fight's
tests had nothing to run: land's gate showed 46 new reds, all of them
reading `programs.attack` from `combat/titan-fight.json`. With the
delete and no pin, the brain arena refuses r24 by name.

The two shared pin fixtures (`engine-lift/pins.ts` and
`livePlains.ts`) also parsed that attack program for about twenty
tests that only want a real return program as a sample: memory
preparation, fixed memory, page follower, arena room. r25 names none,
so the old program is frozen from r24 into
`test/fixtures/titan-attack-r24/`. That holds its row, its 33 KB
module and r24's return-scripts row for it, and the pin's loan lends
it beside its own modules. Those tests keep their sample, and no
product code reads it.

What goes:
- the server's half of the old fight: its branch of
  `openArenaNative.ts` (BossBrain over `OpenArenaFight`, its saves in
  `openArenaState.ts`, its owner `openArenaOf`, its slot loan)
- the brain loan seam (`lendOpenArenaBrain`)
- `fightLooks`
- the engine's reference law (`titanLawReference`, the pack and
  unpack of old saves) and the tests that proved the old fight
  itself: room-fight-titan, engine-rule-successors-titan,
  open-arena-restore, encounter-brain-titan-law

An arena with no brain row is now refused by name. The room test
keeps the fight itself on the brain: to the reward alone and with a
second player, and a mid-fight save playing on as the unbroken run.

What stays, and why: the page still builds `OpenArenaFight` as a
follower (G8: it hears the server's words and draws). Its deciding
half and `arenaAnswers` go only when the page gets its own brain
view; that is a later patch. `headlessArenaViews` stays because the
brain branch draws the cloud body through it.

Proved before committing, with Nalati plan/titan's `king,titan` build
standing in for the pin (`out/nalati-grasslands`): typecheck, lint,
the product and held-arms tests, and the three room tests.
