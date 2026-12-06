// A land refuses a shell whose Node major is not the one `.node-version` pins (the Node CI runs).
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {afterEach, expect, test} from 'vitest';
import {nodeMajorRefusal} from '../scripts/node-major.mjs';

/** @type {string[]} */
const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, {recursive: true, force: true}); });

/** @param {string | undefined} pin */
function checkout(pin) {
  const parent = resolve(process.env.VITEST_TMP_ROOT ?? 'tmp/vitest');
  mkdirSync(parent, {recursive: true});
  const root = mkdtempSync(join(parent, 'node-major-'));
  roots.push(root);
  if (pin !== undefined) writeFileSync(join(root, '.node-version'), pin);
  return root;
}

test('the pinned major passes, whatever its minor, and a checkout with no pin is left alone', () => {
  expect(nodeMajorRefusal(checkout('26\n'), '26.13.1')).toBe('');
  expect(nodeMajorRefusal(checkout('v26.1.0'), '26.13.1')).toBe('');
  expect(nodeMajorRefusal(checkout(undefined), '24.18.1')).toBe('');
});

test('another major is refused with the pinned one named, and so is a pin with no major', () => {
  const refusal = nodeMajorRefusal(checkout('26\n'), '24.18.1');
  expect(refusal).toContain('Node 24.18.1');
  expect(refusal).toContain('pins Node 26');
  expect(nodeMajorRefusal(checkout('26\n'), '2.6.0')).not.toBe('');
  expect(nodeMajorRefusal(checkout('lts/*'), '26.13.1')).toContain('names no Node major');
});

test('land refuses before anything else touches the worktree', () => {
  const land = readFileSync(new URL('../scripts/.kit/land.mjs', import.meta.url), 'utf8');
  expect(land).toMatch(/nodeMajorRefusal\(this\.root,process\.versions\.node\)/u);
});
