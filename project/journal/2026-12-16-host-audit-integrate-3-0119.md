# HOST-AUDIT integrate-3: the engine's 0.119 trial branch

Lane integrate-3. `plan/int-0119` stacks on `plan/int-0118`. The one
format patch moves to format `plan/int-0119` c2403545 (pine-elites-5's
elites home, ha15-3's species row `sim`) before their readers:
pine-elites-5 338bfb406, ha15-3 8346abadb and c707f4c18. Their own
patch commits and lock edits are dropped. Record: meta
W4-integrate.md, "integrate-3".

Fix for pine-elites-5: format 47f6be6c lets `population.elites` name
no file, and the host's `readEliteFeature(product, row.file)` took only
a string (TS2345 at the 0.119 patch). It takes `string | undefined`;
`productEliteRows` already reads the home or refuses with no file.

Cook record: the 0.119 patch moves the cook hash again (deccfd to
bda7af); the golden cook is unchanged, so 1.42.0 records same-output.
