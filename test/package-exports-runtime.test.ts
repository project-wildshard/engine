// Lane f114-tail: the engine paths a consumer builds at runtime. A name made from a template string (`${ENGINE}/scripts/
// ${name}`) is no import specifier, so a scan of consumers' imports misses it: the nuke lane's cf75dfad1 dropped the
// `./scripts/boot-memory-peak.mjs` key and sdk main went red (`wildshard memory`). Each row names its reader; a key or
// a file dropped from here fails this test before a consumer finds out. Add a row when a consumer builds a new name.
import {existsSync, readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';

/** `@wildshard/engine/<key>` specifiers a consumer resolves by a built name, and who builds it. */
const RESOLVED: Readonly<Record<string, string>> = {
  // script-paths: an export key, `@wildshard/engine/scripts/...`, not a path in this repo
  'scripts/boot-memory-peak.mjs': 'sharddev packages/dev/scripts/memory-product.mjs (`${ENGINE}/scripts/boot-memory-peak.mjs`)',
  'package.json': 'sharddev packages/dev/scripts/memory-product.mjs (`${ENGINE}/package.json`)',
};

/** Engine scripts sharddev reads by file path, `engineScriptUrl(engine, name)` in packages/dev/scripts/dev-world.mjs. */
const READ_BY_PATH = ['bake-loader.mjs', 'boot-memory-peak.mjs', 'cook-job.mjs', 'debug-settings.mjs', 'dev-world.mjs', 'rig-listeners.mjs'];

type Target = string | {readonly [condition: string]: Target} | null;

/** The file an `exports` map gives `./<key>` (an exact key, else a one-`*` pattern), for node's `require`/`import`. */
function exported(exports: Readonly<Record<string, Target>>, key: string): string | undefined {
  const wanted = `./${key}`;
  const pick = (target: Target, star: string): string | undefined => {
    if (target === null) return undefined;
    if (typeof target === 'string') return target.replace('*', star);
    for (const condition of ['node', 'import', 'require', 'default']) if (condition in target) return pick(target[condition] ?? null, star);
    return undefined;
  };
  if (wanted in exports) return pick(exports[wanted] ?? null, '');
  for (const [pattern, target] of Object.entries(exports)) {
    const [head, tail, extra] = pattern.split('*');
    if (tail === undefined || extra !== undefined) continue;
    if (wanted.startsWith(head ?? '') && wanted.endsWith(tail) && wanted.length > (head ?? '').length + tail.length) return pick(target, wanted.slice((head ?? '').length, wanted.length - tail.length));
  }
  return undefined;
}

describe('the engine paths consumers build at runtime stay (f114-tail)', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {exports: Record<string, Target>};

  it.each(Object.entries(RESOLVED))('exports ./%s to a file that exists (%s)', key => {
    const file = exported(pkg.exports, key);
    expect(file, `package.json exports no ./${key}`).toBeDefined();
    expect(existsSync(file ?? ''), `./${key} exports ${file}, which does not exist`).toBe(true);
  });

  it.each(READ_BY_PATH)('ships src/scripts/%s, read by path', name => {
    expect(existsSync(`src/scripts/${name}`)).toBe(true);
  });

  it('reads an exports map the way node does', () => {
    const exports = {'./a': './src/a.ts', './b': {types: './b.d.ts', default: './src/b.ts'}, './s/*': './src/s/*.ts', './n': null};
    expect([exported(exports, 'a'), exported(exports, 'b'), exported(exports, 's/x/y'), exported(exports, 'n'), exported(exports, 'c')])
      .toEqual(['./src/a.ts', './src/b.ts', './src/s/x/y.ts', undefined, undefined]);
  });
});
