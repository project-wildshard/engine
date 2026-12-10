/**
 * HOST-AUDIT HA19 (Wave 2): a quest guide's walk (`quests/quests` `guides`, format quest-table), decided ten times a second
 * on each player's page. Renderer-free: the page's guide (client quest/questGuides.ts) asks it and moves the body.
 *
 * Modes: 0 not standing, 1 standing at point `i` facing the player, 2 trotting toward the next point, 3 gone between
 * points. While `on` (the guide's step is the player's and its `when` holds), it wakes at the first point once the player
 * is within `first` m of it; standing, it trots once the player is within `near` m of it, or `past` m nearer the last
 * point than it stands; after `trot` s it is gone, and after `gone` s it stands at the next point; trotting past the last
 * point it is done. Off, it is cancelled and starts again from the first point.
 */

/** A guide's walk numbers, as its row writes them. */
export interface GuideWalkRow {
  readonly path: readonly (readonly [number, number])[];
  readonly first: number; readonly near: number; readonly past: number; readonly trot: number; readonly gone: number;
}
/** Where a guide's walk stands: the point, the mode and the seconds in it. */
export interface GuideWalkState { i: number; mode: number; elapsed: number }
/** What a decision did: nothing, stood for the first time, stood again, faded between points, was cancelled, or is done. */
export const GUIDE_EVENT = { none: 0, appear: 1, again: 2, fade: 3, cancel: 4, done: 5 } as const;
export type GuideEvent = (typeof GUIDE_EVENT)[keyof typeof GUIDE_EVENT];

const STANDING = 1, TROTTING = 2, GONE = 3;

/** One decision: `dt` seconds since the last, the player's ground position and the body's (the point it stands at when
 *  it has none). Moves `walk` and returns the event. */
export function guideStep(row: GuideWalkRow, walk: GuideWalkState, on: boolean, dt: number,
  player: { readonly x: number; readonly z: number }, at: { readonly x: number; readonly z: number }): GuideEvent {
  const first = row.path[0], last = row.path[row.path.length - 1];
  if (first === undefined || last === undefined) throw new Error('A guide walks a path of one point or more');
  let event: GuideEvent = GUIDE_EVENT.none;
  if (!on) {
    if (walk.mode !== 0) event = GUIDE_EVENT.cancel;
    walk.i = 0; walk.mode = 0;
    return event;
  }
  const distance = (ax: number, az: number, bx: number, bz: number): number => Math.hypot(ax - bx, az - bz);
  if (walk.mode === 0 && distance(player.x, player.z, first[0], first[1]) <= row.first) {
    walk.i = 0; walk.mode = STANDING; walk.elapsed = 0; event = GUIDE_EVENT.appear;
  }
  if (walk.mode === 0) return event;
  walk.elapsed += dt;
  if (walk.mode === STANDING) {
    const x = event === GUIDE_EVENT.appear ? first[0] : at.x, z = event === GUIDE_EVENT.appear ? first[1] : at.z;
    if (distance(player.x, player.z, x, z) < row.near
      || distance(player.x, player.z, last[0], last[1]) + row.past < distance(x, z, last[0], last[1])) { walk.mode = TROTTING; walk.elapsed = 0; }
  } else if (walk.mode === TROTTING && walk.elapsed > row.trot) {
    if (walk.i + 1 >= row.path.length) { walk.mode = 0; walk.i = 0; event = GUIDE_EVENT.done; }
    else { walk.i++; walk.mode = GONE; walk.elapsed = 0; event = GUIDE_EVENT.fade; }
  } else if (walk.mode === GONE && walk.elapsed > row.gone) { walk.mode = STANDING; walk.elapsed = 0; event = GUIDE_EVENT.again; }
  return event;
}
