# WASM-HOST core lane (opus-wasm-core): H0, H2b, H7, H25, H8

## H0: the boundary bench, read

- The calibration's Wasm part (`src/client/engine/calibrate/wasm.ts`) now has its own page,
  `calibration/wasm.html`, driven by `src/scripts/wasm-bench.ts` on headless Chromium, headless
  WebKit or the booted Simulator's Safari (it posts its reading back, so Safari needs no driver).
  The full calibration needs the GPU sweep and a two-minute preheat for numbers H0 does not use.
- It reads the installed pins (`out/<slug>`), not the catalogue: every v1 decision module and,
  new, every v2 module with its admitted lane. Views time `ws_view`; projections time the real
  `ReturnProjectionV2.project` over the shipped row, on the signals that answer an empty frame.
- Surprise: seven of eleven v1 decision modules trap on the bench's synthetic tick (the ONE-FORMAT
  boss decisions need their actor rows), and two of five Nalati projections answer no signal on
  an empty frame. The readings say so per row rather than invent inputs.
- The readings and the decision rules are in meta `docs/plans-jake/support/wasm-host/`.
