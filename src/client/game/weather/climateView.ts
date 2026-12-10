/**
 * HOST-AUDIT HA9 (G3): a plain weather row's climate as a page sees it. The server owns it
 * (`server/game/weather/climate.ts`); this reads the rows it publishes (`weather.*` and `climate.*`), every frame:
 *
 * - serves the weather's channels to material graphs (`{ day: 'weather.<id>' }`, the five built-in and the declared
 *   ones) and the HUD's `weather.state` and `weather.intensity`, and writes a declared channel that names a `field`
 *   to that declared field, which light emitters, painted looks and graphs follow;
 * - raises `weather:state` and `weather:strike` on the page's own bus for its views (a flash, a sound);
 * - steers the world wind (grass, arrows, clouds) to the climate's gusted speed, with no gusts of its own;
 * - lends the climate's wind to the page's sails (`pageClimateWind`: a driven vehicle's prediction, as its server's);
 * - draws a cell's curtain: `rings` open walls round its shape, `height` tall, fading with the rain in it.
 * - stops the rain it serves where the camera stands under cover (`cover`: the climate's tag volumes and shelter).
 *
 * Installed only for a row that declares a climate, so a zone without one loads none of this.
 */
import * as THREE from 'three';
import type { WeatherClimate } from '@wildshard/format/weatherClimate';
import type { Scope } from '@wildshard/engine/app/scope';
import type { NetClient } from '@wildshard/engine/net/client';
import type { EventMap } from '@wildshard/engine/events/maps';
import { serveRead, serveWeatherChannels } from '@wildshard/engine/ui/engineReads';
import { wind as worldWind } from '@wildshard/engine/world/worldWind';
import { WEATHER_ROW } from '../../../shared/game/weather/feed';
import { BUILT_IN_CHANNELS, CLIMATE_ROW, ClimateCover, STRIKE_RING, climateCellWeight, climateChannelField, type ClimateCellNow, type ClimateCoverPorts, type ClimatePoint, type ClimateWindNow } from '../../../shared/game/weather/climate';

/** A curtain's height when its row gives none (metres). */
const CURTAIN_HEIGHT = 60;
/** How much smaller each inner ring stands. */
const RING_STEP = 0.12;
/** A curtain's opacity at full rain. */
const CURTAIN_OPACITY = 0.35;

/** The row a page reads, its states in order. */
export interface ClimateViewRow { readonly id: string; readonly climate: WeatherClimate; readonly states: readonly { readonly id: string; readonly numbers: Readonly<Record<string, number>> }[] }
/** What a page lends the view. */
export interface ClimateViewPorts {
  readonly rows: Pick<NetClient, 'latest' | 'stateField'>;
  readonly root: THREE.Object3D;
  readonly scope: Scope;
  readonly emit: <K extends 'weather:state' | 'weather:strike'>(name: K, payload: EventMap[K]) => void;
  /** Where the page looks from (its camera): channels and the state are read there, inside a cell its own. */
  readonly at?: () => ClimatePoint;
  /** What the climate's cover reads (`climateCoverPorts`): no rain is served where the camera stands covered. */
  readonly cover?: ClimateCoverPorts;
  /** HOST-AUDIT HA9: a declared field's page value (`sceneScalar`), which a channel naming it writes each frame. */
  readonly field?: (name: string) => { value: number };
}

/** The page's climate wind while a view reads one (`hostClimateWind`'s page side), else null. */
let pageWind: ClimateWindNow | null = null;
/** The climate wind the page reads now, or null: no climate view, one with no wind, or no wind row heard yet. */
export function pageClimateWind(): ClimateWindNow | null { return pageWind; }

/** One cell's curtain: its rings, placed and faded each frame. */
interface Curtain { readonly id: string; readonly group: THREE.Group; readonly material: THREE.MeshBasicMaterial }

/** An open wall round a cell's shape: a circle's cylinder, or a box's four sides (a square tube turned to its yaw). */
function curtainGeometry(shape: WeatherClimate['cells'] extends (infer C)[] | undefined ? C extends { shape: infer S } ? S : never : never): { geometry: THREE.BufferGeometry; scale: [number, number]; yaw: number } {
  if (shape.kind === 'circle') return { geometry: new THREE.CylinderGeometry(1, 1, 1, 32, 1, true), scale: [shape.radius, shape.radius], yaw: 0 };
  return { geometry: new THREE.CylinderGeometry(Math.SQRT2, Math.SQRT2, 1, 4, 1, true).rotateY(Math.PI / 4), scale: [shape.half[0], shape.half[1]], yaw: shape.yaw ?? 0 };
}

/** The climate view for `row`, for `ports.scope`'s life; returns its frame step. */
export function installClimateView(row: ClimateViewRow, ports: ClimateViewPorts): (dt: number) => void {
  const { rows, scope } = ports, states = row.states.map(state => state.id);
  const declared = (row.climate.channels ?? []).map(channel => channel.id);
  // `global` is what the rows send; `values` what the page serves, blended toward the cell its camera stands in
  const global: Record<string, number> = {}, values: Record<string, number> = {};
  for (const id of BUILT_IN_CHANNELS) global[id] = 0;
  for (const channel of row.climate.channels ?? []) global[channel.id] = channel.rest;
  Object.assign(values, global);
  const channelIds = Object.keys(global);
  // HOST-AUDIT HA9: each channel that writes a declared field, and that field's page value (back to its rest after)
  const writes = (row.climate.channels ?? []).flatMap(channel => {
    const name = climateChannelField(channel), field = name === undefined ? undefined : ports.field?.(name);
    return field === undefined ? [] : [{ id: channel.id, field, rest: channel.rest }];
  });
  scope.onDispose(() => { for (const { field, rest } of writes) field.value = rest; });
  let state = states[0] ?? '', here = state, serial = -1, seeded = false;
  const cellStates = new Map<string, string | undefined>();
  serveWeatherChannels(channel => values[channel], scope);
  serveRead('weather.state', () => here, scope);
  serveRead('weather.intensity', () => values['rain'] ?? 0, scope);
  // the cells as the rows place them, for the shared edge and height rules
  const cellsNow: ClimateCellNow[] = (row.climate.cells ?? []).map(cell => ({ row: cell, x: cell.at[0], z: cell.at[1], active: false, state: cell.state }));
  // a channel's value in a state, as the server's model reads it: the climate's own value, else the state's number or the channel's rest
  const own = (of: string, channel: string): number | undefined => { const table = row.climate.values; return table !== undefined && Object.hasOwn(table, of) && Object.hasOwn(table[of] ?? {}, channel) ? table[of]?.[channel] : undefined; };
  const numbers = new Map(row.states.map(each => [each.id, each.numbers]));
  const rest = new Map((row.climate.channels ?? []).map(channel => [channel.id, channel.rest]));
  const stateValue = (of: string, channel: string): number => own(of, channel)
    ?? (BUILT_IN_CHANNELS.includes(channel) ? numbers.get(of)?.[channel] ?? global[channel] ?? 0 : rest.get(channel) ?? 0);

  const rainOf = new Map(row.states.map(each => [each.id, stateValue(each.id, 'rain')]));
  const covering = ports.cover === undefined ? null : new ClimateCover(row.climate.cover, ports.cover), cover = covering?.empty === false ? covering : null;
  const curtains: Curtain[] = [];
  for (const cell of row.climate.cells ?? []) {
    if (cell.curtain === undefined) continue;
    const group = new THREE.Group(), material = new THREE.MeshBasicMaterial({ color: 0x9aa4ad, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: true });
    const { geometry, scale, yaw } = curtainGeometry(cell.shape), height = cell.curtain.height ?? CURTAIN_HEIGHT;
    scope.own(geometry); scope.own(material);
    for (let ring = 0; ring < cell.curtain.rings; ring++) {
      const mesh = new THREE.Mesh(geometry, material), shrink = 1 - ring * RING_STEP;
      mesh.scale.set(scale[0] * shrink, height, scale[1] * shrink); mesh.position.y = (cell.height?.[0] ?? 0) + height / 2; mesh.rotation.y = yaw;
      mesh.renderOrder = 19; mesh.name = `climate.curtain.${cell.id}`;
      group.add(mesh);
    }
    group.visible = false; group.name = `climate.cell.${cell.id}`;
    ports.root.add(group);
    curtains.push({ id: cell.id, group, material });
  }
  // the world wind is one for the page: steer it while this climate lives, and hand its target back after
  const before = worldWind.snapshot().target;
  const lent = row.climate.wind === undefined ? null : { dir: row.climate.wind.direction, speed: 0, top: row.climate.wind.speed[1] };
  scope.onDispose(() => { for (const curtain of curtains) curtain.group.removeFromParent(); if (row.climate.wind !== undefined) worldWind.setTarget(before.speed, before.dir, before.gustiness); if (pageWind === lent) pageWind = null; });

  return () => {
    const frame = rows.latest;
    if (frame === null) return;
    const read = (name: string): number | undefined => rows.stateField(frame, name);
    const next = states[read(WEATHER_ROW.phase) ?? -1];
    // the first rows are where things stand, not news: a page joining a running storm raises nothing
    if (next !== undefined && next !== state) { state = next; if (seeded) ports.emit('weather:state', { row: row.id, state }); }
    seeded = true;
    for (const id of BUILT_IN_CHANNELS) global[id] = read(WEATHER_ROW.number(id)) ?? global[id] ?? 0;
    for (const id of declared) global[id] = read(WEATHER_ROW.register(id)) ?? global[id] ?? 0;
    for (const { id, field } of writes) field.value = global[id] ?? field.value;
    const heard = read(CLIMATE_ROW.strikeSerial);
    if (heard !== undefined && heard !== serial) {
      // every strike since the last frame the ring still holds, oldest first (the first frame is where things stand)
      if (serial >= 0) for (let n = Math.max(serial + 1, heard - STRIKE_RING + 1); n <= heard; n++) {
        const slot = n % STRIKE_RING, strike = row.climate.strikes?.[read(CLIMATE_ROW.strikeIndex(slot)) ?? -1];
        if (strike !== undefined) ports.emit('weather:strike', { row: row.id, strike: strike.id, at: [read(CLIMATE_ROW.strikeX(slot)) ?? 0, read(CLIMATE_ROW.strikeZ(slot)) ?? 0] });
      }
      serial = heard;
    }
    for (const cell of row.climate.cells ?? []) {
      const inside = states[read(CLIMATE_ROW.cellState(cell.id)) ?? -1];
      if (cellStates.has(cell.id) && cellStates.get(cell.id) !== inside) ports.emit('weather:state', { row: row.id, state: inside ?? state, cell: cell.id });
      cellStates.set(cell.id, inside);
    }
    // what the camera sees: the heaviest standing cell there pulls each channel toward its state by its weight, and names
    // the state at half weight or more (the server's `channelAt` and `stateAt`)
    let best: ClimateCellNow | undefined, weight = 0;
    const at = ports.at?.();
    if (at !== undefined) for (const cell of cellsNow) {
      const inside = cellStates.get(cell.row.id);
      cell.active = inside !== undefined;
      if (!cell.active || inside === undefined) continue;
      cell.state = inside; cell.x = read(CLIMATE_ROW.cellX(cell.row.id)) ?? cell.x; cell.z = read(CLIMATE_ROW.cellZ(cell.row.id)) ?? cell.z;
      const w = climateCellWeight(cell, at);
      if (w > weight) { weight = w; best = cell; }
    }
    for (const id of channelIds) { const value = global[id] ?? 0; values[id] = best === undefined ? value : value + (stateValue(best.state, id) - value) * weight; }
    // under a roof or a crown the camera sees its rain stop, by the share the cover holds off
    if (cover !== null && at !== undefined) { const share = cover.at(at.x, at.y, at.z); if (share > 0) values['rain'] = (values['rain'] ?? 0) * (1 - share); }
    here = best !== undefined && weight >= 0.5 ? best.state : state;
    for (const curtain of curtains) {
      const inside = cellStates.get(curtain.id), rain = inside === undefined ? 0 : rainOf.get(inside) ?? 0;
      curtain.group.visible = rain > 0;
      if (!curtain.group.visible) continue;
      curtain.group.position.set(read(CLIMATE_ROW.cellX(curtain.id)) ?? 0, 0, read(CLIMATE_ROW.cellZ(curtain.id)) ?? 0);
      curtain.material.opacity = CURTAIN_OPACITY * Math.min(1, rain);
    }
    const wind = row.climate.wind, speed = read(CLIMATE_ROW.wind);
    // the row is the server's gusted speed: the climate's gusts are the gusts, so the world wind adds none of its own
    if (wind !== undefined && speed !== undefined) worldWind.setTarget(speed, wind.direction, 0, 0.5);
    if (lent !== null && speed !== undefined) { lent.speed = speed; pageWind = lent; }
  };
}
