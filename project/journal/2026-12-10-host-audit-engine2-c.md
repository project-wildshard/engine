# HOST-AUDIT, second engine lane, third session (2026-12-10, lane ha-engine2)

Phase A's leftovers (HA5, HA27, HA3, HA2's D check) and a check of
HA16's done-when, beside `ha-engine` (releases, the format pin). Started
04:19 UTC; engine main freezes at 12:00 for the v0.1.135 cut.

## HA5: the server grapple loads only where a zone declares it

- `simulation.ts` imported `installDeclaredGrapple`, which imported the
  grapple tool statically, so every data cell's server loaded the tool.
  A sim builds synchronously, so the load moves one step earlier:
  `prepareSimMechanics(shard)` (`shardfile/simMechanics.ts`) imports the
  tool only when a `state/modes` grapple row carries its profile and
  hooks, and the host lends it as `ShardfileSimPorts.mechanics`. Named
  for mechanics, so the next declared host loads the same way.
- The three hosts that build a sim prepare first: `openDataCell`, the
  bake worker, `ring-step-paths`. The decision harness does too.
- A declared grapple with no prepared host refuses by name rather than
  install nothing quietly: a host that forgot the step finds out at once.
- The native `grapple` assembly case is already async; it now imports
  the tool inside its own case.
- The host ruler refused any `import()` in `nativeAssemblyHosts.ts`. It
  now reads one shape, `const { a } = await import('x')`, as that
  case's own imports; any other shape still refuses.
