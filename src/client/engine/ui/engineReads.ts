import type { Binding } from '@wildshard/format/uiWidgets';
import type { Scope } from '../../../shared/engine/app/scope';

/**
 * HOST-AUDIT HA28 (G25): the engine's own values a declared widget may read (`{ read }` bindings, the format's closed
 * `ENGINE_READS`). Each read is served by the owner that already knows it (the HUD its health and ammo, the page's day
 * clock its hour), for that owner's scope. A read no owner serves is undefined, and a widget reading it stays hidden,
 * as one reading a field the wire has not said.
 */
export type EngineRead = Extract<Binding, { read: unknown }>['read'];
type Served = () => number | string | undefined;

const served = new Map<EngineRead, Served>();

/** Serve `read` while `scope` lives. A later owner takes over; when it ends, the read is unserved, not handed back. */
export function serveRead(read: EngineRead, value: Served, scope: Scope): void {
  served.set(read, value);
  scope.onDispose(() => { if (served.get(read) === value) served.delete(read); });
}
/** What an owner says of `read` now; undefined when no owner serves it. */
export function engineRead(read: EngineRead): number | string | undefined {
  return served.get(read)?.();
}

/** HOST-AUDIT HA28: the HUD's banner lane, where a declared `banner` says its moment's words. Served by the HUD for its life. */
let lane: { readonly say: (text: string) => void } | null = null;
export function serveBanner(say: (text: string) => void, scope: Scope): void {
  const own = { say }; lane = own;
  scope.onDispose(() => { if (lane === own) lane = null; });
}
/** Say `text` in the banner lane; false when no HUD serves one. */
export function engineBanner(text: string): boolean {
  if (lane === null) return false;
  lane.say(text); return true;
}

/** HOST-AUDIT HA9: the weather's channel values (the five built-in and a climate's declared ones), which a material
 * graph binds as `{ day: 'weather.<id>' }`. One owner, the page's weather, serves them for its life. */
type WeatherChannels = (channel: string) => number | undefined;
let weatherChannels: WeatherChannels | null = null;
export function serveWeatherChannels(read: WeatherChannels, scope: Scope): void {
  weatherChannels = read;
  scope.onDispose(() => { if (weatherChannels === read) weatherChannels = null; });
}
/** A weather channel's value now; undefined when no weather serves it. */
export function weatherChannel(channel: string): number | undefined { return weatherChannels?.(channel); }
