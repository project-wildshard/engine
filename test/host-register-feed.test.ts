// HOST-AUDIT HA4 (meta docs/plans-jake/0review-2026-10-22-opus-host-audit-PLAN.md): the ruler recounts each host's real
// users over every pinned product and the committed register must agree. A pin that changes who reaches a host, or the
// one-user counters, changes the register in the same commit: node src/scripts/host-ruler.mjs --products out/* --feed.
// oxlint-disable-next-line import/no-nodejs-modules -- Reads the committed register and pins as text.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { rule } from '../src/scripts/host-ruler.mjs';
import { feedRegister, readHostRegister } from '../src/scripts/host-ruler/register.mjs';
import { builtFolder } from '../src/test/game/builtFolder';

const pins = (JSON.parse(readFileSync('test/pins/shardfiles.json', 'utf8')) as { shards: { slug: string }[] }).shards.map(pin => pin.slug);
const register = readHostRegister();
const report = rule(pins.map(builtFolder), { register: register.rows });

describe('the register is what the pinned products measure', () => {
  test('every row names the products that reach its module, and the four one-user counters match', () => {
    expect(feedRegister(register, report.modules, report.declared.counts).changes, 'run node src/scripts/host-ruler.mjs --products out/* --feed').toEqual([]);
  });
  test('the counters are shard-format HA1\'s, by name (its one-way-baseline.json at 7fb179e: 15, 28, 16, 68)', () => {
    expect(Object.keys(register.counts).sort()).toEqual(['products.single-shard-file-families', 'products.single-shard-page-features',
      'products.single-shard-sections', 'products.single-shard-server-hosts']);
    for (const [name, count] of Object.entries(register.counts)) expect(Object.keys(report.declared.names[name] ?? {}), name).toHaveLength(count);
  });
});
