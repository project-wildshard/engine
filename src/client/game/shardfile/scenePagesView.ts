import { Color, type Mesh, type Object3D } from 'three';
import type { ScenePage, ShadowRule } from '@wildshard/format/scenePages';
import type { ScenePageIndex } from '../../../shared/game/shardfile/scenePages';
import type { ShardContext } from '../shard/context';

/**
 * HOST-AUDIT HA12 and HA13 (G1), the page's half of `world/pages`: what the eye's page and layer change in what is drawn.
 * Data only, read through the one index (`scenePages.ts`); no page kind or id is named here.
 *
 * - Layers stacked in one column: standing in a layer hides the scene steps of the pages on the layers it hides, and the
 *   sun's disc when it hides the sky.
 * - An interior brings its own fill light (colour and intensity) and, when its `sun` is off, puts the key light out; it
 *   is laid over what the day clock wrote this frame and given back on the way out.
 * - Cover (an `indoor` page, a cave, or an interior muting the rain) answers `weather.indoors`, so rain and its beds stop
 *   under a roof as the server's cover reads it.
 * - A page's shadow rules set its pieces' flags by tag (`applyShadowRule`, at build); a backdrop's steps are drawn and
 *   never collided (the collider filter is in the scene build and the server's bake install, HD39).
 *
 * Per frame it reads one box scan of the near pages and writes nothing while the eye stays on one open page.
 */

/** The scene roots drawn for each page, filled by the scene build, read by the view. */
export class ScenePageRoots {
  private readonly byPage = new Map<string, Object3D[]>();
  add(page: ScenePage, root: Object3D): void {
    const roots = this.byPage.get(page.id);
    if (roots === undefined) this.byPage.set(page.id, [root]); else if (!roots.includes(root)) roots.push(root);
  }
  of(page: string): readonly Object3D[] { return this.byPage.get(page) ?? []; }
}

const rootsByProduct = new WeakMap<object, ScenePageRoots>();
/** The page roots of one product (one set per product, shared by every build of its scenes). */
export function scenePageRoots(product: object): ScenePageRoots {
  let roots = rootsByProduct.get(product);
  if (roots === undefined) { roots = new ScenePageRoots(); rootsByProduct.set(product, roots); }
  return roots;
}

const isMesh = (object: Object3D): object is Mesh => (object as Partial<Mesh>).isMesh === true;
/** A page's shadow rule on one piece: every mesh under it casts and receives as the rule says. No rule leaves it be. */
export function applyShadowRule(root: Object3D, rule: ShadowRule | undefined): void {
  if (rule === undefined) return;
  root.traverse(object => { if (isMesh(object)) { object.castShadow = rule.cast; object.receiveShadow = rule.receive; } });
}

/** Whether a page roofs the rain: an `indoor` page, a cave, or an interior muting all weather or the `rain` channel. */
export function pageRoofsRain(page: ScenePage | undefined): boolean {
  if (page === undefined) return false;
  if (page.indoor === true || page.kind === 'cave') return true;
  const mute = page.interior?.weather.mute;
  return mute === true || (Array.isArray(mute) && mute.includes('rain'));
}

/** A value someone else writes each frame, scaled or replaced on top: it keeps the writer's base when the writer moves it. */
class Over {
  private base = 0; private last = Number.NaN;
  apply(current: number, next: (base: number) => number): number { if (current !== this.last) this.base = current; const value = next(this.base); this.last = value; return value; }
  release(current: number): number { const value = current === this.last ? this.base : current; this.last = Number.NaN; return value; }
}

/** Install the view for a product that declares pages: the eye's page and layer each frame, for the level's life. */
export function installScenePagesView(ctx: ShardContext, pages: ScenePageIndex, roots: ScenePageRoots = scenePageRoots(ctx.product)): void {
  let page: ScenePage | undefined, layer: string | undefined, hidden: Object3D[] = [];
  const fill = new Over(), keys: Over[] = [], hemiColour = new Color(), keptColour = new Color(), interiorColour = new Color();
  let lit = false, discShown: boolean | null = null;
  ctx.answer('weather.indoors', inside => Math.max(inside, pageRoofsRain(page) ? 1 : 0));
  const sky = (): NonNullable<NonNullable<ShardContext['game']['runtime']>['world']>['sky'] | undefined => ctx.game.runtime?.world?.sky;
  const relayer = (next: string | undefined): void => {
    for (const root of hidden) root.visible = true;
    hidden = [];
    if (next === undefined) return;
    const hides = pages.hiddenBy(next);
    for (const row of pages.section.pages) if (row.layer !== undefined && hides.layers.includes(row.layer)) for (const root of roots.of(row.id)) if (root.visible) { root.visible = false; hidden.push(root); }
  };
  const unlight = (): void => {
    const rig = sky(); if (rig === undefined || !lit) return;
    rig.hemi.intensity = fill.release(rig.hemi.intensity);
    if (rig.hemi.color.equals(interiorColour)) rig.hemi.color.copy(keptColour);
    rig.csm.lights.forEach((light, i) => { const over = keys[i]; if (over !== undefined) light.intensity = over.release(light.intensity); });
    lit = false;
  };
  ctx.system({ id: 'game.shardfile.scene-pages', phase: 'update', run: () => {
    const eye = ctx.game.runtime?.viewer(); if (eye === undefined) return;
    const at = pages.pageAt(eye.x, eye.y, eye.z), nextLayer = pages.layerAt(eye.y)?.id;
    if (nextLayer !== layer) {
      layer = nextLayer; relayer(layer);
      const rig = sky(), skyHidden = layer !== undefined && pages.hiddenBy(layer).sky;
      if (rig !== undefined) {
        if (skyHidden && discShown === null) { discShown = rig.sunDisc.visible; rig.sunDisc.visible = false; }
        else if (!skyHidden && discShown !== null) { rig.sunDisc.visible = discShown; discShown = null; }
      }
    }
    if (at !== page) { if (page?.interior !== undefined) unlight(); page = at; }
    const light = page?.interior?.light, rig = sky();
    if (light === undefined || rig === undefined) return;
    // laid over the day clock's write each frame, so the interior holds while the clock runs outside
    if (!lit) { keptColour.copy(rig.hemi.color); interiorColour.setHex(light.colour); lit = true; }
    else if (!rig.hemi.color.equals(interiorColour)) keptColour.copy(rig.hemi.color);
    rig.hemi.color.copy(hemiColour.copy(interiorColour));
    rig.hemi.intensity = fill.apply(rig.hemi.intensity, () => light.intensity);
    if (!light.sun) rig.csm.lights.forEach((key, i) => { let over = keys[i]; if (over === undefined) { over = new Over(); keys[i] = over; } key.intensity = over.apply(key.intensity, () => 0); });
  } });
  ctx.scope.onDispose(() => { relayer(undefined); unlight(); const rig = sky(); if (rig !== undefined && discShown !== null) rig.sunDisc.visible = discShown; });
}
