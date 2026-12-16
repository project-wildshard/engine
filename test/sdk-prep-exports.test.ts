// Lane sdk-prep: the sdk re-exports these two engine modules for shard tests (SHARD-COMPAT SI6), so the package must export
// them. readHeldSlots (ha14, ha14-2): Nalati's four headless fixtures read the held slots through it, arms first, in place
// of `held/slots.json` by name. hostWorldSenses (ha20-2): Nalati's `stealth-journey` asks the room's senses through it, in
// place of importing worldSenses.ts by the engine package's path.
import {describe, expect, it} from 'vitest';

describe('the package exports the modules the sdk re-exports for shard tests (sdk-prep)', () => {
  it('exports readHeldSlots and armsSlots (no items.arms, no arms rows)', async () => {
    const {armsSlots, readHeldSlots} = await import('@wildshard/engine/game/shardfile/armsSlots');
    expect(typeof readHeldSlots).toBe('function');
    expect(armsSlots({} as Parameters<typeof armsSlots>[0])).toBeUndefined();
  });

  it('exports hostWorldSenses, undefined for a host without actors/senses', async () => {
    const {hostWorldSenses} = await import('@wildshard/engine/game/shardfile/worldSenses');
    expect(hostWorldSenses({} as Parameters<typeof hostWorldSenses>[0])).toBeUndefined();
  });
});
