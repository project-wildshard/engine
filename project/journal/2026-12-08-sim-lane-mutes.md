# The Simulator lane mutes the Mac

> Written by: Claude (agent). 2026-12-08.

Jake, 2026-12-08: "what the fuck is blocking the simulator? ... you're
supposed to be able to use the iOS simulator". Since 11-24 the shared
no-sound guard (repo-kit `509d73a`) and the dotfiles browser guard
refused every `simctl boot|launch|openurl`, because the Simulator plays
its audio on the Mac's output and has no mute of its own. Jake's rule
was no sound ("NEVER FUCKING SOUND SOUND OFF"), not no Simulator.

`src/scripts/sim-lane.sh lease|run` now mutes the Mac's output before a
device boots (and refuses to boot when the mute will not take), keeps
the state from before in `~/.sim-lane/mac-mute.saved`, and restores it
when the last booted device shuts down: release, the end of a run, or a
reap. The guards (repo-kit `1ef3461`, dotfiles) let Simulator commands
through while the Mac is muted, so a leased device can be driven with
`simctl openurl` and `idb`. Tests: `src/scripts/test_sim_lane.py`
fakes `osascript` and covers lease/release, run, an already-muted Mac,
a mute that will not take, and a reap restore.

The guard itself is stamped from repo-kit `1ef3461` in its own commit
(`.agents/hooks/no-sound-guard.mjs` and its test), the kit copy only.
