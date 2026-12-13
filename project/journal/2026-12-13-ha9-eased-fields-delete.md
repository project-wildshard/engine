# HA9: the eased weather fields go, engine half (lane post145)

> Written by: Claude (post145, HOST-AUDIT).

The client plan's `weather.fields` was the last host for HA9's eased fields. Dunes r16 named it. Dunes r19 and
Glowfen r16 write the same fields from a `world/weather` row's climate channel, and v0.1.145 took Dunes r16 out of
the release files. So the delete waited only on rule 11.

Rule 11 checked every head the API serves, not only the grid's 27. The HA29 lesson was proof-stranger r3, a
non-grid original on format 0.101. The 29 distinct live, staging and preview heads include proof-stranger r3 and
script-demo r5. release-prod-play's player ran on this tree and advanced all 29 by 600 room ticks. A scan of every
restored file found no head naming `weather.fields` or `weather.eased-fields`. The scan was checked against Dunes
r16, where it finds the kind in client/plan and server/plan.

What goes: `weatherFields.ts`, the plan table's entry and its quest check, the capture's `settle` step (it now
refuses by name), and the `EasedFields` class (`easeField` stays: the boss storm and the body boss use it). A plan
that still names the kind is refused by name, beside FP43's `population.homes`, so this typechecks on format 0.112
and on the format delete. The register moves its two rows to `dropped`.

The format half (the kind, the capture option, the side, the deprecation) waits for the format release that takes it.
`ha9-weather-climate` stays a chain step so the chain id holds.
