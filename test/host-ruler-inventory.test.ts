// HOST-RULER HR7, HR8 (meta docs/plans/HOST-RULER-PLAN.md): optional sub-rows and the inventory. Split from
// host-ruler.test.ts (lane int-polish, 0.118).
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { applyRegister, createTreeReader, formatInventory, formatTable, inventory, OPTIONS, optionCharges, shardTotals, measure, folderRootModules, reach, rule, TABLES } from '../src/scripts/host-ruler.mjs';
import { builtFolder } from '../src/test/game/builtFolder';
import { CLIENT_PLAN, clientPlanRoots } from '../src/scripts/host-ruler/roots.mjs';

const reader = createTreeReader();
const plan = clientPlanRoots();

describe('optional sub-rows (HR7, HA0 c)', () => {
  const c = folderRootModules('test/fixtures/host-ruler/option-c', { plan });
  const d = folderRootModules('test/fixtures/host-ruler/option-d', { plan });
  const modules = measure([c, d], reader);
  // FORMAT-PRUNE FP20: the species program's catalogue was the table's one charged option; it is gone, so the charge is
  // proved on a binding both products' module carries but only one product's option would run.
  const charged = [{ kind: 'quest.composition', option: 'figures', bindings: ['src/client/game/shardfile/clientQuestComposition.ts#installEntryRangedPage'] }];
  const charges = optionCharges(modules, [c, d], reader, charged);

  test('two products reach one module; the one setting the option alone is charged its binding', () => {
    expect(modules.get('src/client/game/shardfile/clientQuestComposition.ts')?.users).toEqual(['option-c', 'option-d']);
    expect(c.options).toEqual(['debug.expose.source', 'quest.composition.figures']);
    expect(optionCharges(modules, [c, d], reader)).toEqual([]);
    expect(charges).toEqual([{ key: 'src/client/game/shardfile/clientQuestComposition.ts#installEntryRangedPage', user: 'option-c', option: 'quest.composition.figures', lines: expect.any(Number) }]);
    expect(charges[0]!.lines).toBeGreaterThan(2);
    const totals = shardTotals(applyRegister(modules, reader, [], { today: '2026-11-13' }), ['option-c', 'option-d'], charges);
    expect(totals.get('option-c')!.option).toBe(charges[0]!.lines);
    expect(totals.get('option-d')!.option).toBe(0);
  });
  test('a branch\'s imports are held back for a product without the option', () => {
    expect([...d.held].map(edge => edge.split('\0')[1])).toContain('src/client/game/quest/figures.ts');
    expect(c.held.size).toBe(0);
    // A held edge cuts only that import: figures.ts is still shared through other paths today.
    const tree = createTreeReader({ root: 'test/fixtures/host-ruler/tree', formatDir: 'test/fixtures/host-ruler/tree/format' });
    const edge = new Set(['src/client/game/feature/a.ts\0src/client/game/session/hudExtra.ts']);
    expect(reach(['src/client/game/feature/a.ts'], tree, TABLES, edge).has('src/client/game/session/hudExtra.ts')).toBe(false);
    expect(reach(['src/client/game/feature/a.ts'], tree, TABLES).has('src/client/game/session/hudExtra.ts')).toBe(true);
  });
  test('an option row\'s kind binding roots nothing without its option: debug.expose without a dressing source', () => {
    expect(d.roots).not.toContain('src/client/game/shardfile/sceneDressing.ts');
  });
  test('every option the table does not name prints as unmeasured, never free', () => {
    expect(d.unmeasuredOptions).toEqual(['debug.expose.name', 'quest.composition.file', 'quest.composition.id']);
    const report = rule(['test/fixtures/host-ruler/option-c', 'test/fixtures/host-ruler/option-d'], { today: '2026-11-13', register: [] });
    const out = formatTable(report);
    expect(out).toContain('unmeasured option: quest.composition.file (option-c, option-d)');
  });
  test('each option binding is used only by its option', () => {
    const source = (path: string) => readFileSync(path, 'utf8');
    for (const entry of OPTIONS) for (const key of entry.bindings) {
      const [module, binding] = key.split('#') as [string, string];
      expect(reader.read(module).declarations.some(row => row.names.includes(binding)), key).toBe(true);
      const where = entry.from ?? CLIENT_PLAN;
      // A branch import is named twice in `from`: its import and its one use. A kind binding is named by clientPlan.ts.
      const count = source(where).split(new RegExp(String.raw`\b${binding}\b`, 'u')).length - 1;
      if (entry.from === undefined) expect(count, key).toBeGreaterThan(0);
      else expect(count, key).toBe(2);
    }
  });
});

describe('the inventory (HR8, HA1)', () => {
  const report = rule(['test/fixtures/host-ruler/closure-a', builtFolder('pine-hollow')], { today: '2026-11-13' });
  const rows = inventory(report, { sharddev: 'test/fixtures/host-ruler/tree' });
  const byModule = new Map(rows.map(row => [row.module, row]));

  test('every engine layer module, every published format module and the sdk, once each', () => {
    expect(new Set(rows.map(row => row.module)).size).toBe(rows.length);
    expect(rows.filter(row => row.layer === 'format').every(row => reader.format.published(row.module.slice('@wildshard/format/'.length)))).toBe(true);
    expect(rows.some(row => row.module.endsWith('.test.ts'))).toBe(false);
    expect(byModule.get('sharddev/src/sharddev/bake/run.ts')).toEqual({ module: 'sharddev/src/sharddev/bake/run.ts', layer: 'sdk', lines: 1, users: ['build-time'], register: '-', entry: 'none' });
    expect(rows.filter(row => row.layer.endsWith('/engine')).length).toBeGreaterThan(500);
    // Every TypeScript module a product reaches is in the inventory with the same users (data files count no lines).
    for (const [module, use] of report.modules) if (/\.tsx?$/u.test(module)) expect(byModule.get(module)?.users, module).toEqual(use.users);
  });
  test('it names the entry table, the register row and the users', () => {
    expect(byModule.get('src/client/game/shardfile/clientMeadow.ts')).toMatchObject({ users: ['closure-a'], entry: 'kind world.grass-field, kind world.meadow' });
    expect(byModule.get('src/client/game/shardfile/worldScenes.ts')?.entry).toContain('section world/scenes');
    expect(byModule.get('src/client/game/shardfile/clientForestPage.ts')?.register).toBe('silly G571');
    expect(byModule.get('src/server/game/shardfile/nativeAssemblyHosts.ts')?.entry).toBe('section held/melee');
    expect(formatInventory(rows.slice(0, 2)).split('\n')).toHaveLength(4);
  });
});
