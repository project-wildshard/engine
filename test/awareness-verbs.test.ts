// oxlint-disable-next-line import/no-nodejs-modules -- Bound the physical visit and independent native replay.
import {spawnSync} from 'node:child_process';
// oxlint-disable-next-line import/no-nodejs-modules -- Resolve only the maintained fixture.
import {resolve} from 'node:path';
// oxlint-disable-next-line import/no-nodejs-modules -- The strict loader requires an absolute URL.
import {pathToFileURL} from 'node:url';
import {expect,test} from 'vitest';

test('real horse-plains inputs raise living herd awareness from unaware to full, replayed fresh and from a rising checkpoint',()=>{
  const child=spawnSync(process.execPath,['--import',pathToFileURL(resolve('src/scripts/sim-node-loader.mjs')).href,
    resolve('test/fixtures/headless/plains-awareness-run.ts')],{encoding:'utf8',timeout:175_000});
  console.info(child.stdout);
  expect(child.status,child.stdout+child.stderr+String(child.error??'')+(child.signal??'')).toBe(0);expect(child.stdout).toContain('"story":"native-awareness"');
},180_000);
