import { afterEach, expect, test } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { apiOutputs, apiSurface } from '../src/scripts/gen-api.mjs';

// meta DEV-TOOLS DT2c: the API docs read engine's own package.json `exports` at the repo root. Before, the surface
// looked for engine at src/engine/ (gone with the lean layout) and silently listed only the format package.
const trees: string[] = [];
afterEach(() => { for (const tree of trees.splice(0)) rmSync(tree, { recursive: true, force: true }); });

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'gen-api-'));
  trees.push(root);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}
const engine = JSON.stringify({ name: '@wildshard/engine', exports: { './core/one': './src/shared/one.ts', './data': './src/shared/data.json', './package.json': './package.json' } });
const files = {
  'package.json': engine,
  'src/shared/one.ts': '/** Adds one. */\nexport const addOne = (n: number): number => n + 1;\n',
  'src/shared/data.json': '{}',
  'node_modules/@wildshard/format/package.json': JSON.stringify({ name: '@wildshard/format', exports: { './wire': './src/format/wire.ts' } }),
  'node_modules/@wildshard/format/src/format/wire.ts': '/** One wire frame. */\nexport interface Wire { v: number }\n',
  'src/server/engine/level/context.ts': 'export interface LevelContext {\n  /** The time. */\n  now(): number\n}\n',
  'src/client/game/plugin/context.ts': 'export interface ShardContext {\n  /** The shard. */\n  name: string\n}\n',
  'docs/.keep': '',
};

test('the surface lists engine exports from the root package.json, code modules only', () => {
  const root = tree(files);
  const surface = apiSurface(root);
  expect(surface.indexes['engine']).toEqual([{ name: 'addOne', kind: 'const', doc: 'Adds one.', from: '@wildshard/engine/core/one' }]);
  expect(surface.indexes['format']?.map((row) => row.name)).toEqual(['Wire']);
  const exportsPage = apiOutputs(root, surface)['docs/api/EXPORTS.md'] ?? '';
  expect(exportsPage).toContain('### `@wildshard/engine` (`package.json`)');
  expect(exportsPage).toContain('### `@wildshard/format` (`node_modules/@wildshard/format/package.json`)');
});

test('a missing package.json is an error, never an empty index', () => {
  const { 'package.json': _engine, ...noEngine } = files;
  expect(() => apiSurface(tree(noEngine))).toThrow('gen-api: no @wildshard/engine package.json at package.json');
  const { 'node_modules/@wildshard/format/package.json': _format, ...noFormat } = files;
  expect(() => apiSurface(tree(noFormat))).toThrow('gen-api: no @wildshard/format package.json at node_modules/@wildshard/format/package.json');
});
