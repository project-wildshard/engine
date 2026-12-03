// ENGINE-BENCHMARKS EB17: what one save of a room costs. After the room's timed ticks, the host is snapshotted, serialized,
// decoded and restored into a fresh resident, each step timed apart; the serialized length is exact, so it is a budget
// (`save/<slug>/chars`, a soft line only, D5), and the times are read only through the tick compare. The restored host's own
// snapshot must serialize to the same string: its digest equals the saved one, or the save lost something.
// oxlint-disable-next-line import/no-nodejs-modules -- A save's digest is a SHA-256.
import { createHash } from 'node:crypto';
import { diagnosticNow } from '../../../src/shared/engine/core/clock';
import type { Rapier } from '../../../src/shared/engine/physics/rapier';
import { decodeSimSnapshotBytes, serializeSimSnapshot, snapshotSimHostBytes } from '../../../src/shared/engine/sim/snapshot';
import { createNativeHeadlessResident, type NativeHeadlessResident } from '../../../src/server/host/headlessRuntime';
import { residentInput } from '../roomTick';

export interface SaveCycle { snapshotMs: number; serializeMs: number; decodeMs: number; restoreMs: number; chars: number; digest: string; restoredDigest: string }
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/** One save of `live` (opened from the product at `directory`) and its restore; the restored resident is disposed. */
export async function saveCycle(live: NativeHeadlessResident, directory: string, rapier: Rapier): Promise<SaveCycle> {
  const input = await residentInput(directory, rapier);
  const begun = diagnosticNow(), bytes = snapshotSimHostBytes(live.host);
  const snapped = diagnosticNow(), serialized = serializeSimSnapshot(bytes);
  const written = diagnosticNow(), decoded = decodeSimSnapshotBytes(serialized);
  const read = diagnosticNow(), restored = await createNativeHeadlessResident(input, decoded);
  const done = diagnosticNow();
  try {
    return { snapshotMs: snapped - begun, serializeMs: written - snapped, decodeMs: read - written, restoreMs: done - read, chars: serialized.length,
      digest: sha256(serialized), restoredDigest: sha256(serializeSimSnapshot(snapshotSimHostBytes(restored.host))) };
  } finally { restored.dispose(); }
}
