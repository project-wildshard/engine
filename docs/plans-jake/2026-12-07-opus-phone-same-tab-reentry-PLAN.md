# Phone re-entry in the same tab

> **State:** draft, 2026-12-07. One row, found by meta WASM-HOST H19's
> proof; not that plan's (it happens on v0.1.125, before the cutover).

> Written by: Claude (opus-wasm-server).

H19's two-player proof on staging (engine `tmp/opus-wasm-server/h19-proof.mjs`,
step 5) plays Nalati in a phone-shaped headless WebKit tab (402x874),
signs out, signs back in and enters again in the same tab. The second
entry fails:

- v0.1.125 staging (dry run): its download failed.
- v0.1.126 staging: the page closed under the proof ("page.screenshot:
  Target page, context or browser has been closed").

A fresh phone context signs in and resumes, so script progress is not
lost; only the same tab can't enter twice.

| Row | Work | Done when | State |
|---|---|---|---|
| RE1 | Second entry in one WebKit tab | WebKit tab plays twice | open 12-07 |

RE1 done when: a headless WebKit tab at 402x874 enters a zone, signs
out, signs in and enters again in the same tab on staging, with a guard
test for the cause.
