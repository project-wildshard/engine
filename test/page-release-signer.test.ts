// @vitest-environment node
// Meta FAST-ENGINE-RELEASE FER5 (a): the signer's held notice, read from made-up server-release runs. Nothing calls GitHub.
import {expect, test} from 'vitest';
import {signerHeld, type SignerGitHub, type SignerRun} from '../src/scripts/page-release/signer.mjs';

const build = 'a'.repeat(40), other = 'b'.repeat(40), main = 'c'.repeat(40);
const since = Date.parse('2026-12-01T18:00:00Z');
const run = (databaseId: number, headSha: string, event: string, status = 'completed', at = '2026-12-01T18:05:00Z'): SignerRun =>
  ({databaseId, status, headSha, event, createdAt: at, url: `https://run/${databaseId}`});
function github(runs: SignerRun[], notices: Record<number, {title: string, message: string}[]>): SignerGitHub & {asked: number[]} {
  const asked: number[] = [];
  return {asked, runs: () => runs, jobs: id => [{name: 'source', databaseId: id * 10}, {name: 'publish', databaseId: id * 10 + 1}],
    annotations: job => { asked.push(job); return notices[job] ?? []; }};
}
const held = (channel: string, sha: string) => ({title: `${channel} held`, message: `${sha.slice(0, 7)} is not signed: no packs. Publish its packs, then x.`});

test('the tag run and a dispatch name the held build; another build or channel does not', () => {
  expect(signerHeld({build, channel: 'production', since, github: github([run(1, build, 'push')], {11: [held('production', build)]})}))
    .toEqual({held: `${build.slice(0, 7)} is not signed: no packs. Publish its packs, then x. (https://run/1)`});
  expect(signerHeld({build, channel: 'staging', since, github: github([run(2, main, 'workflow_dispatch')], {21: [held('staging', build)]})})?.held)
    .toMatch(/^a{7} is not signed/u);
  expect(signerHeld({build, channel: 'staging', since, github: github([run(3, main, 'workflow_dispatch')], {31: [held('staging', other)]})})).toBeUndefined();
  expect(signerHeld({build, channel: 'staging', since, github: github([run(4, build, 'workflow_run')], {41: [held('production', build)]})})).toBeUndefined();
});

test('a newer run still going says nothing; an old dispatch or a run of another head is skipped; answers are read once', () => {
  expect(signerHeld({build, channel: 'staging', since, github: github([run(5, main, 'workflow_dispatch', 'in_progress'), run(6, main, 'workflow_dispatch')], {61: [held('staging', build)]})})).toBeUndefined();
  expect(signerHeld({build, channel: 'staging', since, github: github([run(7, main, 'workflow_dispatch', 'completed', '2026-12-01T10:00:00Z')], {71: [held('staging', build)]})})).toBeUndefined();
  const gh = github([run(8, other, 'push'), run(9, build, 'push')], {91: [held('production', build)]}), seen = new Map<number, string | null>();
  expect(signerHeld({build, channel: 'production', since, github: gh, seen})).toBeDefined();
  expect(signerHeld({build, channel: 'production', since, github: gh, seen})).toBeDefined();
  expect(gh.asked).toEqual([91]);
});
