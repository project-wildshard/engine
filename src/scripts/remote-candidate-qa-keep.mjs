// Lane remote-qa (draft): `node --import <this file>` on the remote candidate QA runner. With WS_QA_KEEP_DIR set, each release
// scratch directory (`<root>/tmp/<lane>/qa-*`, `zone-*`) is copied there just before release-run.mjs removes it, so the
// workflow uploads the run's videos and screens. Profiles and the owned candidate certificate are left out; the QA code and
// its verdicts are unchanged. Only Node builtins and the runner half, so the workflow's sparse checkout holds both files.
import fs, { existsSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { isScratch, keepScratch } from './remote-candidate-qa-runner.mjs';

const keep = process.env.WS_QA_KEEP_DIR, lane = process.env.WS_LANE_NAME ?? 'release';
if (keep !== undefined && keep !== '') {
  const remove = fs.rmSync;
  fs.rmSync = (path, options) => {
    try { if (typeof path === 'string' && options?.recursive === true && isScratch(path, lane) && existsSync(path)) keepScratch(path, keep); }
    catch (error) { console.error(`remote-qa keep: ${error instanceof Error ? error.message : String(error)}`); }
    remove(path, options);
  };
  syncBuiltinESMExports();
}
