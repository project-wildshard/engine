# Cook-ahead red: a re-judge cooked the copy at a raw cook's key

- Cook-ahead went red at 95ac0cef17 and stayed red through 3cba0871a8: `Cook output differs` for open-plot-desert-ruin
  (0.0.2) and open-plot-thin-ice (0.0.3) at cook 1.37.0 828bb2a7. No WASM-HOST change made it: a validator move left
  both production heads' indexes without its admission row, and the worker cooked them again from their API copies.
- The cook is deterministic: a raw cook of desert-ruin at main gives the live index's digest (6c14eaa2) byte for byte;
  its copy gives bc35a317 (other cook.json, discovery.json, one part, the server pack). CM5 (1998427f7) lets a raw cook
  hold the key for a head with a copy, so a re-judge must cook the same way. It now follows the held index's provenance
  (`source: 'copy'`, else the raw), and the reuse canary follows its donor's. Guard: a worker test re-judges a held raw
  cook under a new validator with a copy listed.
