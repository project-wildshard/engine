# HA20-2: the old stealth host's last readers go (delete, not applied)

On top of ha20's delete (cherry-picked, 8ed31b614), the `player/stealth` section loses its last engine readers.
Since the senses port, Nalati hides on `actors/senses`, and a `stealth`-on build ships no rows. The page's
`StealthController` (and its css) and the shared stealth law go. So do the owner kind `stealth`, the two package
exports, the side, register and host-ruler rows, and the old law's proofs (`stealth-crouch-kernel`,
`stealth-detection`, `stealth-verbs`, `awareness-verbs` and their `plains-stealth-native` fixtures).
`retireNativeStealth` stays for old saves, but now retires by the seat's value only, because no section names
its `system` id any more. `save-host-ports` can no longer stand the old host to save a seat, so it writes the
seat into the save as the host stood it. The restore is still whole and still retires the seat. The engine's
format patch is unchanged: no engine file imports `@wildshard/format/stealth` now. Lane ha20-2.
