// @vitest-environment node
// Meta FAST-ENGINE-RELEASE FER2h: on 11-30 four `check:cook-record` STOPs came from edits that changed no cook byte: a
// comment, and the worker's queue. The hash reads each source file as TypeScript's printer writes it with comments
// removed, and its closure starts at the job's supervisor (`cookRunJob.ts`), so the worker's queue is outside it.
// oxlint-disable-next-line import/no-nodejs-modules -- The hash reads the checkout's files.
import {readFileSync} from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules -- Checkout paths.
import {resolve} from 'node:path';
import {expect, it} from 'vitest';
import {cookHash} from '../src/scripts/cookHash';

const root = resolve('.');
/** The checkout as it is, but for one file's text. */
const swap = (path: string, edit: (text: string) => string) => (file: string): Uint8Array =>
  (file === path ? new TextEncoder().encode(edit(readFileSync(file, 'utf8'))) : readFileSync(file));
const at = (name: string): string => resolve(root, 'src/cook/game', name);

it('a comment edit and a worker queue edit keep the hash; a shardCook.ts change moves it', () => {
  const now = cookHash(root);
  expect(now.files).toContain('src/cook/game/shardCook.ts');
  expect(now.files).toContain('src/cook/game/cookRunJob.ts');
  expect(now.files).not.toContain('src/cook/game/cookWorker.ts');
  const comment = (text: string): string => `// a note\n${text.replace(/^import /mu, '/* and another */\nimport ')}\n// the end\n`;
  expect(cookHash(root, swap(at('cookJob.ts'), comment)).cookHash).toBe(now.cookHash);
  expect(cookHash(root, swap(at('shardCook.ts'), comment)).cookHash).toBe(now.cookHash);
  const queue = (text: string): string => text.replace('const MAX_JOB_SLOTS = 7', 'const MAX_JOB_SLOTS = 6');
  expect(queue(readFileSync(at('cookWorker.ts'), 'utf8'))).not.toBe(readFileSync(at('cookWorker.ts'), 'utf8'));
  expect(cookHash(root, swap(at('cookWorker.ts'), queue)).cookHash).toBe(now.cookHash);
  const code = (text: string): string => `${text}\nexport const moved = 1;\n`;
  expect(cookHash(root, swap(at('shardCook.ts'), code)).cookHash).not.toBe(now.cookHash);
}, 120_000);
