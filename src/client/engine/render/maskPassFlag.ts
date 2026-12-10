/** HOST-AUDIT HA7 (G5): whether a mask pre-pass (`graph/glslPost.ts` `GraphMaskPrepass`) is drawing. Its draws stand in
 *  mask materials for a moment, so a draw guard that judges a draw by its material lets them through unchanged. Its own
 *  module so a guard reads it without loading the post passes. */
let drawing = false;
export function drawingMaskPass(): boolean { return drawing; }
export function setDrawingMaskPass(on: boolean): void { drawing = on; }
