import { isDev } from '@wildshard/engine/core/devMode';
import type { GridMode } from '../../../shared/game/grid/catalogue';

declare const __DEVSERVER__: boolean;
declare const __PREPARATION_ONLY__: boolean;
/**
 * The main menu's two entries (SHARD-PLATFORM §3.3, G58, G61, SF21a): **Select a shard** (today's one-shard flow) and
 * **Infinite Wildshard** (the 5 × 5 grid). What each mode lets the player enter is the §3.3 table:
 *
 *   | mode      | Select a shard enters                        | Infinite Wildshard           |
 *   | shipped   | every shard but the hidden ones (J313)       | hidden until SF22's gates pass   |
 *   | developer | every shard, as today (Jake, G58: Select a shard is the existing flow) | shown: the same 25 cells as shipped |
 *   | DEVSERVER | every shard                                  | + the `devserver` cell           |
 *
 * The grid's shard lists come from the grid catalogue (`test/pins/catalogue.json`, the API's), never from a shard name here.
 */

/** SF22's crossroads gates: when they pass, Infinite Wildshard shows to everyone, still labelled EXPERIMENTAL (G61 E1) */
export const GRID_GATES_PASSED = false;

/** The author's build-time switch (`vite build --mode devserver`, SF8c); a unit test's Node has no define, so false */
export const DEVSERVER: boolean = typeof __DEVSERVER__ === 'boolean' && __DEVSERVER__;
/** SHARD-AUTHORING SA43: a production-renderer build made with `WILDSHARD_PREPARATION_ONLY=1` (never released:
 *  check-devserver refuses it), the client `wildshard prepare` serves with the author's draft inline */
export const PREPARATION_ONLY: boolean = typeof __PREPARATION_ONLY__ === 'boolean' && __PREPARATION_ONLY__;

/** what the title is allowed to show and enter right now */
export interface MenuMode { readonly developer: boolean; readonly devserver: boolean }
export function menuMode(): MenuMode { return { developer: isDev(), devserver: DEVSERVER }; }

/** MAIN-SCREEN MS1 (J399): the main screen no longer asks this; ENTER THE MMO shows to every player. Was: Infinite Wildshard on the title only with Developer on, until SF22's gates passed (G61 E1). J300 (amends GO7's DG4): a
 *  world that hosts the grid doesn't show it either; the non-Developer title keeps Shard select, which enters that grid at the
 *  shard's cell, until Jake's main-menu redesign. */
export function gridEntryShown(mode: MenuMode = menuMode(), gatesPassed: boolean = GRID_GATES_PASSED): boolean {
  return gatesPassed || mode.developer;
}

/** Select a shard's ENTER WORLD, per §3.3's table: `restricted` is a card the shipped game shows locked, one badged Developer
 *  only (hidden, or a `_` prototype the catalogue doesn't open; J313 opens experimental and partial cards to every player) */
export function selectEnters(_slug: string, restricted: boolean, mode: MenuMode = menuMode()): boolean {
  // Developer mode unlocks every card, Nine Dragon included, exactly as today: Select a shard stays the existing flow (G58)
  return !restricted || mode.developer || mode.devserver;
}

/** Compatibility entry-accounting flags; all audiences and builds share one cell layout (G972). */
export function gridMode(mode: MenuMode = menuMode()): GridMode {
  return { developer: mode.developer, devserver: mode.devserver };
}
/**
 * The entry-download key of a mode: Developer and devserver as 0/1, then a retired third place that stays 0 (HOST-AUDIT
 * HA3 deleted the one-zone flag that filled it; every audience reads one layout, G972, so its rows were always the same).
 */
export function gridModeKey(mode: GridMode): string { return `${Number(mode.developer)}${Number(mode.devserver)}0`; }
