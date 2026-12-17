// FORMAT-PRUNE FP16: one pinned shard's hostless, planless and folded proofs (test/fixtures/nativeHostSections.ts holds them and
// the helpers). QA 11-25 row 33 split native-assembly-host-sections.test.ts per pinned shard to keep each file under 60 s.
import { expect, test } from 'vitest';
import { NATIVE_ASSEMBLY_FILE } from '@wildshard/format/nativeAssembly';
import type { ShardFolder } from '../src/shared/game/shardfile/shardFolder';
import { shipsPlanFile } from '../src/test/game/shippedPlan';
import { hostlessProof, open, planless, shipped, worldProof } from './fixtures/nativeHostSections';

// Nalati's fold runs in native-assembly-host-sections-plains-folded.test.ts.
hostlessProof('nalati-grasslands');
worldProof('nalati-grasslands');

// HOST-AUDIT (lane f114-pins2): from Nalati r29 (`encounters` on) no pin writes a host family section (its riding hosts stand
// from its boot and world rows, its fights from its encounters' stands, its quest from its quest table), so FP21 is checked
// as Pine's is: a plan file beside `server/world` is refused. Its other half, a family section holding another family's
// host, is retired: no pinned product writes a family section to hold one.
test('a plan file beside server/world is refused (FP21)', async () => {
  const fixture = await shipped('nalati-grasslands'), world = shipsPlanFile(fixture.product) ? planless(fixture) : fixture.product;
  const bytes = new TextEncoder().encode(JSON.stringify(fixture.plan));
  const both: ShardFolder = Object.assign(Object.create(world) as ShardFolder, {
    hasFile: (name: string): boolean => name === NATIVE_ASSEMBLY_FILE || world.hasFile(name),
    file: (name: string) => name === NATIVE_ASSEMBLY_FILE ? Promise.resolve(bytes) : world.file(name),
  });
  await expect(open(fixture, both)).rejects.toThrow('not both');
});
