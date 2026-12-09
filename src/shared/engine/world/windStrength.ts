/**
 * The legacy tree / undergrowth sway strength (`uWindStrength`, 1 = a calm day), a plain box with no renderer
 * edge: TreeFactory's shaders read it as a uniform and the world's one Wind (worldWind.ts) writes it every update, so a
 * renderer-free host can load the Wind without the shader patches in wind.ts.
 */
export const windStrength = { value: 1.0 };
