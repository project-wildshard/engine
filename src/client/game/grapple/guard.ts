import type { Scope } from '@wildshard/engine/app/scope';

/** What a guard reads of the tool bound to it. */
export interface GuardedTool { readonly guardOpen: boolean }
/** The original grapple tool's guard, closed before binding and while its entered owner retires. */
export interface GrappleGuard {
  readonly open: () => boolean;
  readonly bind: (tool: GuardedTool) => void;
}
const guardTools = new WeakMap<GuardedTool, Scope>();
const guards = new WeakMap<Scope, GrappleGuard>();

/** A grapple tool names its entered scope here when it is made; a guard binds only a tool of its own scope. */
export function enterGuardedTool(tool: GuardedTool, scope: Scope): void { guardTools.set(tool, scope); }

/** One entered-scope reference; collision readers never throw while that scope or an ancestor retires. Kept apart from
 * the tool, so a world piece that a grapple guards reads it without loading the grapple tool (HOST-AUDIT HA5). */
export function grappleGuard(scope: Scope): GrappleGuard {
  if (scope.disposed || scope.disposing) throw new Error('Grapple guard owner has ended');
  const ready = guards.get(scope); if (ready !== undefined) return ready;
  let current: GuardedTool | null = null;
  const guard: GrappleGuard = {
    open: () => !scope.disposed && !scope.disposing && current?.guardOpen === true,
    bind: tool => {
      if (scope.disposed || scope.disposing) throw new Error('Grapple guard owner has ended');
      if (guardTools.get(tool) !== scope) throw new Error('Grapple guard requires its entered scope');
      if (current !== null) throw new Error('Grapple guard is already bound');
      current = tool;
    },
  };
  guards.set(scope, guard);
  scope.onDispose(() => { current = null; guards.delete(scope); });
  return guard;
}
