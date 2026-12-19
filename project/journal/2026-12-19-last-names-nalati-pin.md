# Nalati r35 pinned for v0.1.159 (12-19, last-names)

Lane last-names carries shard-pin's f57983a3b (run 50426459686) onto
main. That commit pins nalati-grasslands r35: Nalati 0.0.34 in
production, hash 5efee309…66bf8ea, from publish run 50423656585. The
version is 0.0.34 rather than 0.0.33 because Nalati's GUIDE forbids
sending the same bytes to production after staging. So 0.0.33 went to
staging as r34 (publish run 50411444616), with a clean headless look:
one browser at 30 fps, in the world, with the HUD and no errors. Then
0.0.34 went to production as r35. Nalati main is at e31cc85, with ci
50416186232 and journeys 50416186223 both green.

land.mjs stops on another lane's commit, so this one carries it with
ALLOW_CARRY=1. The pin and the patrol-page fold (3bef9c650) ship
together in one train, v0.1.159.
