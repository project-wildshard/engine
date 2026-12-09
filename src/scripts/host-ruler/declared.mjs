// HOST-AUDIT HA4 (meta docs/plans-jake/0review-2026-10-22-opus-host-audit-PLAN.md): the four product counters of
// shard-format's one-way ratchet (HA1, shard-format `src/tools/one-way-products.ts`), read the same way from the built
// products the ruler measures: server hosts, `client/plan` kinds, `sections/<name>.json` and registered named-file
// families that exactly one product declares. The register keeps them (`counts`), so engine's count and format's agree.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// A static import links before the hook runs; format ships raw .ts under node_modules (format-hook.mjs's header).
await import('../format-hook.mjs');
const { platformFileFamily } = /** @type {{ platformFileFamily: (name: string, schema?: string) => { pattern: RegExp } | undefined }} */ (
  await import('@wildshard/format/platformFileFamilies'));

/** The counter names, spelled as format's `one-way-baseline.json` spells them. */
export const COUNTERS = Object.freeze({
  hosts: 'products.single-shard-server-hosts',
  kinds: 'products.single-shard-page-features',
  sections: 'products.single-shard-sections',
  families: 'products.single-shard-file-families',
});

/** @param {unknown} value @returns {Record<string, unknown>} */
const object = value => typeof value === 'object' && value !== null && !Array.isArray(value) ? /** @type {Record<string, unknown>} */ (value) : {};
/** @param {unknown} value @returns {unknown[]} */
const rows = value => Array.isArray(value) ? value : [];
/** @param {string} file */
const json = file => JSON.parse(readFileSync(file, 'utf8'));

/** What one built product declares: its server hosts, page kinds, sections and named-file families.
 * @param {string} dir a built product (holds shard.json) */
export function declaredFacts(dir) {
  const shard = object(json(join(dir, 'shard.json')));
  const sectionDir = join(dir, 'sections');
  const files = existsSync(sectionDir) ? readdirSync(sectionDir, { recursive: true, encoding: 'utf8' }).filter(path => path.endsWith('.json')).sort() : [];
  const sections = files.map(path => path.replace(/\.json$/u, ''));
  const hosts = new Set(files.filter(path => path.startsWith('server/'))
    .flatMap(path => rows(object(json(join(sectionDir, path))).hosts).map(row => object(row).host).filter(host => typeof host === 'string')));
  const plan = rows(shard.sections).map(object).find(row => row.name === 'client/plan');
  const kinds = plan === undefined ? [] : rows(object(json(join(dir, String(plan.path)))).features).map(row => object(row).kind).filter(kind => typeof kind === 'string');
  const families = new Set();
  for (const entry of [...rows(shard.files), ...rows(object(shard.admission).server)].map(object)) {
    if (entry.kind !== 'json' || typeof entry.name !== 'string') continue;
    const schema = entry.schema ?? object(entry.jsonSchema).$comment;
    const family = platformFileFamily(entry.name, typeof schema === 'string' ? schema : undefined);
    if (family !== undefined) families.add(family.pattern.source);
  }
  return { slug: String(object(shard.identity).slug ?? dir.split('/').at(-1)), hosts: [...hosts].sort(), kinds: [...new Set(kinds)].sort(), sections, families: [...families].sort() };
}

/** Per counter, each name exactly one product declares and that product, and the count.
 * @param {readonly ReturnType<typeof declaredFacts>[]} facts */
export function declaredCounts(facts) {
  /** @type {Record<string, number>} */
  const counts = {};
  /** @type {Record<string, Record<string, string>>} */
  const names = {};
  for (const [field, counter] of /** @type {[keyof typeof COUNTERS, string][]} */ (Object.entries(COUNTERS))) {
    /** @type {Map<string, Set<string>>} */
    const users = new Map();
    for (const fact of facts) for (const name of fact[field]) users.set(name, (users.get(name) ?? new Set()).add(fact.slug));
    const one = [...users].filter(([, slugs]) => slugs.size === 1).sort(([a], [b]) => a.localeCompare(b));
    counts[counter] = one.length;
    names[counter] = Object.fromEntries(one.map(([name, slugs]) => [name, [...slugs][0] ?? '']));
  }
  return { counts, names };
}
