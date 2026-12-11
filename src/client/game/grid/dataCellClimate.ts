/**
 * HOST-AUDIT HA9 (G3): a grid data cell's climate on the page. A one-shard page's data client mounts the climate view for
 * its plain weather row with a `climate` (`shardfile/client.ts`); a grid data cell has no client of its own, and its cell
 * server runs the same climate (`cellWorld` installs it on every data stay). So while the feet stand in the cell this stay
 * mounts the view: it reads the cell server's rows only while the wire is this cell's, hangs its curtains in the cell's
 * frame (the home's own, a road entry's at its offset) and reads the camera in that frame. Its rain stops under the
 * cell's own cover (`cellClimateCover`). All of it leaves with the stay.
 */
import type { Scope } from '@wildshard/engine/app/scope';
import { app } from '@wildshard/engine/app/runtime';
import type { NetClient } from '@wildshard/engine/net/client';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { installClimateView, type ClimateViewRow } from '../weather/climateView';
import { wirePage } from '../shardfile/wirePage';
import { dataCellPlanRoot, type DataCellPlanFrame } from './dataCellPlan';
import type { ShardFolder } from '@wildshard/engine/game/shardfile/shardFolder';
import type { ClimateCoverPorts } from '../../../shared/game/weather/climate';
import { climateCoverPorts, moverAnchors } from '../../../shared/game/weather/climateCover';
import type { FollowedMovers } from '../movers/followedMovers';
import type { RegionalRuntimePage } from './regionalRuntime';

/** The cell's one plain weather row with a climate (the one its server runs), or null. */
export function cellClimateRow(source: Pick<Shardfile, 'rows'>): ClimateViewRow | null {
  for (const row of source.rows.weather) if (!('program' in row) && row.climate !== undefined) return { id: row.id, climate: row.climate, states: row.states };
  return null;
}

/** HOST-AUDIT HA9: the plain climate a client-plan page draws, or null: none when its plan's forest weather draws the
 *  server's native sky, as its server then runs no climate (`installNativeClimate`). */
export function planPageClimateRow(source: Pick<Shardfile, 'rows'>, features: readonly { readonly kind: string }[]): ClimateViewRow | null {
  return features.some(row => row.kind === 'weather.forest') ? null : cellClimateRow(source);
}

/** The cell's climate row and its product, when it has one (what the climate stay mounts on entry). */
export function cellClimate(source: Pick<Shardfile, 'rows'>, folder: () => ShardFolder): { readonly row: ClimateViewRow; readonly folder: () => ShardFolder } | null {
  const row = cellClimateRow(source);
  return row === null ? null : { row, folder };
}

/** The cell's climate cover from its own product (`folder`): its tag volumes, riding its followed movers where they
 *  stand, and its placed shelter. */
export function cellClimateCover(row: ClimateViewRow, folder: ShardFolder, movers: FollowedMovers | null): ClimateCoverPorts {
  const held = movers === null ? new Set<string>() : new Set(movers.data.map(each => each.id)), has = folder.has as (name: string) => boolean, section = folder.section as (name: string) => unknown;
  return climateCoverPorts(row.climate, name => (has(name) ? section(name) : undefined), moverAnchors(id => (movers !== null && held.has(id) ? movers.pose(id) : null)));
}

/** The wire's climate rows while they are this cell's; none while a crossing's frames are another cell's. */
export function cellClimateRows(here: () => boolean, rows: Pick<NetClient, 'latest' | 'stateField'> = wirePage.climateRows): Pick<NetClient, 'latest' | 'stateField'> {
  return { get latest() { return here() ? rows.latest : null; }, stateField: (frame, name) => rows.stateField(frame, name) };
}

/** Mount `row`'s view for the stay: `frame` is where the cell stands in the page (null for the home, which is the page's).
 *  The frame step it registers, returned. */
export function enterDataCellClimate(row: ClimateViewRow, page: Pick<RegionalRuntimePage, 'world' | 'context'>, stay: Scope, instance: string,
  frame: DataCellPlanFrame | null, here: () => boolean, cover?: ClimateCoverPorts, field?: (name: string) => { value: number }): (dt: number) => void {
  const root = frame === null ? page.context.root : dataCellPlanRoot(page.world.game.rootScene, frame, stay);
  const camera = page.world.game.camera, dx = frame?.x ?? 0, dz = frame?.z ?? 0, at = { x: 0, y: 0, z: 0 };
  const step = installClimateView(row, { rows: cellClimateRows(here), root, scope: stay,
    emit: (name, payload) => { page.context.app.events.emit(name, payload); },
    // the camera in the cell's frame, the one the server's rows place its cells in
    at: () => { const p = camera.position; at.x = p.x - dx; at.y = p.y; at.z = p.z - dz; return at; },
    ...(cover === undefined ? {} : { cover }),
    // HOST-AUDIT HA9: a channel naming a declared field writes the page value its followers (emitters, painted looks) read
    ...(field === undefined ? {} : { field }) });
  app.addSystem({ id: `grid.${instance}.weather.climate`, phase: 'update', run: step }, stay);
  return step;
}
