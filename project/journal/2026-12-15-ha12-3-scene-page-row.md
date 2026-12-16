# ha12-3: the engine installs `world.scene-page`

The format's generic `world.scene-page` row (0.118, lane ha12-3) names the
same page document as `world.forest-page`, its cave as `interior`. The
engine registers it beside the old row at the same phase and ranks and
runs the same installers; `interiorOf` reads either word. The admission
checks and the tiled-scene driver's skip treat the two rows alike.

Proof: `scene-page-row.test.ts` runs both rows through the installers with
recording ports and compares every drawing input, call by call (pixel
diffs drift with the dev camera, ha7). It ran red before the change.

The row is typed engine-side (`ScenePageRow` in `engineFeatureRow.ts`, as
the derived quest rows are), so this builds and its test passes on the
0.116 pin and on format plan/ha12-3 (f31f0274) alike: on 0.116 the
format refuses the row before the engine sees it.
