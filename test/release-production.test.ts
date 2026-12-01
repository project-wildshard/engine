// @vitest-environment node
// Meta FAST-ENGINE-RELEASE FER9 to FER11: the production half as one resumable command. Made-up steps and a ledger in
// memory: nothing is tagged, uploaded or released.
import {expect, test} from 'vitest';
import {finishedConclusion} from '../src/scripts/page-release/npm-final.mjs';
import {productionGap, productionSteps, publishVerdict, runLedger, tagRunAnswer, type Ledger, type ProductionStep} from '../src/scripts/release-production.mjs';
import {taggedRefusal} from '../src/scripts/release-train-proof.mjs';

const memory = () => {
  let ledger: Ledger = {tag: 'v0.1.10', build: 'b', steps: {}};
  return {read: () => structuredClone(ledger), write: (next: Ledger) => { ledger = structuredClone(next); }};
};
const names = ['preflight', 'clone', 'page upload', 'tag', 'signed', 'page go-live', 'static Doctor', 'placed-zone flip', 'cook', 'merge-back'];

test('FER9: stopped after each step in turn, a rerun runs no finished step twice and skips none', async () => {
  for (let stop = 0; stop < names.length; stop++) {
    const ledger = memory(), finished: string[] = [];
    const steps: ProductionStep[] = names.map(name => ({name, cwd: '/', ...(name === 'preflight' ? {always: true} : {})}));
    let crash = true;
    const run = (step: ProductionStep) => {
      if (crash && step.name === names[stop]) { crash = false; return Promise.reject(new Error('SIGTERM')); }
      finished.push(step.name);
      return Promise.resolve(undefined);
    };
    await expect(runLedger({steps, ledger, run, log: () => undefined})).rejects.toThrow(`${names[stop] ?? ''}: SIGTERM`);
    const again = await runLedger({steps, ledger, run, log: () => undefined});
    // The preflight always runs again; every other step finishes exactly once, in order.
    expect(finished.filter(name => name !== 'preflight')).toEqual(names.slice(1));
    expect(again.skipped).toEqual(names.slice(1, Math.max(1, stop)));
  }
});

test('FER9: a ledger entry whose proof no longer holds runs again', async () => {
  const ledger = memory();
  ledger.write({tag: 'v0.1.10', build: 'b', steps: {'page go-live': {at: 'then'}, cook: {at: 'then'}}});
  const ran: string[] = [];
  const steps: ProductionStep[] = [{name: 'page go-live', cwd: '/', proof: () => Promise.resolve(ran.includes('page go-live'))}, {name: 'cook', cwd: '/'}];
  const result = await runLedger({steps, ledger, log: () => undefined, run: step => { ran.push(step.name); return Promise.resolve(undefined); }});
  expect(result).toEqual({ran: ['page go-live'], skipped: ['cook']});
});

function half(state: {uploaded: boolean, served?: string, run?: {publish?: string, pointers?: string, held?: string}, pointersMatch?: boolean}) {
  return productionSteps({tag: 'v0.1.10', root: '/e', clone: '/c', need: what => `<${what}>`, build: () => 'b'.repeat(40),
    cloneAt: () => 'b'.repeat(40), uploaded: () => state.uploaded, tagged: () => undefined,
    served: () => Promise.resolve(state.served === undefined ? undefined : {build: state.served}),
    tagRun: () => Promise.resolve(state.run ?? {publish: 'success', pointers: 'success'}), pointersMatch: () => state.pointersMatch ?? true});
}
const drive = async (steps: ProductionStep[]) => {
  const ran: string[] = [];
  const done = runLedger({steps, ledger: memory(), log: () => undefined, run: async step => { ran.push(step.name); return step.act?.(); }});
  return {ran, done: await done.then(() => 'done', (error: unknown) => (error instanceof Error ? error.message : String(error)))};
};

test('FER10: the page is built and uploaded before the tag, and the tag never runs without that upload', async () => {
  const steps = half({uploaded: false});
  expect(steps.map(step => step.name)).toEqual(names);
  expect(steps.find(step => step.name === 'page upload')?.argv?.()).toEqual(['node', 'src/scripts/page-release.mjs', 'production', 'build,upload']);
  expect(steps.find(step => step.name === 'page go-live')?.argv?.()).toEqual(['node', 'src/scripts/page-release.mjs', 'production', 'check,go-live', '--qa=<staging verdict>']);
  const refused = await drive(steps.filter(step => step.name !== 'page upload'));
  expect(refused.ran).not.toContain('tag');
  expect(refused.done).toMatch(/^tag: no production upload of b{40} in \/c: the tag waits for it/u);
});

test('FER10: the merge-back refuses until production serves the tag\'s build, so the rooms never finish without their page', async () => {
  const build = 'b'.repeat(40);
  expect(productionGap({build}, build)).toBeUndefined();
  expect(productionGap({build: '07264dbf'}, build)).toMatch(/^production serves 07264dbf, not b{40}/u);
  const merge = half({uploaded: true, served: '07264dbf'}).filter(step => step.name === 'merge-back');
  const result = await drive(merge);
  expect(result.ran).toEqual([]);
  expect(result.done).toMatch(/^merge-back: production serves 07264dbf/u);
});

test('FER11: a held publish stops before check; a red pointers job holds only when the pointers differ', async () => {
  const go = (run: {publish?: string, pointers?: string, held?: string}, pointersMatch = true) =>
    drive(half({uploaded: true, served: 'b'.repeat(40), run, pointersMatch}).filter(step => ['signed', 'page go-live'].includes(step.name)));
  const held = await go({publish: 'success', pointers: 'skipped', held: 'bbbbbbb is not signed: packs missing'});
  expect(held.ran).toEqual(['signed']);
  expect(held.done).toBe('signed: the tag\'s publish held: bbbbbbb is not signed: packs missing');
  const matching = await go({publish: 'success', pointers: 'failure'});
  expect(matching).toEqual({ran: ['signed', 'page go-live'], done: 'done'});
  expect(publishVerdict({publish: 'success', pointers: 'failure'}, () => true).note).toMatch(/pointers match/u);
  const differing = await go({publish: 'success', pointers: 'failure'}, false);
  expect(differing.ran).toEqual(['signed']);
  expect(differing.done).toMatch(/^signed: production-pointers is failure and the API's pointers differ .*fix forward/u);
});

test('v0.1.107: npm-final waits for a run still going and names gh\'s error, never "unknown"; a tagged rerun names --production', async () => {
  let clock = 0, reads = 0;
  const view = () => { reads += 1; return reads < 3 ? {status: 'in_progress'} : {status: 'completed', conclusion: 'success'}; };
  expect(await finishedConclusion(view, ms => { clock += ms; return Promise.resolve(); }, () => clock)).toBe('success');
  expect(reads).toBe(3);
  await expect(finishedConclusion(() => { throw new Error('HTTP 502: Bad Gateway\nmore'); }, () => Promise.resolve(), () => 0))
    .rejects.toThrow('npm final: gh could not read the npm-publish run: HTTP 502: Bad Gateway');
  expect(taggedRefusal('v0.1.107')).toMatch(/^v0\.1\.107 is already tagged, so its staging train is done: .*release\.sh v0\.1\.107 --production/u);
});

test('FER32: signed answers once publish and production-pointers finish, not after the tag run\'s 12-minute client build', () => {
  const going = {status: 'in_progress'};
  const job = (name: string, status: string, conclusion = '') => ({name, status, conclusion});
  // v0.1.111 at 08:09:11: publish and pointers done, devserver-client still building until 08:20:44.
  expect(tagRunAnswer(going, [job('source', 'completed', 'success'), job('publish', 'completed', 'success'),
    job('production-pointers', 'completed', 'success'), job('devserver-client', 'in_progress')])).toEqual({publish: 'success', pointers: 'success'});
  // Publish done but pointers still running: wait. Publish still running: wait.
  expect(tagRunAnswer(going, [job('publish', 'completed', 'success'), job('production-pointers', 'queued')])).toBeUndefined();
  expect(tagRunAnswer(going, [job('publish', 'in_progress'), job('devserver-client', 'queued')])).toBeUndefined();
  expect(tagRunAnswer(going, [job('source', 'in_progress')])).toBeUndefined();
  // A failed publish skips the pointers job: answer at once, and publishVerdict stops.
  const failed = tagRunAnswer(going, [job('publish', 'completed', 'failure'), job('production-pointers', 'queued')]);
  expect(failed).toEqual({publish: 'failure', pointers: ''});
  expect(publishVerdict(failed ?? {}, () => true).stop).toMatch(/publish job is failure/u);
  // A finished run answers whatever it holds, a missing publish included.
  expect(tagRunAnswer({status: 'completed'}, [job('source', 'completed', 'failure')])).toEqual({publish: undefined, pointers: undefined});
});
