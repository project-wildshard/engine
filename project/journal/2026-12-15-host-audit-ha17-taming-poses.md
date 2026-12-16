# HOST-AUDIT HA17: the taming poses from the look book (lane ha17-2)

Nalati wrote `sim/taming-poses.json` by hand: for each horse variant
(and argymaq's stallion) the joints of its packed skeleton, made
parent-relative, with the horse's gait and stance. The engine already
reads exactly these from the admitted books for the patrol and the
arena (`actors/sheep.json`'s packed skeletons, `species-looks`' gait
and stance). So the taming host now does the same, from the taming
rows' own `kinds`, when the shard ships no poses file.

The built Nalati's file and the books' rows are deep-equal (only the
JSON key order differs, and nothing hashes the recipe). Nalati's
`mounts` switch drops the file; the ride, argymaq and port compares
then prove the worlds equal.

The delete makes the books the only source and the format drops the
family. That frees `sim/taming-poses`, one of HA17's three files.
