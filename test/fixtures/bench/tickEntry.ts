// ENGINE-BENCHMARKS EB15: one run of the Node tick bench, in its own process. src/scripts/bench/tick.mjs builds this with
// build-server.mjs `--entry` (the commit's own server code, rapier.wasm beside it) and runs it once per run; it is never run by
// hand or by a test. It opens the product at `product`, runs test/fixtures/roomTick.ts's room (32 bots, `warm` then `ticks`
// timed ticks), and writes one JSON line to stdout: every timed tick's milliseconds, the work's digest (SHA-256 of the
// serialized host snapshot after the last tick) and every byte the bots sent and heard.
//   node <bundle>/tick.mjs '{"product":"<abs dir>","warm":300,"ticks":1800}'
// oxlint-disable-next-line import/no-nodejs-modules -- A bench process reads its own wasm and hashes its result.
import { createHash } from 'node:crypto';
// oxlint-disable-next-line import/no-nodejs-modules -- A bench process reads its own wasm and hashes its result.
import { readFileSync } from 'node:fs';
import { loadRapier } from '../../../src/shared/engine/physics/rapier';
import { serializeSimSnapshot, snapshotSimHostBytes } from '../../../src/shared/engine/sim/snapshot';
import { residentAt, run } from '../roomTick';

interface Args { product: string; warm: number; ticks: number }
const parsed = JSON.parse(process.argv[2] ?? '{}') as Partial<Args>;
if (typeof parsed.product !== 'string' || typeof parsed.warm !== 'number' || typeof parsed.ticks !== 'number' || !Number.isInteger(parsed.warm) || !Number.isInteger(parsed.ticks)) throw new Error('tickEntry takes {"product","warm","ticks"}');
const args: Args = { product: parsed.product, warm: parsed.warm, ticks: parsed.ticks };
const rapier = await loadRapier(readFileSync(new URL('rapier.wasm', import.meta.url)));
const live = await residentAt(args.product, rapier);
const result = run(live, { warm: args.warm, ticks: args.ticks });
const digest = createHash('sha256').update(serializeSimSnapshot(snapshotSimHostBytes(live.host))).digest('hex');
live.dispose();
process.stdout.write(`${JSON.stringify({ samples: result.samples, digest, wireBytes: result.wireBytes, creatures: result.creatures, moved: result.moved })}\n`);
