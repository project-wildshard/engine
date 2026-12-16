// HOST-RULER HR4, HR6 (meta docs/plans/HOST-RULER-PLAN.md): the shell by name, format charged, the platform rule and
// the register's gates. Split from host-ruler.test.ts (lane int-polish, 0.118).
import { describe, expect, test } from 'vitest';
import { applyRegister, createTreeReader, formatTable, layerOf, shardTotals, measure, oneUserLines, reach, rule, SHELL, SHELL_CONTROL, SHELL_ROOTS } from '../src/scripts/host-ruler.mjs';
import { builtFolder } from '../src/test/game/builtFolder';

const reader = createTreeReader();

describe('the shell by name, format charged (HR4, HA0 d, e)', () => {
  const tree = createTreeReader({ root: 'test/fixtures/host-ruler/tree', formatDir: 'test/fixtures/host-ruler/tree/format' });
  const products = [{ slug: 'a', roots: ['src/client/game/feature/a.ts'] }, { slug: 'b', roots: ['src/client/game/feature/b.ts'] }];
  const shell = { roots: ['src/client/app/entry.ts'], control: ['src/client/game/session/play.ts'] };
  const modules = measure(products, tree, { shell });

  test('a one-user module under session/ is charged, though the shell reaches it; a named control module is not', () => {
    expect(reach(shell.roots, tree).has('src/client/game/session/hudExtra.ts')).toBe(true);
    expect(modules.get('src/client/game/session/hudExtra.ts')?.users).toEqual(['a']);
    expect(modules.get('src/client/game/session/play.ts')?.users).toEqual([SHELL, 'a', 'b']);
  });
  test('format imports resolve through the pinned package\'s exports map and a one-user schema is charged under format', () => {
    expect(modules.get('@wildshard/format/src/format/oneUser.ts')).toEqual({ lines: 5, layer: 'format', users: ['a'] });
    // Its relative import inside the package resolves to the same package id.
    expect(modules.get('@wildshard/format/src/format/shared.ts')?.users).toEqual(['a', 'b']);
    const lines = oneUserLines(modules, ['a', 'b']);
    expect(lines.get('a')).toEqual({ modules: 3, lines: 4 + 4 + 5, format: 5 });
    expect(lines.get('b')).toEqual({ modules: 1, lines: 3, format: 0 });
  });
  test('a format file the package does not publish refuses; HR3\'s reading stops at format', () => {
    expect(() => tree.read('src/client/game/feature/leak.ts')).toThrow(/is not a published file of @wildshard\/format/u);
    expect([...reach(['src/client/game/feature/a.ts'], createTreeReader({ root: 'test/fixtures/host-ruler/tree', formatDir: 'test/fixtures/host-ruler/tree/format', format: false }))].sort())
      .toEqual(['src/client/game/feature/a.ts', 'src/client/game/session/hudExtra.ts', 'src/client/game/session/play.ts']);
  });
  test('the real pinned format package: its published files are what the ruler follows', () => {
    expect(reader.format.published('src/format/stealth.ts')).toBe(true);
    expect(reader.format.published('src/format/stealth.test.ts')).toBe(false);
    const stealth = reader.read('@wildshard/format/src/format/stealth.ts');
    expect(stealth.lines).toBeGreaterThan(0);
    expect(stealth.imports.every(module => !module.startsWith('node_modules/'))).toBe(true);
    expect(layerOf('@wildshard/format/src/format/stealth.ts')).toBe('format');
  });
  test('every named shell control module exists and the app entry reaches it', () => {
    const shellReach = reach(SHELL_ROOTS, reader);
    expect(SHELL_CONTROL.filter(module => !shellReach.has(module))).toEqual([]);
    expect(new Set(SHELL_CONTROL).size).toBe(SHELL_CONTROL.length);
  });
});

describe('the platform rule and the register\'s gates (HR6, HA0 f)', () => {
  const tree = createTreeReader({ root: 'test/fixtures/host-ruler/tree', formatDir: 'test/fixtures/host-ruler/tree/format' });
  const products = [{ slug: 'a', roots: ['src/client/game/feature/a.ts'] }, { slug: 'b', roots: ['src/client/game/feature/b.ts'] }];
  const modules = measure(products, tree, { shell: { roots: ['src/client/app/entry.ts'], control: ['src/client/game/session/play.ts'] } });
  const today = '2026-11-13';
  const row = (key: string, verdict: string, extra: Record<string, unknown> = {}) => ({ key, verdict, decision: 'G600', users: [], ...extra });
  const register = [
    row('src/client/game/session/hudExtra.ts', 'game'),
    row('@wildshard/format/src/format/oneUser.ts', 'pending', { recheck: '2026-11-01' }),
    row('@wildshard/format/src/format/oneUser.ts#readOneUser', 'pending', { recheck: '2026-12-11' }),
    row('@wildshard/format/src/format/shared.ts', 'silly', { users: ['b'] }),
  ];
  const ruled = applyRegister(modules, tree, register, { today });
  const spans = (module: string) => Object.fromEntries(Object.entries(ruled.modules.get(module)!.spans).filter(([, lines]) => lines > 0));

  test('two or more real users: platform, with or without a row', () => {
    expect(ruled.modules.has('src/client/game/session/play.ts')).toBe(false);
    expect(ruled.modules.has('@wildshard/format/src/format/shared.ts')).toBe(false);
  });
  test('one user and an engine/game row with a decision: platform', () => {
    expect(spans('src/client/game/session/hudExtra.ts')).toEqual({ platform: 4 });
  });
  test('one user and no row: charged, printed as one-user host, no register row', () => {
    expect(spans('src/client/game/feature/a.ts')).toEqual({ 'no-row': 4 });
    const report = { products: [], format: '0.0.0', today, modules, ruled, options: [], oneUser: oneUserLines(modules, ['a', 'b']), totals: shardTotals(ruled, ['a', 'b']) };
    expect(formatTable(report)).toContain('one-user host, no register row: a src/client/game/feature/a.ts (4 lines)');
  });
  test('a pending row past recheck charges back; a binding row before recheck stays credited', () => {
    // readOneUser (3 lines) is pending to 2026-12-11; the rest of the module is pending to 2026-11-01, so past.
    expect(spans('@wildshard/format/src/format/oneUser.ts')).toEqual({ pending: 3, 'charged-back': 2 });
    // Before either recheck, the whole module is credited.
    expect(applyRegister(modules, tree, register, { today: '2026-10-01' }).modules.get('@wildshard/format/src/format/oneUser.ts')!.spans.pending).toBe(5);
  });
  test('a silly row on a shared module charges its lines to the row\'s users; totals add up', () => {
    expect(ruled.sillyShared).toEqual([{ module: '@wildshard/format/src/format/shared.ts', users: ['b'], lines: 1, key: '@wildshard/format/src/format/shared.ts' }]);
    const totals = shardTotals(ruled, ['a', 'b']);
    expect(totals.get('a')).toEqual({ modules: 3, lines: 13, format: 5, platform: 4, pending: 3, 'no-row': 4, 'charged-back': 2, silly: 0, option: 0, charged: 6 });
    expect(totals.get('b')).toEqual({ modules: 1, lines: 3, format: 0, platform: 0, pending: 0, 'no-row': 3, 'charged-back': 0, silly: 1, option: 0, charged: 4 });
  });
  test('a silly row none of whose users reach the module prints instead of vanishing', () => {
    const orphan = applyRegister(modules, tree, [row('@wildshard/format/src/format/shared.ts', 'silly', { users: ['gone'] })], { today });
    expect(orphan.sillyShared).toEqual([{ module: '@wildshard/format/src/format/shared.ts', users: [], lines: 1, key: '@wildshard/format/src/format/shared.ts' }]);
    const report = { products: [], format: '0.0.0', today, ruled: orphan, options: [], totals: shardTotals(orphan, ['a', 'b']) };
    expect(formatTable(report)).toContain('silly row, no current user: @wildshard/format/src/format/shared.ts (1 lines)');
  });
  test('a named default export answers to its own name too', () => {
    expect(tree.read('src/client/game/feature/named-default.ts').declarations.map(d => d.names)).toEqual([['default', 'Foo']]);
  });
  test('a platform verdict without a decision id refuses', () => {
    expect(() => applyRegister(modules, tree, [{ key: 'src/client/game/feature/a.ts', verdict: 'engine', users: [] }], { today })).toThrow(/without a decision id/u);
    expect(() => applyRegister(modules, tree, [{ key: 'src/client/game/feature/a.ts', verdict: 'game', decision: '', users: [] }], { today })).toThrow(/without a decision id/u);
  });
  test('the real register reads and every product run prints both readings', () => {
    const report = rule(['test/fixtures/host-ruler/closure-a', builtFolder('pine-hollow')], { today });
    expect(report.totals.get('pine-hollow')!.lines).toBe(report.oneUser.get('pine-hollow')!.lines);
    expect(formatTable(report)).toMatch(/\| pine-hollow +\|/u);
  });
});
