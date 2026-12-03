// oxlint-disable-next-line import/no-nodejs-modules -- Exercise the real ratchet CLI against isolated source roots.
import { spawnSync } from 'node:child_process';
// oxlint-disable-next-line import/no-nodejs-modules -- Own only this fixture's source and baseline files.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Resolve the CLI independently from the fixture root.
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { fullRatchetFiles } from '../lint/ratchet-files.mjs';

test('full census crosses an ignored parent with explicit source coverage', () => {
  const root = mkdtempSync(resolve('tmp/ratchet-coverage-'));
  try {
    const file = 'src/client/engine/ratchet-test/positive.ts';
    mkdirSync(resolve(root, file, '..'), { recursive: true });
    writeFileSync(resolve(root, file), 'export const roll = Math.random();\n');
    writeFileSync(resolve(root, 'src/ignored.generated.ts'), 'export const ignored = 1;');
    const baseline = resolve(root, 'ratchet.json');
    // DT3a: the shard rules this census once counted moved to the SDK; an engine rule with a recorded ceiling stands in.
    const policy = { 'wildshard/no-raw-random-time': { [file]: 1 } };
    writeFileSync(baseline, JSON.stringify(policy));
    expect(fullRatchetFiles(root, ['**/*.generated.ts'], {})).toEqual([file]);
    const result = spawnSync(process.execPath, [resolve('lint/ratchet.mjs'), '--root', root, '--baseline', baseline], {
      encoding: 'utf8', env: Object.fromEntries(Object.entries(process.env).filter(([key]) =>
        key !== 'WS_GENERATION_TREE_FILES' && key !== 'WS_GENERATION_TREE_ROOT')),
    });
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toContain('Ratchet census: 1 explicit files linted');
    expect(JSON.parse(readFileSync(baseline, 'utf8'))).toEqual(policy);
    writeFileSync(resolve(root, file), `${readFileSync(resolve(root, file), 'utf8')}export const again = Math.random();\n`);
    const increased = spawnSync(process.execPath, [resolve('lint/ratchet.mjs'), '--root', root, '--baseline', baseline], {
      encoding: 'utf8', env: Object.fromEntries(Object.entries(process.env).filter(([key]) =>
        key !== 'WS_GENERATION_TREE_FILES' && key !== 'WS_GENERATION_TREE_ROOT')),
    });
    expect(increased.status).toBe(1);
    expect(increased.stderr).toContain('was 1, now 2');
    expect(JSON.parse(readFileSync(baseline, 'utf8'))).toEqual(policy);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('the ratchet refuses stale paths even with zero counts or an empty measurement scope', () => {
  mkdirSync('tmp', { recursive: true });
  const root = mkdtempSync(resolve('tmp/ratchet-paths-')), baseline = resolve(root, 'ratchet.json'), paths = resolve(root, 'paths.json');
  const run = (policy: object) => {
    writeFileSync(baseline, JSON.stringify(policy));
    return spawnSync(process.execPath, [resolve('lint/ratchet.mjs'), '--root', root, '--baseline', baseline, '--update', '--files-from', paths], { encoding: 'utf8' });
  };
  try {
    mkdirSync(resolve(root, 'src')); writeFileSync(resolve(root, 'src/live.ts'), 'export const live = 1;');
    writeFileSync(paths, '[]');
    for (const count of [0, 7]) {
      const policy = { 'wildshard/no-raw-random-time': { 'src/gone.ts': count } }, result = run(policy);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('Stale ratchet allowance: wildshard/no-raw-random-time src/gone.ts');
      expect(JSON.parse(readFileSync(baseline, 'utf8'))).toEqual(policy);
    }
    for (const identity of ['src/gone.ts', 'src/gone.ts#GoneSchema', 'src']) {
      const policy = identity === 'src'
        ? { 'wildshard/no-raw-random-time': { [identity]: 0 } }
        : { allow: { 'wildshard/explicit-schema-types': { [identity]: 'historical' } } };
      expect(run(policy).stderr).toContain('names no existing file');
    }
    const valid = { allow: { 'wildshard/engine-words': { 'src/live.ts': 'existing file' },
      'shardfile/custom-sections': { 'demo/custom/weather': 'logical section identity' } },
    'wildshard/no-raw-random-time': { 'src/live.ts': 1 } };
    const result = run(valid);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(JSON.parse(readFileSync(baseline, 'utf8'))).toEqual(valid);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
