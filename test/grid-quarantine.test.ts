// oxlint-disable-next-line import/no-nodejs-modules -- Pin the original case and workflow at its quarantine boundary.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

test('the blocking grid case keeps every original clock, pixel and road assertion', () => {
  const source = readFileSync('src/scripts/parity/boot-smoke.mjs', 'utf8');
  expect(source).not.toContain('quarantinedGrid');
  expect(source).not.toContain('gridReporting');
  expect(source).toContain('deadline = Date.now() + 150000;');
  expect(source).toContain('deadline = Date.now() + 90000;');
  expect(source).toContain("'grid preparation', deadline, observeGridWait");
  expect(source).toContain('await until(page, faults, () => gameplay(true)');
  expect(source).toContain("await untilLiveFrames(page, faults, initial.frame, 10, 'ten live gameplay frames')");
  expect(source).toContain("await (captureGameplay === undefined || mode === 'grid'");
  expect(source).toContain("captureBootFrame(page, mode === 'grid' ? 'grid HOME'");
  expect(source).toContain('await bootCellRoad(page, faults, frames, roadDeadline)');
  expect(source).toContain('await bootSignalRoad(page, faults, frames, roadDeadline)');
  expect(source).toContain('elapsedMs: Date.now() - started');
});
