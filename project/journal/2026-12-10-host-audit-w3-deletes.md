# HOST-AUDIT Wave 3: the engine deletes, built ahead (lane w3-deletes)

Wave 3 deletes every old name. Most can't go yet. Production still plays the pre-port heads (Driftwood r16,
Nalati r14, Pine r21). The Wave 2 ports add each generic row *beside* the old one, so the zones' generators still
write the old rows with every switch on. Meta `support/host-audit/W3-DELETES.md` has the table: per D row, who uses
each name now, who will after Wave 2, and what holds it.

This branch (`plan/w3-engine`, a scratch clone, ALLOW_BRANCH=1) takes only what no production head needs. Each
commit is replayed on all 27 production heads (`release-prod-play.ts`, 600 room ticks, rule 11) with format
`plan/w3-format` linked into `node_modules/@wildshard/format` (checked with `realpath`).

## HA3: the forest weather's day clock fallback

86fd4e541 brought this back because Nalati's production head r13 still took its day from
`world/forest-weather.json`. That head is gone. Only Nalati and Pine ship the forest weather file (the
`weather.forest-family` users). Nalati's production head r14, Wave 1's r15 and the Wave 2 build each carry a
`world/days` row, which `sectionWorld` reads first. Pine stands its day from `look/keyed-sky` before the fallback.
So no production head can reach the fallback any more, and 27/27 play without it. `FOREST_WEATHER` stays: the
storm's shelters still read it (HA9).

## HA15: a spawn row's `time`

Format `plan/w3-format` deletes `when.time` and its `ha15-spawn-night` repair. No kept original or engine pin
carries it. The reader's `time` clause goes with it. Day or night is `when.night`, read in `spawnWorldHolds`. The
OF29a night/day test now declares `night: true` and `night: false`, with the same schedule and the same presences.

## Left on purpose

- `population.shelter` (`server/game/population/shelter.ts`, register verdict `dead`). No production head names the
  host. Deleting it needs the format's host row and its native-assembly variant out first, so it's a Wave 3 format
  row of its own.
- HA18's `bounds`: the format drops it from declared encounter rows. The engine's `EncounterBounds` in
  `ai/phases.ts` is still fed by the native boss hosts (Nalati's room and open arenas), so it goes with HA18's host
  delete.
- HA28's `bolt.cycle` and `hover` are still the engine's own action ids (`InputService` aliases `ammo.next` and
  `mode.toggle` to them). Data can't name them after the format delete. Renaming the engine ids is engine-only work.

## Codex round 1

- MUST: the HA15 reader delete is safe only on a format that refuses `when.time`. Format 0.110 still admits it, so a
  `time`-only spawn would stand at every hour. This branch lands only with the format 0.111 pin, in the same window.
- MUST: `encounter-starts.test.ts` built its arenas with `bounds`, which format `plan/w3-format` (HA18) refuses. It
  now uses `reset: 'left'` and `reset: 'drawn'`; the fights reset the same way.

## The headless list guard (second session)

`test/headless-sections-readers.test.ts` scans the data cell's readers (the shard sim and what it hands its sections to)
for every section they take by name, and fails when format's `HEADLESS_CONTEXT_SECTIONS` misses one. Format
`plan/w3-format` adds the six the engine read but never got on a data cell or in the check (posts, pages, senses,
levels, library, scenes). The engine's pre-push runs on the locked 0.110, so the guard tolerates exactly those six, in a
set the 0.111 pin empties; any other missing section is red on either format.

The HA9 shelter delete is built (`plan/w3-engine-shelter`, stacked on this branch, held in the scratch clone) but
can't be pushed: on the engine's Pine pin r21 it changes play (its herds stop sheltering), so the gate's ring-1 digest
for Pine differs, and that digest lives under `test/pins/`, which only main-push or land may move. It lands with the
Wave 3 pin past r21, which re-records the digests anyway.
## HA9: the herd shelter host goes (second session)

The bridge (e0cc4fa04, on main) let format's `population.shelter` delete push. This is the delete itself: the host's
branch in `prepareAssemblyFeature`, the family push, `population/shelter.ts` and its package export, its workflow, its
sides and register rows (the register's last `dead` row; it moves to `dropped`), and its tests:
`camp-port-shelter` (the port's proof against the old shelter, which no longer exists to compare against),
`native-shelter-declared-herds`, `shelter-contract.proof` and the two shelter cases in `population-platform` (the
respawn-queue half stays as its own test). `declaredHerds` keeps its saved centres, but its `goal` went too: only the
shelter ever set it.

One snag: the commit lane lints against the locked format (0.110), which still lists the host, so the switch's
exhaustiveness lint wanted a shelter case; a disable comment fixed that and then failed on the Wave 3 format as an
unused directive. A type predicate (`standing`) narrows the row before the switch instead: exhaustive on both formats,
and a kept plan that still names the host gets a plain refusal. The 0.111 pin can drop it.

Why it waits for the pin: no production head ships `actors/shelter.json` (Pine's head is r25, on camps), but engine's
pin is still Pine r21, which does. On that pin this changes Pine's play (its herds stop walking under trees in the rain),
so the branch lands with the Wave 3 pin past r21, never before. The r10 kept-plan leg in
`native-assembly-population-section` now names its population hosts without the shelter; format 0.111 refuses a plan that
names it.
