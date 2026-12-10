/**
 * A shard's own post graph as one pass of the engine's composer (SHARD-PLATFORM SF59 step 4), drawn by its classic GLSL
 * program (nine-fix NF18: the node runtime's `GraphPostPass` it replaces). Each frame the graph's scene input moves to the
 * composer's input buffer (and its depth input to the composer's depth texture, when the pass reads `sceneDepth`:
 * `needsDepthTexture` asks the composer for one), the scene camera's clip range feeds the depth's linearisation, and the
 * graph draws the composer's fullscreen triangle into the output buffer. The pass fades over the scene by its owner weight
 * (`compileClassicGraph(…, { weighted: true })`); at weight 0 it is disabled, so it costs nothing.
 */
import * as THREE from 'three';
import { Pass } from 'postprocessing';
import { classicMaskMaterial, GraphShaderMaterial } from './glslMaterial';
import { feedViewRay } from './viewRay';
import { setDrawingMaskPass } from '../maskPassFlag';

/** the program's uniforms by name (a host uniform absent: the graph never reads that input) */
type Uniforms = GraphShaderMaterial['uniforms'];

/** A compiled weighted post graph (`ClassicGraph.material`) as a composer pass. */
export class ClassicPostPass extends Pass {
  /** the graph's uniforms (not the material: the pass disposes its fullscreen material once, as it does any pass's) */
  private readonly graph: Uniforms;
  private readonly sceneCamera: THREE.Camera;
  private readonly readsDepth: boolean;
  /** `normal`: the normal pre-pass's target, when the graph reads `sceneNormal` */
  constructor(graph: GraphShaderMaterial, sceneCamera: THREE.Camera, readsDepth: boolean, normal: THREE.Texture | null = null) {
    super('GraphPostPass');
    if (graph.uniforms['wsWeight'] === undefined) throw new Error('material graph: a scene post pass needs a weighted post graph');
    this.graph = graph.uniforms; this.sceneCamera = sceneCamera; this.readsDepth = readsDepth;
    this.needsDepthTexture = readsDepth;
    this.fullscreenMaterial = graph;
    const normals = graph.uniforms['wsNormal'];
    if (normals !== undefined && normal !== null) normals.value = normal;
  }
  /** HOST-AUDIT HA7 (G5): the graph reads `sceneMask`, so its stack draws the mask pre-pass */
  get readsMask(): boolean { return this.graph['wsMask'] !== undefined; }
  /** the mask pre-pass's target (`GraphMaskPrepass.texture`), when the graph reads `sceneMask` */
  setMask(mask: THREE.Texture): void {
    const uniform = this.graph['wsMask'];
    if (uniform !== undefined) uniform.value = mask;
  }
  /** the stack's owner weight (0 … 1): the graph fades over the scene; 0 skips the pass */
  setWeight(w: number): void {
    const weight = this.graph['wsWeight'];
    if (weight !== undefined) weight.value = Math.min(1, Math.max(0, w));
    this.enabled = w > 0;
  }
  override setDepthTexture(depthTexture: THREE.Texture): void {
    const depth = this.graph['wsDepth'];
    if (depth !== undefined) depth.value = depthTexture;
  }
  override render(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget | null, outputBuffer: THREE.WebGLRenderTarget | null): void {
    const scene = this.graph['wsScene'];
    if (inputBuffer !== null && scene !== undefined) scene.value = inputBuffer.texture;
    const camera = this.sceneCamera;
    if (this.readsDepth && camera instanceof THREE.PerspectiveCamera) {
      const near = this.graph['wsDepthNear'], far = this.graph['wsDepthFar'];
      if (near !== undefined) near.value = camera.near;
      if (far !== undefined) far.value = camera.far;
    }
    feedViewRay(this.graph, camera);
    renderer.setRenderTarget(this.renderToScreen ? null : outputBuffer);
    renderer.render(this.scene, this.camera);
  }
}

/**
 * The normal pre-pass a post stack pays once when a pass reads `sceneNormal` (SF59 (2b)): the scene again with packed
 * view-space normals into its own target (no background, the shadow maps not redrawn); `texture` is what the passes'
 * `normal` input reads. Swaps no buffer.
 */
export class GraphNormalPrepass extends Pass {
  readonly target: THREE.WebGLRenderTarget = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: true });
  private readonly normals = new THREE.MeshNormalMaterial();
  constructor(scene: THREE.Scene, camera: THREE.Camera) {
    super('GraphNormalPrepass', scene, camera);
    this.needsSwap = false;
  }
  get texture(): THREE.Texture { return this.target.texture; }
  override render(renderer: THREE.WebGLRenderer): void {
    const scene = this.scene, auto = renderer.shadowMap.autoUpdate, override = scene.overrideMaterial, background = scene.background;
    renderer.shadowMap.autoUpdate = false; scene.overrideMaterial = this.normals; scene.background = null;
    try { renderer.setRenderTarget(this.target); renderer.clear(); renderer.render(scene, this.camera); }
    finally { scene.overrideMaterial = override; scene.background = background; renderer.shadowMap.autoUpdate = auto; }
  }
  override setSize(width: number, height: number): void { this.target.setSize(width, height); }
  override dispose(): void { this.target.dispose(); this.normals.dispose(); super.dispose(); }
}

/**
 * HOST-AUDIT HA7 (G5): the mask pre-pass a post stack pays once when a pass reads `sceneMask`: the scene again into one RGBA
 * target (ink, glow, id, wet). A graph material draws its mask variant (`classicMaskMaterial`: its channels, 0 where it
 * writes none, with its own patches and discards), so it hides the masks behind it as the frame does. Any other opaque
 * mesh draws as no mask (0 in every channel, depth kept). Left out, as hiding nothing: a blended material that writes no
 * mask, a stock cut-out (`alphaTest`) material, and stock points, lines and sprites. No background, no shadow update;
 * the renderer's target, clear colour and every material come back. Swaps no buffer.
 */
export class GraphMaskPrepass extends Pass {
  readonly target: THREE.WebGLRenderTarget = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: true });
  /** no mask, by side: zero blending writes 0 in every channel from the opaque queue, and depth */
  private readonly none = new Map<string, THREE.MeshBasicMaterial>();
  private readonly skip = new THREE.MeshBasicMaterial({ visible: false });
  private readonly swapped: { object: THREE.Object3D & { material: THREE.Material | THREE.Material[] }; material: THREE.Material | THREE.Material[] }[] = [];
  private readonly clear = new THREE.Color();
  constructor(scene: THREE.Scene, camera: THREE.Camera) {
    super('GraphMaskPrepass', scene, camera);
    this.needsSwap = false;
  }
  get texture(): THREE.Texture { return this.target.texture; }
  /** what `material` on `object` draws as in the mask target */
  private maskOf(material: THREE.Material, mesh: boolean): THREE.Material {
    if (!material.visible) return material;
    const mask = classicMaskMaterial(material);
    if (mask !== null) return mask.writes || !material.transparent ? mask.material : this.skip;
    // a graph draw with no mask of its own (an outline hull), a blend, a cut-out or a stock non-mesh hides nothing
    if (!mesh || material instanceof GraphShaderMaterial || material.transparent || material.alphaTest > 0) return this.skip;
    if (!material.colorWrite) return material; // depth only: it writes no channel either
    const key = `${material.side}:${material.depthWrite ? 1 : 0}`;
    let none = this.none.get(key);
    if (none === undefined) {
      none = new THREE.MeshBasicMaterial({ color: 0x000000, side: material.side, depthWrite: material.depthWrite, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor,
        blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.ZeroFactor });
      this.none.set(key, none);
    }
    return none;
  }
  override render(renderer: THREE.WebGLRenderer): void {
    const scene = this.scene, shadows = renderer.shadowMap, auto = shadows.autoUpdate, needs = shadows.needsUpdate;
    const override = scene.overrideMaterial, background = scene.background, alpha = renderer.getClearAlpha();
    const target = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
    renderer.getClearColor(this.clear);
    setDrawingMaskPass(true);
    try {
      scene.traverseVisible((object) => {
        const mesh = object instanceof THREE.Mesh;
        if (!mesh && !(object instanceof THREE.Points) && !(object instanceof THREE.Line) && !(object instanceof THREE.Sprite)) return;
        const drawn = object as THREE.Object3D & { material: THREE.Material | THREE.Material[] }, material = drawn.material;
        this.swapped.push({ object: drawn, material });
        drawn.material = Array.isArray(material) ? material.map(entry => this.maskOf(entry, mesh)) : this.maskOf(material, mesh);
      });
      shadows.autoUpdate = false; shadows.needsUpdate = false; scene.overrideMaterial = null; scene.background = null;
      renderer.setRenderTarget(this.target); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, this.camera);
    } finally {
      for (const { object, material } of this.swapped) object.material = material;
      this.swapped.length = 0; setDrawingMaskPass(false);
      renderer.setClearColor(this.clear, alpha); renderer.setRenderTarget(target, face, level);
      scene.overrideMaterial = override; scene.background = background; shadows.autoUpdate = auto; shadows.needsUpdate = needs;
    }
  }
  override setSize(width: number, height: number): void { this.target.setSize(width, height); }
  override dispose(): void {
    for (const none of this.none.values()) none.dispose();
    this.none.clear(); super.dispose();
  }
}
