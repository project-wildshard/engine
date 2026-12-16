# int-polish: the 0.118 trial's slow test files, split

Lane int-polish, 2026-12-16.

integrate-3 flagged `host-ruler.test` at 9.7 s locally: CI runs about
five times slower than this MacBook, and a test file over 60 s on
main's CI goes red (J295), so x5 must stay under 50 s. I timed every
test file the int-0118 range adds or changes, one at a time (two
workers, nice 10, load 6 to 9), and split what sat over 8 s where a
split is possible. Every assertion stays; only the files move.

- `host-ruler.test` (9.4 s, 28 tests) is three files: the closure and
  CLI (5.3 s, 7), `host-ruler-rules` for the shell, format and
  register (3.1 s, 14), `host-ruler-inventory` for options and the
  inventory (4.5 s, 7). Each parses the tree once more, which is the
  price; the CLI test alone is 3.4 s. Both new files read pine-hollow,
  so `test-folders.json` names them.
- `isolated-engine-declarations` (10.2 s, 200 tests) was over the line
  too: its range change is two lines, but the file is the range's. VB10
  merged the files for one shared parse; two halves keep that within
  each (4.4 s, 70; 5.7 s, 130).
- `environment-brain-saves` (9.6 s) is two plays: the across save
  (8.3 s alone) and the trillionth-off catch (2.8 s, now
  `environment-brain-saves-off`).

The across save, `groups-runner-saves`/`-world` (8.3, 8.2 s) and
`hunt-trample-saves`/`-world` (8.2 s) stay over 8 s: each is one play
a file already (J295), one test, and a play cannot be cut without
changing it. x5 is about 42 s, under the line. Their owner (HA17)
would have to make the plays shorter to go further.
