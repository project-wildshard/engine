/**
 * The shardfile loader's water surfaces (SHARD-PLATFORM SF15a, SF9d's declarations): each declared body drawn once at
 * its rest surface under `root`, owned by `scope`. The swim / wade port is `shardfileWater` (the motor); this is only the
 * visible surface, so a level never gets a second water from an engine pond bootstrap. A pool is its circle or polygon,
 * a stream a ribbon through its points at their levels, the sea a cell-wide plane. The surface is `materials.get('water')`
 * when the look declares one, else the default water surface (`defaultWaterMaterial`, LF1-3: a no-runtime shard has no client
 * plan to draw a graph surface, so this is its pond); a graph surface that declares `stages.outline` draws its hull
 * through `outline` (`clientMaterials().outline`). A pool that declares its `surface` (TEMPLATES-CLEANROOM M4.6) draws
 * that instead: a planar mirror on the desktop tier (`reflectingWater.ts`), the default surface in its tint and Fresnel
 * otherwise.
 */
import { BufferAttribute, BufferGeometry, CircleGeometry, DoubleSide, Mesh, MeshStandardMaterial, PlaneGeometry, Shape, ShapeGeometry, Vector2, type Material, type Object3D } from 'three';
import type { Scope } from '@wildshard/engine/app/scope';
import { patchShader } from '@wildshard/engine/render/shaderPatches';
import type { ShardWater } from '@wildshard/format/water';
import type { WaterFall } from '@wildshard/format/waterMotion';
import { waterLevelDriver, type WaterClock } from '@wildshard/engine/world/water/levelDriver';
import type { PoolSurface } from '@wildshard/format/pool-surface';
import { TIER } from '@wildshard/engine/core/tier';
import { mirrorPool } from './reflectingWater';
import type { GraphOutlineHook } from './clientGraphs';
import type { FeatureRowInput } from '../../../shared/game/shardfile/engineFeatureRow';

/** the cell edge (500 m) a sea plane covers */
const CELL = 500;

function streamRibbon(body: Extract<ShardWater[number], { kind: 'stream' }>): BufferGeometry {
  const half = body.width / 2, n = body.points.length, positions = new Float32Array(n * 6), indices: number[] = [];
  body.points.forEach((p, i) => {
    const a = body.points[Math.max(0, i - 1)] ?? p, b = body.points[Math.min(n - 1, i + 1)] ?? p;
    const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz) || 1, nx = -dz / length * half, nz = dx / length * half;
    positions.set([p.x + nx, p.level, p.z + nz, p.x - nx, p.level, p.z - nz], i * 6);
    if (i > 0) { const l = (i - 1) * 2; indices.push(l, l + 2, l + 1, l + 1, l + 2, l + 3); }
  });
  const geometry = new BufferGeometry(); geometry.setAttribute('position', new BufferAttribute(positions, 3)); geometry.setIndex(indices); geometry.computeVertexNormals();
  return geometry;
}

function surface(body: ShardWater[number]): BufferGeometry {
  if (body.kind === 'stream') return streamRibbon(body);
  if (body.kind === 'sea') { const g = new PlaneGeometry(CELL, CELL); g.rotateX(-Math.PI / 2); g.translate(0, body.level, 0); return g; }
  const shape = body.shape;
  if (shape.kind === 'circle') { const g = new CircleGeometry(shape.radius, 24); g.rotateX(-Math.PI / 2); g.translate(shape.x, body.level, shape.z); return g; }
  // ShapeGeometry lies in x/y; rotating −90° about x maps y → −z, so the outline is drawn with z negated
  const outline = new Shape(shape.points.map(([x, z]) => new Vector2(x, -z)));
  const g = new ShapeGeometry(outline); g.rotateX(-Math.PI / 2); g.translate(0, body.level, 0); return g;
}

/** The declared bodies left for `installClientWater`: a body the client plan's `world.water` feature draws (its own graph
 *  surface: one zone's lowered sea is its ocean) gets no plain stand-in plane (CO1: the template's translucent grey plane
 *  sat at the same level over one zone's ocean and showed through as hard-edged pale-lavender patches over the lagoon). */
export function undrawnWater(water: ShardWater, features: readonly FeatureRowInput[]): ShardWater {
  const drawn = new Set(features.flatMap(row => row.kind === 'world.water' ? row.rows.map(body => body.id) : []));
  return water.filter(body => !drawn.has(body.id));
}

/** The default surface's look, after three's standard lighting (`outgoingLight`) and before its output: a view-space
 *  normal rippled from world position (faded with distance, so far water stays flat and does not shimmer), reflected
 *  into a sky made from the shard's own light (its fog colour at the horizon, its hemisphere's sky colour above, its key
 *  light's glint), Fresnel-weighted; the alpha rises with the Fresnel, so water looked into shows its bed. */
const waterGlsl = (base: string, power: string, ripple: string, alpha: boolean): string => `{
  vec3 wsV = normalize(vViewPosition), wsUpV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  vec2 wsP = vWsWaterWorld.xz * ${ripple};
  float wsFade = 1.0 / (1.0 + length(vViewPosition) * 0.06);
  vec2 wsSlope = vec2(sin(wsP.x * 1.7 + sin(wsP.y * 0.9) * 1.3) + 0.6 * sin(wsP.y * 2.3 + wsP.x * 0.6),
    cos(wsP.y * 1.9 + sin(wsP.x * 1.1) * 1.2) + 0.5 * cos(wsP.x * 2.9 - wsP.y * 0.7)) * 0.045 * wsFade;
  vec3 wsN = normalize((viewMatrix * vec4(normalize(vec3(-wsSlope.x, 1.0, -wsSlope.y)), 0.0)).xyz);
  vec3 wsR = reflect(-wsV, wsN);
  vec3 wsHorizon = vec3(0.62, 0.66, 0.7), wsZenith = vec3(0.32, 0.42, 0.58);
  #if NUM_HEMI_LIGHTS > 0
    wsZenith = hemisphereLights[ 0 ].skyColor;
  #endif
  #ifdef USE_FOG
    wsHorizon = fogColor;
  #endif
  vec3 wsWaterSky = mix(wsHorizon, wsZenith * 0.7, smoothstep(0.0, 0.35, dot(wsR, wsUpV))) * 0.85;
  #if NUM_DIR_LIGHTS > 0
    float wsSun = max(dot(wsR, directionalLights[ 0 ].direction), 0.0);
    wsWaterSky += directionalLights[ 0 ].color * (pow(wsSun, 600.0) * 2.5 + pow(wsSun, 10.0) * 0.3);
  #endif
  float wsFres = ${base} + (1.0 - ${base}) * pow(1.0 - clamp(dot(wsN, wsV), 0.0, 1.0), ${power});
  outgoingLight = mix(outgoingLight, wsWaterSky, wsFres);
  ${alpha ? 'diffuseColor.a = mix(diffuseColor.a, 1.0, wsFres);' : ''}
}
`;
const DEFAULT_WATER_GLSL = waterGlsl('0.22', '3.0', '1.0', true);
const glslFloat = (n: number): string => n.toFixed(4);

/** The default water surface (LF1-3) for a declared body the look gives no `water` material: three's standard material
 *  (so the engine's fog, shadow and light patches apply as to any other) with a deep tint, a sky reflection and a Fresnel
 *  alpha. One material, one program, for every such body; it reads only light the scene already has. */
export function defaultWaterMaterial(): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ color: 0x1b2836, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.7, depthWrite: false });
  material.name = 'water-default';
  patchShader(material, 'lf13-default-water', 100, (shader): void => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWsWaterWorld;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWsWaterWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWsWaterWorld;')
      .replace('#include <opaque_fragment>', `${DEFAULT_WATER_GLSL}#include <opaque_fragment>`);
  }, { key: 'lf13-default-water' });
  return material;
}

/** M4.6: a declared surface's sky water (`reflect: 'sky'`, or `planar` on the phone tier): the default surface's program
 *  with the surface's opaque tint, Fresnel and ripple scale (its own program, keyed by those values). */
export function skyWaterMaterial(look: PoolSurface): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 0.12, metalness: 0 });
  material.color.setRGB(look.tint[0], look.tint[1], look.tint[2]);
  material.name = 'water-sky';
  const glsl = waterGlsl(glslFloat(look.fresnel[0]), glslFloat(look.fresnel[1]), glslFloat(Math.max(0.05, look.ripple.scale / 2)), false);
  const key = `m46-sky-water-${glsl.length}-${look.fresnel.join('-')}-${String(look.ripple.scale)}`;
  patchShader(material, key, 100, (shader): void => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWsWaterWorld;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWsWaterWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWsWaterWorld;')
      .replace('#include <opaque_fragment>', `${glsl}#include <opaque_fragment>`);
  }, { key });
  return material;
}

/** Draw every declared water body's surface under `root`; the scope takes the meshes, geometry and default material. */
export function installClientWater(water: ShardWater, ports: { root: Object3D; scope: Scope; materials?: ReadonlyMap<string, Material>; outline?: GraphOutlineHook; frame?: (run: (dt: number) => void) => void; clock?: WaterClock }, tier: string = TIER): readonly Mesh[] {
  if (water.length === 0) return [];
  const meshes = drawWater(water, ports, tier);
  // HOST-AUDIT HA10 (G4): a driven body's surface stands at its level on the page's water clock, the clock its swim reads
  if (ports.clock !== undefined && ports.frame !== undefined) water.forEach((body, at) => {
    const mesh = meshes[at], driver = body.kind === 'stream' || ports.clock === undefined ? undefined : waterLevelDriver(body.driver, ports.clock);
    if (mesh === undefined || driver === undefined || body.kind === 'stream') return;
    const rest = body.level, place = (): void => { mesh.position.y = driver.level() - rest; };
    place(); ports.frame?.(place);
  });
  return meshes;
}

function drawWater(water: ShardWater, ports: Parameters<typeof installClientWater>[1], tier: string): readonly Mesh[] {
  const declared = ports.materials?.get('water');
  let fallback: Material | null = null;
  const material = (): Material => declared ?? (fallback ??= ports.scope.own(defaultWaterMaterial()));
  return water.map((body) => {
    const look = body.kind === 'pool' ? body.surface : undefined;
    if (body.kind === 'pool' && look !== undefined && declared === undefined) {
      if (look.reflect === 'planar' && tier !== 'phone') {
        const pool = mirrorPool(body.shape, body.level, look);
        pool.mesh.name = `water:${body.id}`; pool.mesh.renderOrder = 1;
        ports.root.add(pool.mesh); ports.scope.onDispose(() => { pool.mesh.removeFromParent(); pool.dispose(); });
        ports.frame?.(pool.tick);
        return pool.mesh;
      }
      const sky = ports.scope.own(skyWaterMaterial(look)), mesh = new Mesh(ports.scope.own(surface(body)), sky);
      mesh.name = `water:${body.id}`; mesh.receiveShadow = true; mesh.castShadow = false; mesh.renderOrder = 1;
      ports.root.add(mesh); ports.scope.onDispose(() => { mesh.removeFromParent(); });
      return mesh;
    }
    const drawn = material(), mesh = new Mesh(ports.scope.own(surface(body)), drawn);
    mesh.name = `water:${body.id}`; mesh.receiveShadow = true; mesh.castShadow = false; mesh.renderOrder = 1;
    ports.root.add(mesh); ports.scope.onDispose(() => { mesh.removeFromParent(); });
    ports.outline?.(mesh, drawn, ports.scope);
    return mesh;
  });
}

/** The centre of a declared body's surface, for a fall that pours straight down into it. */
function bodyCentre(body: ShardWater[number]): readonly [number, number] | undefined {
  if (body.kind === 'stream') { const mid = body.points[Math.floor(body.points.length / 2)]; return mid === undefined ? undefined : [mid.x, mid.z]; }
  if (body.kind === 'sea') return undefined;
  if (body.shape.kind === 'circle') return [body.shape.x, body.shape.z];
  const n = body.shape.points.length;
  return n === 0 ? undefined : [body.shape.points.reduce((sum, [x]) => sum + x, 0) / n, body.shape.points.reduce((sum, [, z]) => sum + z, 0) / n];
}

/** HOST-AUDIT HA10 (G5): a fall's sheet, its lip to its foot, its width across the way it pours. A fall that drops
 *  straight down faces the body it feeds (its width across the line to that body's centre), else spans x. */
export function fallSheet(row: Pick<WaterFall, 'from' | 'to' | 'width' | 'feeds'>, water: ShardWater = []): BufferGeometry {
  const [x0, y0, z0] = row.from, [x1, y1, z1] = row.to, fed = water.find(body => body.id === row.feeds), centre = fed === undefined ? undefined : bodyCentre(fed);
  let dx = x1 - x0, dz = z1 - z0;
  if (Math.hypot(dx, dz) < 0.01) [dx, dz] = centre === undefined ? [0, 1] : [centre[0] - x0, centre[1] - z0];
  const length = Math.hypot(dx, dz) || 1, half = row.width / 2, ax = -dz / length * half, az = dx / length * half;
  const positions = new Float32Array([x0 + ax, y0, z0 + az, x0 - ax, y0, z0 - az, x1 + ax, y1, z1 + az, x1 - ax, y1, z1 - az]);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2));
  geometry.setIndex([0, 2, 1, 1, 2, 3]);
  geometry.computeVertexNormals();
  return geometry;
}

/** HA10: draw every declared fall as a two-sided sheet of the look's water (the default surface when it has none). */
export function installClientFalls(falls: readonly WaterFall[], water: ShardWater, ports: { root: Object3D; scope: Scope; materials?: ReadonlyMap<string, Material> }): readonly Mesh[] {
  if (falls.length === 0) return [];
  const material = ports.materials?.get('water') ?? ports.scope.own(defaultWaterMaterial());
  return falls.map(row => {
    const mesh = new Mesh(ports.scope.own(fallSheet(row, water)), material);
    mesh.name = `fall:${row.id}`; mesh.castShadow = false; mesh.renderOrder = 1;
    // a sheet is seen from both sides; a shared look material keeps its own side
    if (material.side !== DoubleSide && ports.materials?.get('water') === undefined) material.side = DoubleSide;
    ports.root.add(mesh); ports.scope.onDispose(() => { mesh.removeFromParent(); });
    return mesh;
  });
}
