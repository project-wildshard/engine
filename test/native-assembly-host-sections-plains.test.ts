// FORMAT-PRUNE FP16: one pinned shard's hostless, planless and folded proofs (test/fixtures/nativeHostSections.ts holds them and
// the helpers). QA 11-25 row 33 split native-assembly-host-sections.test.ts per pinned shard to keep each file under 60 s.
import { expect, test } from 'vitest';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { shipsPlanFile } from '../src/test/game/shippedPlan';
import { DERIVED, FAMILY, hostlessProof, hostRows, open, planless, rewritten, shipped, worldProof } from './fixtures/nativeHostSections';

// Nalati's fold runs in native-assembly-host-sections-plains-folded.test.ts.
hostlessProof('nalati-grasslands');
worldProof('nalati-grasslands');

// HOST-AUDIT (lane f114-pins2): the family is the first one the pin still writes in a section (r27 stands its riding
// hosts from its boot and world rows and writes no server/riding, so the boss family is the subject there)
test('a plan file beside the server sections, or a section holding another family, is refused (FP21)', async () => {
  const fixture = await shipped('nalati-grasslands'), rows = hostRows(fixture), product = fixture.product as unknown as { has(name: string): boolean };
  const family = FAMILY.find(([name, owns]) => product.has(name) && rows.some(row => owns(row.host)));
  if (family === undefined) throw new Error('The pin writes no host family section');
  const [name, owns] = family, own = rows.filter(row => owns(row.host)), other = rows.find(row => !owns(row.host) && !DERIVED.has(row.host));
  if (other === undefined) throw new Error('The pin writes no host of another family');
  await expect(open(fixture, rewritten(fixture, own, new Map([[name, own]])))).rejects.toThrow('not both');
  const { product: written } = shipsPlanFile(fixture.product) ? { product: planless(fixture) } : fixture;
  const mixed = { ...written, section: (section: string): unknown => section === name ? { version: 1, hosts: [...own, other] } : written.section(section as never) } as ShardFolder;
  await expect(open(fixture, mixed)).rejects.toThrow('holds its own family');
});
