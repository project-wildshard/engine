# Budget baselines measured after the zone lines

meta ZONE-SIZE-LIMITS ZL13: `budgets/cli.mjs record --run 46513681150` (engine main 18c303d4f, after v0.1.107's cooks)
turns 99 of the 103 declared baselines into measured ones; the 4 left are phone-low render keys that run does not
measure. No key is over its hard cap. Brasscap Mesa's ledger control and peak keep their old baselines: they grew
21% with the same content key (workers 6.5 to 16.2 MB), a regression to fix, not a baseline to record.

ZL33: the 4 were Ink Cel Valley's and Pastel Plain's, zones dropped on 11-25 (c73a9ab93), and 10 more measured
baselines still named them. `cli.mjs retire <key>...` drops them (the CLI stays the file's one writer, and a key with
no baseline refuses), and the retired-zones test now also greps baselines.json. 247 keys, 0 declared; check on that
run's measures leaves only Brasscap Mesa's ledger, which meta ZL34 bisects.
