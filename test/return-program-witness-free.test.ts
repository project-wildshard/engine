// WASM-HOST H13: a return program whose script is ABI '2.0' and names its v2 module, with no ABI 1 witness (`bytes: ''`
// and no witness file), runs as its witnessed twin does: on the page (inline v2 bytes, or the module lent from the pin)
// and on the server. Format 0.87 admits the shape; a witness-free sdk emits it.
import { expect, test } from 'vitest';
import { Scope } from '../src/shared/engine/app/scope';
import { ReturnProgram } from '../src/shared/game/population/returnProgram';
import { createSimHost } from '../src/server/engine/sim';
import { loadRapier } from '../src/shared/engine/physics/rapier';
import { fixtureBytes } from '@wildshard/engine/test/nativeBytes';
import { SIM_LEVEL } from './fixtures/sim-level/level';
import { lendLiveNalati, liveRiding, liveTitanInline } from './fixtures/livePlains';

/** The program as a witness-free sdk writes it: its script (kept for its names, abi '1.0' by default) names the v2 module, and it carries no witness. */
function witnessFree<T extends { script: { module: string }; bytes: string; v2: { artifact: { hash: string } } }>(row: T, abi = '1.0'): T {
  return { ...row, bytes: '', script: { ...row.script, abi, module: `blobs/wasm/${row.v2.artifact.hash}.wasm` } };
}
const OBSERVED = [{ count: 0, px: 0, py: 0, pz: 0, bonded: 0, argymaq: 0 }, { count: 2, px: 3, py: 0, pz: -4, bonded: 1, argymaq: 0 }];
const TITAN = [{ hp: 80, maxHp: 100, phase: 1, distance: 6, angle: 0.5, t: 3 }, { hp: 20, maxHp: 100, phase: 2, distance: 12, angle: -1, t: 9 }];

/** What the program projects for each observation, or its refusal. */
function projections(program: ReturnProgram, signal: string, observations: readonly Readonly<Record<string, number>>[]): unknown[] {
  return observations.map(observed => { try { return program.project(signal, observed); } catch (error) { return String(error); } });
}

/** Each program in its own lending scope: one scope holds one declaration per module. */
function lent<T>(name: string, run: (scope: Scope) => T): T {
  const scope = new Scope(name);
  try { lendLiveNalati(scope); return run(scope); } finally { scope.dispose(); }
}

test.each(['1.0', '2.0'])('a witness-free v2 program (script abi %s) lent from the pin runs on the page as its witnessed twin', abi => {
  const twin = lent('witness-free.twin', scope => projections(ReturnProgram.page(liveRiding.approach, scope), 'select', OBSERVED));
  const free = lent('witness-free.page', scope => projections(ReturnProgram.page(witnessFree(liveRiding.approach, abi), scope), 'select', OBSERVED));
  expect(free).toEqual(twin);
  expect(twin.some(value => typeof value === 'object')).toBe(true);
});

test('a witness-free v2 program with inline v2 bytes runs with no loan, on the page and unowned', () => {
  const scope = new Scope('witness-free.inline');
  try {
    const signal = Object.values(liveTitanInline.attack.script.signals)[0] ?? '';
    const twin = projections(ReturnProgram.page(liveTitanInline.attack), signal, TITAN);
    expect(projections(ReturnProgram.page(witnessFree(liveTitanInline.attack)), signal, TITAN)).toEqual(twin);
    expect(projections(ReturnProgram.page(witnessFree(liveTitanInline.attack), scope), signal, TITAN)).toEqual(twin);
  } finally { scope.dispose(); }
});

test('a witness-free v2 program runs on the server host', async () => {
  const rapier = await loadRapier(Uint8Array.from(fixtureBytes(new URL('../public/assets/physics/rapier.wasm', import.meta.url))));
  const host = createSimHost({ ...SIM_LEVEL, quests: [], entities: [] }, { rapier });
  try {
    lendLiveNalati(host.scope);
    const twin = lent('witness-free.server-twin', scope => projections(ReturnProgram.page(liveRiding.approach, scope), 'select', OBSERVED));
    ReturnProgram.preflight(witnessFree(liveRiding.approach), host.scope);
    expect(projections(ReturnProgram.native(host, witnessFree(liveRiding.approach)), 'select', OBSERVED)).toEqual(twin);
  } finally { host.dispose(); }
});

test('a witness-free row must name its own v2 module', () => {
  const row = witnessFree(liveTitanInline.attack, '2.0');
  expect(() => ReturnProgram.page({ ...row, script: { ...row.script, module: `blobs/wasm/${'0'.repeat(64)}.wasm` } })).toThrow(/v2 module/u);
});
