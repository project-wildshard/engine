/**
 * HOST-AUDIT HA19 (Wave 2): a quest's guides (`quests/quests` `guides`) on each player's page. A guide is a declared species
 * drawn on this page only (no combat, aim or map target) that leads its player along a path while the guide's quest step
 * is theirs and its `when` holds, decided ten times a second (shared/game/quest/guideWalk.ts) and moved each frame. Its
 * `appear` (the first time it stands) and `done` set their flags and show their line. It replaces a one-zone quest view
 * host's chapter lead, step for step.
 *
 * - The step is the player's as a chapter observation reads it: the quest active on its chapter line, at that step.
 * - A `when` reads its flags in the quest's book; of the world, the page reads `night`: the sky's night past half.
 * - Each guide lends its place and its moments (it stands, it fades) to the page's view programs as the page array
 *   `quest.guides.<id>` (shardfile/pageMoments.ts), so a shard's view module draws what the old host drew there.
 * - Its body is the page's chapter guide for its quest (shared/game/quest/chapterLeads.ts), which a forest's weather follows.
 *
 * The guides step after the runtime's world update, as the quest view host stepped its lead; the PERF LAP steps none.
 * Read off the rows, so the engine reads them on a format pin that has none.
 */
import * as v from 'valibot';
import type { Vector3 } from 'three';
import { perfLap } from '@wildshard/engine/core/perfLap';
import type { Animal } from '@wildshard/engine/entities/AnimalView';
import type { ShardContext } from '../shard/context';
import { commitQuestEffects } from '../../../shared/game/quest/effects';
import { readQuestObservation } from '../../../shared/game/quest/chapterBindings';
import { boundQuestState } from '../../../shared/game/quest/boundState';
import { conditionHolds, type QuestWorldPort } from '../../../shared/game/quest/questTable';
import { leadActors } from '../../../shared/game/quest/chapterLeads';
import { GUIDE_EVENT, guideStep, type GuideWalkState } from '../../../shared/game/quest/guideWalk';
import { lendPageMoments, PageMoments } from '../shardfile/pageMoments';

/** A guide moment's flags and line. */
interface GuideMoment { readonly sets?: readonly string[] | undefined; readonly toast?: string | undefined }
/** A guide row as the page reads it. */
interface GuideRow {
  readonly id: string; readonly quest: string; readonly step: string; readonly species: string; readonly variant?: string | undefined;
  readonly when?: { readonly all?: string[] | undefined; readonly any?: string[] | undefined; readonly none?: string[] | undefined; readonly world?: { readonly night?: boolean | undefined } | undefined } | undefined;
  readonly path: readonly (readonly [number, number])[];
  readonly first: number; readonly near: number; readonly past: number; readonly trot: number; readonly gone: number;
  readonly motion: { readonly trotSpeed: number; readonly trotTurn: number; readonly faceTurn: number; readonly stopTurn: number };
  readonly sound?: string | undefined; readonly appear?: GuideMoment | undefined; readonly done?: GuideMoment | undefined;
}
const id = v.pipe(v.string(), v.minLength(1), v.maxLength(128)), n = v.pipe(v.number(), v.finite());
const ids = v.pipe(v.array(id), v.maxLength(64));
const moment = v.looseObject({ sets: v.optional(ids), toast: v.optional(v.string()) });
const GuideRowSchema: v.GenericSchema<unknown, GuideRow> = v.looseObject({
  id, quest: id, step: id, species: id, variant: v.optional(id),
  when: v.optional(v.looseObject({ all: v.optional(ids), any: v.optional(ids), none: v.optional(ids), world: v.optional(v.looseObject({ night: v.optional(v.boolean()) })) })),
  path: v.pipe(v.array(v.tuple([n, n])), v.minLength(1), v.maxLength(256)),
  first: n, near: n, past: n, trot: n, gone: n,
  motion: v.looseObject({ trotSpeed: n, trotTurn: n, faceTurn: n, stopTurn: n }),
  sound: v.optional(id), appear: v.optional(moment), done: v.optional(moment),
});
/** a guide's world reads on the page: the ones the page knows (its `when.world` admits only these) */
const PAGE_WORLD = new Set(['night']);
/** what the page's sky counts as night: its night past half */
const NIGHT = 0.5;
/** decisions a second */
const DECIDE = 0.1;
const MOMENT = { appear: 1, fade: 2 } as const;

/** The `guides` rows of a quest section (none on a format that has no such field). */
export function questGuideRows(quests: unknown): readonly GuideRow[] {
  const rows: unknown = typeof quests === 'object' && quests !== null ? Reflect.get(quests, 'guides') : undefined;
  if (rows === undefined) return [];
  const parsed = v.parse(v.pipe(v.array(GuideRowSchema), v.maxLength(256)), rows);
  for (const row of parsed) if (Object.keys(row.when?.world ?? {}).some(key => !PAGE_WORLD.has(key))) throw new Error(`Guide ${row.id} reads a world part a page cannot`);
  return parsed;
}

/** Install every guide of the page's quest section; each needs its quest's chapter bound on this page. */
export function installQuestGuides(ctx: ShardContext): void {
  const rows = questGuideRows(ctx.product.shardfile.quests);
  if (rows.length === 0) return;
  const shell = ctx.game.runtime;
  if (shell === undefined) throw new Error('Quest guides require their entered runtime');
  const guides = rows.map(row => installQuestGuide(ctx, row));
  const previous = shell.hooks.worldUpdate, update = (dt: number, t: number): void => {
    previous?.(dt, t);
    if (!perfLap.active) for (const guide of guides) guide(dt, t);
  };
  shell.hooks.worldUpdate = update;
  ctx.scope.onDispose(() => {
    if (shell.hooks.worldUpdate !== update) return;
    if (previous === undefined) delete shell.hooks.worldUpdate; else shell.hooks.worldUpdate = previous;
  });
}

/** A declared species' kind: what the page spawns for it. */
function speciesKind(ctx: ShardContext, species: string): string {
  const kind = ctx.product.shardfile.rows.species.find(row => row.id === species)?.kind;
  if (kind === undefined) throw new Error(`A quest guide is a declared species: ${species}`);
  return kind;
}

function installQuestGuide(ctx: ShardContext, row: GuideRow): (dt: number, t: number) => void {
  const world = ctx.game.runtime?.world, animals = ctx.game.runtime?.play?.animals;
  if (world === undefined || world === null || animals === undefined) throw new Error('A quest guide requires its entered world');
  const flags = boundQuestState(ctx.scope, row.quest).flags, step = { quest: row.quest, step: row.step, state: 'active' as const };
  // the guide names its declared species; its body is that species' kind
  const body = speciesKind(ctx, row.species);
  // the step reads through the quest's chapter: a quest with none on this page has no guide here
  readQuestObservation(ctx, row.quest, step);
  let actor: Animal | null = null, pending = 0;
  const lead = { get actor(): Animal | null { return actor; } }, book = leadActors.get(ctx.scope) ?? new Map<string, { actor: Animal | null }>();
  if (book.has(row.quest)) throw new Error(`A quest leads with one guide: ${row.quest}`);
  book.set(row.quest, lead); leadActors.set(ctx.scope, book); ctx.scope.onDispose(() => { book.delete(row.quest); });
  const moments = new PageMoments((out: Float64Array) => {
    const at = actor?.position;
    out[0] = actor?.mesh.visible === true ? 1 : 0; out[1] = at?.x ?? 0; out[2] = at?.y ?? 0; out[3] = at?.z ?? 0;
  }, 4);
  lendPageMoments(ctx.scope, `quest.guides.${row.id}`, moments);
  const puff = (kind: number): void => { if (actor !== null) moments.push(kind, actor.position.x, actor.position.y, actor.position.z); };
  const vanish = (): void => {
    if (actor === null) return;
    if (actor.mesh.visible) puff(MOMENT.fade);
    actor.alive = false; actor.hidden = true; actor.mesh.visible = false; actor.mesh.removeFromParent(); actor = null;
  };
  ctx.scope.onDispose(vanish);
  const effects = (at: GuideRow['appear']): void => {
    if (at === undefined) return;
    commitQuestEffects(ctx, row.quest, [...(at.sets ?? []).map(flag => ({ kind: 'flag' as const, flag })), ...(at.toast === undefined ? [] : [{ kind: 'toast' as const, text: at.toast }])]);
  };
  // a `when` as the quest table reads one (flags all, any, none), its world on this page: the sky's night
  const pageWorld: QuestWorldPort = { holds: part => part.night === undefined || part.night === ((world.sky.dayNight?.night ?? 0) > NIGHT) };
  const holds = (): boolean => readQuestObservation(ctx, row.quest, step) !== 0 && conditionHolds(row.when as Parameters<typeof conditionHolds>[0], flags, pageWorld, undefined);
  const walk: GuideWalkState = { i: 0, mode: 0, elapsed: 0 }, place = { x: 0, z: 0 };
  return (dt, t) => {
    if (ctx.scope.disposed) return;
    const player = world.player.position;
    pending += dt;
    if (pending >= DECIDE) {
      const point = row.path[walk.i], at = actor?.position;
      place.x = at?.x ?? point?.[0] ?? 0; place.z = at?.z ?? point?.[1] ?? 0;
      const event = guideStep(row, walk, holds(), pending, player, place);
      pending = 0;
      if (event === GUIDE_EVENT.appear) effects(row.appear);
      else if (event === GUIDE_EVENT.done) effects(row.done);
      if (event === GUIDE_EVENT.cancel) vanish();
      else if (event === GUIDE_EVENT.appear || event === GUIDE_EVENT.again) stand(row.path[walk.i], player);
      else if (event !== GUIDE_EVENT.none && actor !== null) {
        puff(MOMENT.fade); if (row.sound !== undefined) animals.onSound?.(row.sound, actor.position);
        actor.mesh.visible = false; actor.setMotion(actor.yaw, 0, row.motion.stopTurn);
        if (event === GUIDE_EVENT.done) vanish();
      }
    }
    if (actor === null) return;
    actor.update(dt, t, true);
    if (Math.floor(t * 10) !== Math.floor((t - dt) * 10)) actor.sampleTerrain();
    if (walk.mode === 1) {
      actor.setMotion(Math.atan2(player.x - actor.position.x, player.z - actor.position.z), 0, row.motion.faceTurn);
      actor.lookTarget.copy(player); actor.lookWeight = 1;
    } else if (walk.mode === 2) {
      const next = row.path[walk.i + 1] ?? row.path[walk.i];
      if (next !== undefined) actor.setMotion(Math.atan2(next[0] - actor.position.x, next[1] - actor.position.z), row.motion.trotSpeed, row.motion.trotTurn);
      actor.lookWeight = 0;
    }
  };
  /** the body stands at a point facing the player: placed again, or made once */
  function stand(target: readonly [number, number] | undefined, player: Vector3): void {
    if (target === undefined || animals === undefined) throw new Error('Missing quest guide point');
    const yaw = Math.atan2(player.x - target[0], player.z - target[1]);
    if (actor !== null) { actor.place(target[0], target[1], yaw); actor.mesh.visible = true; }
    else {
      actor = animals.spawn(body, target[0], target[1], yaw, row.variant);
      const index = animals.animals.indexOf(actor); if (index !== -1) animals.animals.splice(index, 1);
      actor.herd = -1; actor.setDrawLod(0);
    }
    actor.sampleTerrain(); puff(MOMENT.appear);
  }
}
