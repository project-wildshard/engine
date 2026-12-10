import { Vector3 } from 'three';
import { ownedArray } from '@wildshard/engine/core/ownedBuffer';
import type { Scope } from '@wildshard/engine/app/scope';
import type { ShardContext } from '../shard/context';
import type { CompendiumRules } from '../../../shared/game/compendium/rules';
import { harvestViewValues } from '../population/timedHarvestBook';
import { worldTime } from '@wildshard/engine/core/time';
import { PAGE_MOMENT_ARRAYS, pageMoments } from './pageMoments';

/**
 * HOST-AUDIT HA16: what every entered page lends its view programs with no owner row, so a shard's view module can read
 * the page state its old one-zone host read in the engine. Each is resolved when the program samples it, so a page that
 * installs the thing later (its quests, its compendium) is read once it has; until then a value reads 0.
 *
 * `value` sources (a `value` sample's `source` and `field`):
 * - `sky`: `night`, the sky's night (0 day to 1 night).
 * - `combat`: `fighting`, 1 while the score plays combat.
 * - `quest.flags`: any flag id as the field: 1 while this page's player holds it (the world's flags among them).
 * - `water`: a water body's id or a stream's live level name as the field: its level now (NaN for a name none declares).
 * - `viewer`: `fx` and `fz`, the camera's flat forward (unit, 0 when it looks straight down), `sprinting` (0 or 1), and the
 *   camera's `x`, `y`, `z` and `pitch` (its rotation about x, radians) as the frame has them before any view program adds to them.
 * - `harvest`: the page's timed harvest (game/population/timedHarvest): `active`, `elapsed`, `seconds`, the body's `x`, `y`,
 *   `z`, and `count`; all 0 on a page with none.
 * - `time`: `realDt`, this frame's real delta in seconds, and `scale`, the visual hit-stop (the frame's `dt` is the real
 *   one times it), so a module can spring a camera kick on real time as the engine's own camera effects do.
 *
 * arrays (an `arrays` row's `id`):
 * - `compendium.places`: per compendium entry with a place, in entry order: its x, z, radius and whether it is seen (1, or 0);
 *   zeros past the entries and before the compendium installs.
 * - `quest.guides.<guide id>` (HA19, Wave 2): a quest guide on this page (quest/questGuides.ts): whether it stands shown,
 *   its x, y, z, then its moments (shardfile/pageMoments.ts: kind 1 it stands, 2 it fades, at its feet).
 * - `quest.spawns.<owner id>` (HA19, Wave 2): a quest spawn owner's puff cues as the server says them, its moments (kind
 *   1, at the cue's point).
 * Both read zeros until their owner installs.
 */
export const PAGE_VIEW_VALUES = ['sky', 'combat', 'quest.flags', 'water', 'viewer', 'harvest', 'time'] as const;
export const PAGE_VIEW_ARRAYS = ['compendium.places'] as const;

const HARVEST_FIELDS: ReadonlySet<string> = new Set(['active', 'elapsed', 'seconds', 'x', 'y', 'z', 'count']);
const compendiums = new WeakMap<Scope, CompendiumRules>();
/** The entered page's compendium, for its view programs' `compendium.places` (one a scope). */
export function lendCompendiumToViews(scope: Scope, state: CompendiumRules): void {
  compendiums.set(scope, state);
  scope.onDispose(() => { if (compendiums.get(scope) === state) compendiums.delete(scope); });
}

/** The entered page's compendium, once it has installed (one a scope). */
export function enteredCompendium(scope: Scope): CompendiumRules | undefined { return compendiums.get(scope); }

/** A page source's reader, or null for a source the page does not lend. */
export function pageViewValues(ctx: ShardContext, source: string): ((field: string) => number) | null {
  const world = (): NonNullable<NonNullable<ShardContext['game']['runtime']>['world']> | null => ctx.game.runtime?.world ?? null;
  switch (source) {
    case 'sky': return field => field === 'night' ? world()?.sky.dayNight?.night ?? 0 : Number.NaN;
    case 'combat': return field => field === 'fighting' ? (ctx.game.runtime?.play?.music.state.mode === 'combat' ? 1 : 0) : Number.NaN;
    case 'quest.flags': return field => (ctx.game.runtime?.hooks.questFlags?.() ?? []).includes(field) ? 1 : 0;
    case 'water': return field => ctx.app.world.water.liveLevel(field) ?? Number.NaN;
    case 'viewer': {
      const forward = new Vector3();
      return field => {
        const seen = world(); if (seen === null) return 0;
        if (field === 'sprinting') return seen.player.sprinting ? 1 : 0;
        const camera = seen.game.camera;
        if (field === 'x' || field === 'y' || field === 'z') return camera.position[field];
        if (field === 'pitch') return camera.rotation.x;
        seen.game.camera.getWorldDirection(forward); forward.y = 0;
        const length = forward.length();
        return field === 'fx' ? (length > 0 ? forward.x / length : 0) : field === 'fz' ? (length > 0 ? forward.z / length : 0) : Number.NaN;
      };
    }
    case 'time': return field => field === 'realDt' ? worldTime.realDt : field === 'scale' ? worldTime.scale : Number.NaN;
    case 'harvest': return field => harvestViewValues(ctx.game.runtime?.hooks)?.(field) ?? (HARVEST_FIELDS.has(field) ? 0 : Number.NaN);
    default: return null;
  }
}

/** A page array's reader (`length` values, read whole once a frame), or null for an array the page does not lend. */
export function pageViewArray(scope: Scope, id: string, length: number): (() => ArrayLike<number>) | null {
  if (PAGE_MOMENT_ARRAYS.some(prefix => id.startsWith(prefix))) {
    const moments = ownedArray(Float64Array, length, { owner: 'shardfile/view-page-values', asset: 'page-moments', kind: 'scratch' });
    return () => { const source = pageMoments(scope, id); if (source === undefined) moments.fill(0); else source.write(moments); return moments; };
  }
  if (id !== 'compendium.places') return null;
  const out = ownedArray(Float64Array, length, { owner: 'shardfile/view-page-values', asset: 'compendium-places', kind: 'scratch' });
  return () => {
    out.fill(0);
    const state = compendiums.get(scope); if (state === undefined) return out;
    let at = 0;
    for (const entry of state.def.entries) {
      if (entry.place === undefined || at + 4 > length) continue;
      out[at] = entry.place.x; out[at + 1] = entry.place.z; out[at + 2] = entry.place.r; out[at + 3] = state.reached(entry.id, 'seen') ? 1 : 0; at += 4;
    }
    return out;
  };
}
