import { Color } from 'three';
import type { ToonLook } from '@wildshard/engine/render/families/toon';
import type { ToonLightingRow } from '@wildshard/format/toonLighting';
import type { LookStyle } from '@wildshard/format/lookStyle';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';

function createLighting(row: ToonLightingRow['initial']) : { uToonLift: { value: Color; }; uToonRim: { value: Color; }; uCloudShadow: { value: number; }; uToonNight: { value: number; }; uSeaLevel: { value: number; }; uCloudTime: { value: number; }; } {
  return { uToonLift: { value: new Color(...row.uToonLift) }, uToonRim: { value: new Color(...row.uToonRim) },
    uCloudShadow: { value: row.uCloudShadow }, uToonNight: { value: row.uToonNight },
    uSeaLevel: { value: row.uSeaLevel }, uCloudTime: { value: row.uCloudTime } };
}
const lighting = new Map<string, ReturnType<typeof createLighting>>();
/** Session-called admission. Sky, terrain, streamed plants and held meshes share this row identity. */
export function toonLighting(row: ToonLightingRow): ReturnType<typeof createLighting> {
  let state = lighting.get(row.id);
  if (state === undefined) { state = createLighting(row.initial); lighting.set(row.id, state); }
  return state;
}
/** Resolve an admitted lighting id, refusing a client that skipped preparation. */
export function toonLightingOf(id: string): ReturnType<typeof createLighting> {
  const state = lighting.get(id);
  if (state === undefined) throw new Error(`Toon lighting requires admission: ${id}`);
  return state;
}
/** Platform material binding; the host owns the follow, never a shard callback. */
export function followToonLighting(id: string, look: ToonLook): () => void {
  const u = toonLightingOf(id), t = look.uniforms;
  return () => { t.famToonLift.value.copy(u.uToonLift.value); t.famToonRim.value.copy(u.uToonRim.value);
    t.famToonCloud.value.x = u.uCloudShadow.value; t.famToonWater.value.x = u.uSeaLevel.value; t.famToonTime.value = u.uCloudTime.value; };
}

/*
 * HOST-AUDIT HA7 (G5; format 0.110): a toon look may name no `lighting` of its own and then takes the `look/look`
 * style's `toon` lighting preset (the `ha7-look-style` repair writes the old row's lift, rim, cloud shadow and night
 * there). The held arms and a `streamed-cover` stage may name none either, and then follow the look's. Read loosely:
 * the pinned format may still say every one names its own, and one that does reads as before.
 */
type Lighting = NonNullable<LookStyle['lighting']>;
type Initial = ToonLightingRow['initial'];
type Rgb = Initial['uToonLift'];
type Param = number | readonly number[] | undefined;
/** The product reads the shard's toon lighting needs. */
export type ToonLightingSource = Pick<ShardFolder, 'has' | 'section' | 'shardfile' | 'slug'>;
/** The id prefix the style's toon preset is admitted under, one per shard (`look.style.toon:<slug>`): the preset names
 *  none, every reader of a shard shares one state, and two shards never share theirs (Codex HA7 r1). */
export const STYLE_TOON_LIGHTING = 'look.style.toon';
/** What the preset leaves to the engine: no sea (far below any world) and the cloud clock at its start, the two numbers
 *  the repair drops; a param the preset leaves out lights nothing. */
const STYLE_TOON_DEFAULTS: Readonly<Initial> = Object.freeze<Initial>({ uToonLift: [0, 0, 0], uToonRim: [0, 0, 0], uCloudShadow: 0, uToonNight: 0,
  uSeaLevel: -10000, uCloudTime: 0 });
const rgbOf = (value: Param, fallback: Readonly<Rgb>): Rgb =>
  typeof value === 'number' ? [value, value, value] : value?.length === 3 ? [value[0] ?? 0, value[1] ?? 0, value[2] ?? 0] : [fallback[0], fallback[1], fallback[2]];
const scalarOf = (value: Param, fallback: number): number => typeof value === 'number' ? value : fallback;

/** The toon lighting row a shard's (`owner`, its slug) style `toon` preset stands for; none for any other lighting. */
export function styleToonLighting(model: Lighting | undefined, owner: string): ToonLightingRow | undefined {
  if (model === undefined || !('preset' in model) || model.preset !== 'toon') return undefined;
  const params: Readonly<Record<string, Param>> = model.params ?? {}, d = STYLE_TOON_DEFAULTS;
  return { id: `${STYLE_TOON_LIGHTING}:${owner}`, initial: { uToonLift: rgbOf(params['lift'], d.uToonLift), uToonRim: rgbOf(params['rim'], d.uToonRim),
    uCloudShadow: scalarOf(params['cloudShadow'], d.uCloudShadow), uToonNight: scalarOf(params['night'], d.uToonNight),
    uSeaLevel: d.uSeaLevel, uCloudTime: d.uCloudTime } };
}

/** A toon look's lighting: its own, else the style's toon preset. Neither is refused by name. */
export function toonLightingRow(own: ToonLightingRow | undefined, model: Lighting | undefined, owner: string): ToonLightingRow {
  const row = own ?? styleToonLighting(model, owner);
  if (row === undefined) throw new Error('look/toon names no lighting, and look/look style.lighting is not the toon preset');
  return row;
}

/** An authored lighting row or id, refused when it takes an id the engine keeps for style presets (Codex HA7 r3: a
 *  page's lazy sword reads authored rows the format never sees). */
function authored<Row extends ToonLightingRow | string | undefined>(own: Row): Row {
  const id = typeof own === 'string' ? own : own?.id;
  if (id?.startsWith(`${STYLE_TOON_LIGHTING}:`) === true) throw new Error(`Toon lighting ${id} takes an id the engine keeps for style presets`);
  return own;
}

/** `look/toon`'s own lighting row, when the shard has the section and it names one. */
function lookToonLighting(product: ToonLightingSource): ToonLightingRow | undefined {
  return authored(product.has('look/toon') ? product.section('look/toon').lighting : undefined);
}

/** The shard's toon lighting: `look/toon`'s own, else the style's toon preset (`toonLightingRow`). */
export function shardToonLighting(product: ToonLightingSource): ToonLightingRow {
  return toonLightingRow(lookToonLighting(product), product.shardfile.look.style?.lighting, product.slug);
}

/** A held look's lighting. While `look/toon` names its own, the arms' own, else the look's (as before). Once the shard's
 *  toon light is the style's preset, the arms follow that one light even if they still name a row: a page's lazy sword
 *  reads the authored arms rows, which may keep it, and a second state would never see the sky or the sea level. */
export function ownOrShardToonLighting(own: ToonLightingRow | undefined, product: ToonLightingSource): ToonLightingRow {
  authored(own);
  const look = lookToonLighting(product);
  if (look !== undefined) return own ?? look;
  return styleToonLighting(product.shardfile.look.style?.lighting, product.slug) ?? own ?? shardToonLighting(product);
}

/** A streamed cover's lighting id, as the held arms' (`ownOrShardToonLighting`). The style's preset is admitted here, so a
 *  cover in a shard whose look admitted nothing still finds its state (Codex HA7 r1). */
export function coverToonLighting(own: string | undefined, product: ToonLightingSource): string {
  authored(own);
  const look = lookToonLighting(product);
  if (look !== undefined) return own ?? look.id;
  const preset = styleToonLighting(product.shardfile.look.style?.lighting, product.slug);
  if (preset !== undefined) { toonLighting(preset); return preset.id; }
  return own ?? shardToonLighting(product).id;
}
