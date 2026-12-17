import { expect, expectTypeOf, test, vi } from 'vitest';
import { NativeEliteRoster, type NativeEliteRosterRows, type NativeEliteScript } from '../src/server/game/elites/eliteRoster';
import { NativeEliteLifecycle } from '../src/server/game/elites/eliteLifecycle';
import type { SimHost } from '../src/server/engine/sim';
import { eliteBindings, type EliteEncounterRow, type EliteEncounterSpec } from './fixtures/nativeEliteEncounters';

import { nativeKernelOwners } from './fixtures/nativeEliteKernelOwners';
import { nativeEliteCore } from './fixtures/nativeEliteCore';
import type { EliteCoreDef } from '../src/shared/game/elites/eliteSystem';

test('canonical roster declarations retain the original readonly public definition and wire', () => {
  expectTypeOf<NativeEliteRosterRows['rows'][number]['def']>().toEqualTypeOf<EliteCoreDef>();
  expectTypeOf<Pick<EliteEncounterRow, 'def' | 'snapshot' | 'continuation'>>().toEqualTypeOf<{
    readonly def: EliteCoreDef; readonly snapshot: string;
    readonly continuation?: { readonly borrowed?: { readonly group: number; readonly role: 'guard' }; readonly detachable?: true };
  }>();
  expectTypeOf<Pick<EliteEncounterSpec, 'step' | 'version' | 'wire'>>().toEqualTypeOf<{
    readonly step: string; readonly version: number; readonly wire: { readonly detached?: string };
  }>();
});

// HA18 (the delete): a native member's controller is its brain (a product's, or a lent one); the construction-order
// proofs that built native kernels went with them. What stays is the roster's own refusals.
function fixture() {
  const f = nativeKernelOwners(), core = nativeEliteCore(f.host), bindings = eliteBindings(), order: string[] = [];
  let adapter: Parameters<SimHost['onStep']>[2], step: ((dt: number) => void) | undefined;
  const add = core.add.bind(core), initialize = core.initialize.bind(core), update = core.update.bind(core);
  vi.spyOn(core, 'add').mockImplementation(script => { order.push(`add:${script.def.id}`); return add(script); });
  const initialized = vi.spyOn(core, 'initialize').mockImplementation(() => { order.push('initialize'); initialize(); });
  const updated = vi.spyOn(core, 'update').mockImplementation((dt, t) => { order.push('update'); return update(dt, t); });
  Object.defineProperty(f.host, 'onStep', { value: (_id: string, fn: (dt: number) => void, saved: Parameters<SimHost['onStep']>[2]) => {
    order.push('step'); step = fn; adapter = saved; return () => undefined;
  } });
  const kernels = f.rows.map((row, i) => ({ ...row, id: `quarry.${String(i * 2)}` }));
  const rows = ['quarry.0', 'quarry.borrowed', 'quarry.2'].map((id, i) => ({
    def: { id, rule: 'storm' as const, lair: { x: kernels[i === 2 ? 1 : 0]?.lair.x ?? 0, z: kernels[i === 2 ? 1 : 0]?.lair.z ?? 0, r: 1 },
      awareR: 10, engageR: 3, leashR: 20, respawnMin: 1, name: 'Quarry watch' },
    snapshot: `unit${String(i)}`, member: { kind: f.actor.kind, variant: id, source: 'spawn' as const, yaw: 0 },
  }));
  const input = { step: 'quarry.elites', version: 1, wire: {}, rows, roles: ['native', 'borrowed', 'native'] as const, kernels };
  const loans = { host: f.host, core, bindings, kernel: f.loans };
  const borrowed = () => {
    order.push('borrowed'); const row = rows[1]; if (row === undefined) throw new Error('Missing borrowed row');
    // HA18 (the delete): the herd projection is gone; a borrowed member's controller is any continuation owner
    let kept: unknown = { laneT: 0 };
    const controller = { snapshot: () => structuredClone(kept) as never, prepareRestore: (value: unknown) => () => { kept = value; } };
    const member = { row, controller, animal: null, phase2: false, pack: null, adopted: false, detached: false };
    const script: NativeEliteScript = { def: row.def, get animal() { return member.animal; },
      spawn: vi.fn<() => void>(), despawn: vi.fn<() => void>(), reset: vi.fn<() => void>(), enterPhase2: vi.fn<() => void>(), trophy: vi.fn<() => void>(), tick: vi.fn<NativeEliteScript['tick']>() };
    return { member, script, controller };
  };
  const save = () => { if (adapter === undefined) throw new Error('Missing original adapter'); return adapter; };
  const tick = (dt: number) => { if (step === undefined) throw new Error('Missing original step'); step(dt); };
  return { ...f, core, bindings, input, loans, borrowed, save, tick, initialized, updated, order };
}

test('whole row suffix refuses before any native controller or registration', () => {
  const f = fixture(), create = vi.spyOn(NativeEliteLifecycle.prototype, 'create'); let getters = 0;
  try {
    expect(() => new NativeEliteRoster({ get rows() { getters++; return []; } }, f.loans)).toThrow('plain JSON');
    expect(getters).toBe(0);
    const [first, borrowed, last] = f.input.rows; if (first === undefined || borrowed === undefined || last === undefined) throw new Error('Missing rows');
    for (const input of [
      { ...f.input, projections: { 'quarry.borrowed': { signal: 'tick', states: {}, bondedState: 'ready' } } },
      { ...f.input, projections: { 'quarry.0': { signal: 'tick', states: {}, bondedState: 'ready' } } },
      { ...f.input, roles: ['native'] }, { ...f.input, kernels: f.input.kernels.slice(0, 1) },
      { ...f.input, rows: [first, borrowed, { ...last, def: first.def }] },
      { ...f.input, rows: [first, borrowed, { ...last, snapshot: 'records' }] },
      { ...f.input, rows: [first, borrowed, { ...last, def: { ...last.def, rule: 'later' } }] },
      { ...f.input, rows: [first, borrowed, { ...last, member: { ...last.member, yaw: Infinity } }] },
      { ...f.input, rows: [first, { ...borrowed, continuation: { borrowed: { group: 0, role: 'guard' } } }, last] },
      { ...f.input, rows: [first, borrowed, { ...last, pack: { variants: [], kind: 'quarry', idPrefix: 'body.' } }] },
    ]) expect(() => new NativeEliteRoster(input, f.loans)).toThrow();
    expect(create).not.toHaveBeenCalled(); expect(f.core.entries).toEqual([]); expect(f.order).toEqual([]);
  } finally { create.mockRestore(); f.scope.dispose(); }
});
