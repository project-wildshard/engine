import { readScenePages, type Interior, type PageExit, type SceneLayer, type ScenePage, type ScenePages, type ShadowRule } from '@wildshard/format/scenePages';

/**
 * HOST-AUDIT HA12 and HA13 (G1): the one reader of `world/pages`. A shard cuts its world into pages on layers stacked in
 * one column, as data; every system asks this index where a point is, never a zone's page kind.
 *
 * - A point's page is the smallest near page (ground, interior or cave) whose box holds it; its layer is the layer whose
 *   floor band holds its height. A layer can hide other layers and the sky while the player stands in it.
 * - A point is covered (under a roof: rain, strikes, the camera's ceiling and a spawn's `indoor` read it) on a page that
 *   says `indoor`, or inside an interior or a cave, which are roofed by what they are.
 * - An interior or cave brings its own light and look, mutes the weather (all of it, or the channels it names) and has
 *   its exits; a cave's mouths are where the outside reaches in.
 * - A backdrop page is drawn and never collided, and a page with `collide: false` adds nothing to the one collider set
 *   (HD39): the scene steps it names are left out of collision on every tier.
 * - A page's shadow rules pick a piece's flags by its tags; the first rule that matches wins.
 */

const NEAR_KINDS: ReadonlySet<string> = new Set(['ground', 'interior', 'cave']);

/** What the collider filter reads of a `world/scenes` step: its id, its registry rows and its repeats. */
export interface SceneStepRows { readonly id: string; readonly registry: readonly { readonly id: string }[]; readonly repeat?: readonly { readonly id: string }[] }

/** What a weather channel reads under an interior: true when the page mutes it. */
export type WeatherMute = (channel: string) => boolean;

const volume = (page: ScenePage): number => {
  const box = page.box; if (box === undefined) return Infinity;
  return (box.max[0] - box.min[0]) * (box.max[1] - box.min[1]) * (box.max[2] - box.min[2]);
};
const holds = (page: ScenePage, x: number, y: number, z: number): boolean => {
  const box = page.box;
  return box !== undefined && x >= box.min[0] && x <= box.max[0] && y >= box.min[1] && y <= box.max[1] && z >= box.min[2] && z <= box.max[2];
};

/** The `world/pages` index of one cell. An undefined section is a shard with no pages: one open ground, nothing covered. */
export class ScenePageIndex {
  readonly section: ScenePages;
  private readonly near: readonly ScenePage[];
  private readonly layers = new Map<string, SceneLayer>();
  private readonly pages = new Map<string, ScenePage>();
  private readonly sceneOwners = new Map<string, ScenePage>();

  constructor(input: unknown) {
    if (input === undefined) this.section = { layers: [], pages: [] };
    else {
      const parsed = readScenePages(input);
      if (parsed === undefined) throw new Error('Invalid world/pages section');
      this.section = parsed;
    }
    for (const layer of this.section.layers) this.layers.set(layer.id, layer);
    for (const page of this.section.pages) {
      this.pages.set(page.id, page);
      for (const step of page.scenes ?? []) if (!this.sceneOwners.has(step)) this.sceneOwners.set(step, page);
    }
    // smallest first, so a room inside a ground page answers before the ground around it
    this.near = this.section.pages.filter(page => NEAR_KINDS.has(page.kind) && page.box !== undefined).sort((a, b) => volume(a) - volume(b));
  }
  /** Whether the shard declares any page. */
  get declared(): boolean { return this.section.pages.length > 0; }
  /** One page by id. */
  page(id: string): ScenePage | undefined { return this.pages.get(id); }
  /** The near page holding the point (the smallest), or undefined outside every page. */
  pageAt(x: number, y: number, z: number): ScenePage | undefined { return this.near.find(page => holds(page, x, y, z)); }
  /** The layer whose floor band holds the height, or undefined (a shard with no layers is one open column). */
  layerAt(y: number): SceneLayer | undefined { return this.section.layers.find(layer => y >= layer.floor.min && y <= layer.floor.max); }
  /** The layers hidden while standing in `layer`, and whether the sky is. */
  hiddenBy(layer: string): { readonly layers: readonly string[]; readonly sky: boolean } {
    const row = this.layers.get(layer);
    return { layers: row?.hides ?? [], sky: row?.sky === 'hidden' };
  }
  /** Whether the point stands under cover: an `indoor` page, an interior or a cave. */
  covered(x: number, y: number, z: number): boolean {
    const page = this.pageAt(x, y, z);
    return page !== undefined && (page.indoor === true || page.kind === 'interior' || page.kind === 'cave');
  }
  /** The interior (its light, look, weather and exits) the point stands in, or undefined outdoors. */
  interiorAt(x: number, y: number, z: number): Interior | undefined { return this.pageAt(x, y, z)?.interior; }
  /** What the weather reads at the point: a channel is muted inside an interior that mutes it. */
  weatherMuteAt(x: number, y: number, z: number): WeatherMute {
    const weather = this.interiorAt(x, y, z)?.weather;
    if (weather === undefined) return () => false;
    if (weather.mute === true) return () => true;
    const muted = new Set(weather.mute);
    return channel => muted.has(channel);
  }
  /** A page's exits (none for a ground page). */
  exits(page: string): readonly PageExit[] { return this.pages.get(page)?.interior?.exits ?? []; }
  /** The exit within `reach` metres of the point on the page holding it, or undefined. */
  exitNear(x: number, y: number, z: number, reach: number): PageExit | undefined {
    const page = this.pageAt(x, y, z); if (page === undefined) return undefined;
    return this.exits(page.id).find(exit => Math.hypot(exit.at[0] - x, exit.at[1] - y, exit.at[2] - z) <= reach);
  }
  /** The far pages: drawn past the cell, never collided. */
  backdrops(): readonly ScenePage[] { return this.section.pages.filter(page => page.kind === 'backdrop'); }
  /** The `world/scenes` steps a page names that must add no collider (a backdrop, or a page with `collide: false`). */
  uncollidedScenes(): ReadonlySet<string> {
    return new Set(this.section.pages.filter(page => page.kind === 'backdrop' || !page.collide).flatMap(page => page.scenes ?? []));
  }
  /** The page that names a `world/scenes` step (the first), or undefined: a step no page names is open ground. */
  pageOfScene(step: string): ScenePage | undefined { return this.sceneOwners.get(step); }
  /**
   * The registry ids of the pieces the pages leave out of the one collider set (HD39): every registry row of an uncollided
   * step, alone and under each of the step's repeats (`<row>.<repeat>`), as both sides name a placed piece.
   */
  uncollidedPieces(steps: readonly SceneStepRows[]): ReadonlySet<string> {
    const skipped = this.uncollidedScenes(), ids = new Set<string>();
    for (const step of steps) if (skipped.has(step.id)) for (const row of step.registry) {
      const repeats = step.repeat ?? [];
      if (repeats.length === 0) ids.add(row.id);
      for (const instance of repeats) ids.add(instance.id === '' ? row.id : `${row.id}.${instance.id}`);
    }
    return ids;
  }
  /** The shadow flags a piece on `page` takes by its tags (the first rule that matches), or undefined for the default. */
  shadowFor(page: string, tags: readonly string[]): ShadowRule | undefined {
    return this.pages.get(page)?.shadows?.find(rule => rule.tags.some(tag => tags.includes(tag)));
  }
}

const indexes = new WeakMap<object, ScenePageIndex>();
/** The index of a product's `world/pages`, built once per section value (an empty index when it has none). */
export function scenePages(section: unknown): ScenePageIndex {
  if (typeof section !== 'object' || section === null) return new ScenePageIndex(undefined);
  const known = indexes.get(section); if (known !== undefined) return known;
  const index = new ScenePageIndex(section); indexes.set(section, index);
  return index;
}
