import * as THREE from 'three';
import { ColourRampFog } from '@wildshard/engine/world/Atmosphere';
import type { Scope } from '@wildshard/engine/app/scope';
import type { LookStrategy, TerrainPainter, WorldLookContext } from '@wildshard/engine/render/look';
import { createOwnedGeometry } from '@wildshard/engine/models/ownedGeometry';
import { bindLowPolyMaterial } from '@wildshard/engine/world/lowpolyKit';
import { parseToonLook, type ToonLookRow } from '@wildshard/format/toonLook';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';
import { runtimeLookMaterials } from '../shardfile/runtimeFolder';
import { lentToon } from '../shardfile/lentLooks';
import type { LookStyle } from '@wildshard/format/lookStyle';
import { followToonLighting, shardToonLighting, toonLighting, toonLightingRow } from './toonLighting';
import { toonSkyBackdrop } from './toonSky';
import { daySectionWithLeftovers, daySkyRow, toonSkyOf } from '../../../shared/game/looks/daySkyInput';
import { toonLookRow } from '../../../shared/game/looks/toonLookSource';

function createState(row: ToonLookRow, style: StyleLighting, owner: string) : { dayLight: { uToonLift: { value: THREE.Color; }; uToonRim: { value: THREE.Color; }; uCloudShadow: { value: number; }; uToonNight: { value: number; }; uSeaLevel: { value: number; }; uCloudTime: { value: number; }; }; rampFog: ColourRampFog; } { return { dayLight: toonLighting(toonLightingRow(row.lighting, style, owner)), rampFog: new ColourRampFog(row.fog) }; }
type StyleLighting = LookStyle['lighting'] | undefined;
const states = new Map<string, ReturnType<typeof createState>>();
/** A prepared look's key: its shard and its id, so two shards sharing a look id keep their own light (Codex HA7 r2). */
const stateKey = (owner: string, id: string): string => JSON.stringify([owner, id]);
/** Row admission happens in render setup, before any native material or stream is built. A look naming no lighting
 *  takes the `look/look` style's toon preset (HOST-AUDIT HA7, `toonLightingRow`). */
export function prepareToonLook(input: unknown, style?: StyleLighting, owner = ''): ReturnType<typeof createState> {
  const row = parseToonLook(input);
  const key = stateKey(owner, row.id);
  let state = states.get(key);
  if (state === undefined) { state = createState(row, style, owner); states.set(key, state); }
  return state;
}
/** Resolve the product's prepared toon state. Missing render setup refuses. */
export function toonLookState(product: ShardFolder): ReturnType<typeof createState> {
  const row = toonLookRow(product), state = states.get(stateKey(product.slug, row.id));
  if (state === undefined) throw new Error(`Toon look requires render preparation: ${row.id}`);
  return state;
}
/** A host-owned follow for a lent graph id; authors supply no update callback. */
export function followToonLook(product: ShardFolder, look: string): () => void {
  return followToonLighting(shardToonLighting(product).id, lentToon(look));
}

interface GroundLoan { readonly ground: THREE.Material; readonly slab: THREE.Material; readonly follow: () => void }
async function prepareGround(context: WorldLookContext, product: ShardFolder, row: ToonLookRow): Promise<GroundLoan> {
  const g = row.ground;
  const { materials, toon } = await runtimeLookMaterials(context, product.shardfile, true, [g.materials.ground, g.materials.slab, ...Object.values(g.kit)]);
  const ground = materials.get(g.materials.ground), slab = materials.get(g.materials.slab);
  if (ground === undefined || slab === undefined) throw new Error('Toon ground lacks its graph materials');
  for (const [variant, id] of Object.entries(g.kit)) {
    const material = materials.get(id);
    if (material === undefined) throw new Error(`Toon ground lacks kit graph: ${id}`);
    bindLowPolyMaterial(context.sky, variant, material, context.scope);
  }
  return { ground, slab, follow: followToonLighting(toonLightingRow(row.lighting, product.shardfile.look.style?.lighting, product.slug).id, toon) };
}

/** HOST-AUDIT HA6: the toon look with the sky a `world/days` row's toon dome carries, when it carries one. */
function toonSkyRow(product: Pick<ShardFolder, 'has' | 'section'>, row: ToonLookRow): ToonLookRow {
  const day = product.has('world/days') ? daySkyRow(daySectionWithLeftovers(product), 'toon') : undefined;
  return day === undefined ? row : parseToonLook({ ...row, sky: toonSkyOf(day, row.sky) });
}

/** HOST-AUDIT HA7 (lane ha7-5): what the look draws from its row, whichever home the row came from: the ramp fog, the
 *  shadow rig, the ground's files and materials, and the sky the backdrop builds (its day the `world/days` row's). */
export function drawnToonLook(product: Pick<ShardFolder, 'has' | 'section'>, row: ToonLookRow): Pick<ToonLookRow, 'fog' | 'shadows' | 'ground' | 'sky'> {
  return { fog: row.fog, shadows: row.shadows, ground: row.ground, sky: toonSkyRow(product, row).sky };
}

/** Client-only toon look from its `look/look` rows, else its admitted `look/toon` section (HA7, `toonLookRow`). All rendering hooks are owned here.
 * The terrain painter decodes the existing baked ground/slab and never regenerates terrain at runtime. */
export function toonLook(product: ShardFolder): LookStrategy {
  const row = toonLookRow(product), state = prepareToonLook(row, product.shardfile.look.style?.lighting, product.slug);
  const loans = new WeakMap<Scope, GroundLoan>();
  const painter: TerrainPainter = { build: async (terrain, field, scope) => {
    await field.ready();
    const loan = loans.get(scope);
    if (loan === undefined) throw new Error('Toon ground requires its prepared materials');
    const grid = createOwnedGeometry(product.url(row.ground.files.ground)), walls = createOwnedGeometry(product.url(row.ground.files.slab));
    await Promise.all([product.file(row.ground.files.ground).then(bytes => grid.load(bytes)), product.file(row.ground.files.slab).then(bytes => walls.load(bytes))]);
    terrain.mesh = new THREE.Mesh(grid.take(), loan.ground);
    terrain.mesh.receiveShadow = true; terrain.mesh.castShadow = true; terrain.mesh.onBeforeRender = loan.follow;
    terrain.group.add(terrain.mesh);
    const sides = new THREE.Mesh(walls.take(), loan.slab); sides.receiveShadow = true; terrain.group.add(sides);
  } };
  return { mode: 'extend', chain: 'clean', compose: c => ({ chain: c.engineChain('clean') }),
    fog: state.rampFog.model(row.fog.order), fogControl: state.rampFog.control, shadows: row.shadows,
    backdrop: toonSkyBackdrop(product, toonSkyRow(product, row), state.rampFog), terrainPainter: painter,
    prepareWorld: async context => { loans.set(context.scope, await prepareGround(context, product, row)); context.scope.onDispose(() => { loans.delete(context.scope); }); },
  };
}
