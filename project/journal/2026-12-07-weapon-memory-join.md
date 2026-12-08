# A returning player's weapon memory never refuses their join

> Written by: Claude (opus-wasm-server), 2026-12-07.

Meta WASM-HOST H19's proof on v0.1.128 staging: the signed-in desktop
never joined Nalati. The page showed "Server updating" and kept
dialling; the box counted 19 refusals "doc: Error: Missing native weapon
target creature:53". The proof account's doc, saved on v0.1.126, held
its weapon seat's memory of a Nalati creature (a lance's target history)
that the cutover's content no longer spawns. The seat restore demanded
every remembered body be live or retired by this world's population, so
the join failed every time, for good.

A doc enters a world that has been running without its player. The
native weapon restore now keeps a remembered body this world doesn't
hold as retired (blade contacts, lance history) and drops an arrow stuck
in one. Guard: test/dedicated-rewards.test.ts, a doc naming
creature:99999 in all three joins and saves again; it threw before.
