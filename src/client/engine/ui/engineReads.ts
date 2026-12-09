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
