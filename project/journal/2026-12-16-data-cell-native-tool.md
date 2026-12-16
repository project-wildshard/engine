# A grid data cell holds a kit whose items carry its claw

Lane f114-nine-grid, 2026-12-16.

A headless look at staging Nine r22 (sdk 0.10.16, `items` on) logged
`[grid] nine-dragon-stack's declared kit refused Error: Native tools
require runtime-owned items`, and boot stopped at "finish". With
`items` on, Nine's item rows carry `tool.fei-zhua`: `action: null`
(a native tool) and family `nine-dragon-stack.fei-zhua`, a shard
family. In the grid Nine enters as a data cell, and
`enterDataCellKit` installs its items with the kit families and no
`contexts`, so `installDeclaredItems` refused the whole kit.

The brief guessed the fix was to own the cell's items as runtime
(`contexts: 'runtime'`, as the retained page path does). That only
moves the refusal: the next line would be `Unresolved item family
nine-dragon-stack.fei-zhua`. A shard family is registered only by a
runtime, and a data cell has none. The native controller for that
row already exists in the cell, though: `installDataCellGrapple`
builds the declared grapple's claw from the `state/modes` grapple
row as a `GrappleTool` with the same id (`tool.<row>`), framed by
the item row's own equipment presentation.

So the installer gains a `claimed` port: tool rows another owner on
the page builds. They stay in the parsed items (the arms and the
loadout name them), but get no family, model, runtime or input
binding there. The data cell claims the row its declared grapple's
claw is (`declaredGrappleItem`, in shared/game/grapple/declared.ts,
beside `declaredGrappleToolId`, moved there from the client so the
kit chunk need not load the claw's module to name it). Any other
native tool still refuses, by the same message.

I checked the real r22 `combat/items` and `state/modes` sections in
the local Nine build: unclaimed, they refuse; with the claw claimed,
jian is the primary and no tool is built. The claw comes from the
grapple row, `fei-zhua` -> `tool.fei-zhua`.

Tests in data-cell-kit.test.ts: two cells, each its own page, enter
a kit whose items hold the grapple's native tool. Each holds the
lever, registers only its declared context, binds nothing for the
claw's row, and hands its entry's kit to the claw builder once. A
cell whose native tool no grapple claims still refuses. The first
fails without the claim.
