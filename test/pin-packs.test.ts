// Meta QA 11-25 row 64: Pine r18 and Driftwood r13 moved on staging after v0.1.91's cut with no packs for that build and read
// REV-BEHIND. A pin of a head with no cooked index the channel reads waits for the cook, then refuses, naming it.
// RETIRE-PACKS-BUCKET RP9: the index is the cooked store's, at the channel release's cook and the head's shard version.
import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {headPackGaps, waitForHeadPacks} from '../src/scripts/pin-packs.mjs';

const HASH = 'a'.repeat(64), cook = {version: '1.37.0', hash: 'c'.repeat(64)};
const at = (slug: string, version: string): string => `https://cooked.wildshard.io/shards/${slug}/${version}/cooks/1.37.0/${cook.hash}/index.json`;
/** Release files naming `cook`, the API's upload row for HASH at 0.0.18, and a cooked store holding `indexes`; it records each read. */
const world = (indexes: Set<string>, seen: string[] = [], withCook = true) => (url: string | URL, init?: RequestInit) => {
  const text = String(url);
  seen.push(`${text} ${new Headers(init?.headers).get('Origin') ?? ''}`.trim());
  if (text.startsWith('https://releases.wildshard.io/')) return Promise.resolve(Response.json({body: JSON.stringify({engineBuild: '2'.repeat(40), ...withCook ? {cook} : {}}), signature: 'x'}));
  if (text === 'https://api.wildshard.io/api/shardfiles') return Promise.resolve(Response.json({shardfiles: [{hash: HASH, shardVersion: '0.0.18'}]}));
  return Promise.resolve(new Response(indexes.has(text) ? '{}' : 'missing', {status: indexes.has(text) ? 200 : 404}));
};

describe('a pin waits for its head\'s cooked index at the cook its channel serves (QA 11-25 row 64)', () => {
  it('reads the index at the release\'s cook and the head\'s shard version, with the channel page\'s Origin', async () => {
    const seen: string[] = [];
    expect(await headPackGaps('pine-hollow', HASH, 'staging', world(new Set(), seen))).toEqual(['0.0.18 at cook 1.37.0 404']);
    expect(seen).toContain(`${at('pine-hollow', '0.0.18')} https://staging.wildshard.io`);
    expect(seen).toContain('https://releases.wildshard.io/staging.json');
    expect(await headPackGaps('pine-hollow', HASH, 'prod', world(new Set([at('pine-hollow', '0.0.18')])))).toEqual([]);
    expect(await headPackGaps('pine-hollow', HASH, 'prod', world(new Set(), [], false))).toEqual(['production\'s release names no cook']);
    expect(await headPackGaps('pine-hollow', 'b'.repeat(64), 'prod', world(new Set()))).toEqual(['the API names no shard version for bbbbbbbb']);
  });

  it('refuses a head with no cooked index after its wait, naming what is missing', async () => {
    let clock = 0;
    const lines: string[] = [];
    await expect(waitForHeadPacks({slug: 'pine-hollow', hash: HASH, channel: 'prod', log: line => { lines.push(line); },
      read: world(new Set()), sleep: ms => { clock += ms; return Promise.resolve(); }, now: () => clock, limitMs: 3 * 60_000})).rejects.toThrow(
      /^pin refused: pine-hollow aaaaaaaa has no cooked index prod reads after 3 min: 0\.0\.18 at cook 1\.37\.0 404\./u);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('no cooked index yet: 0.0.18 at cook 1.37.0 404');
  });

  it('pins once the cook writes the index', async () => {
    let clock = 0;
    const indexes = new Set<string>(), lines: string[] = [];
    await waitForHeadPacks({slug: 'driftwood-isle', hash: HASH, channel: 'staging', log: line => { lines.push(line); }, read: world(indexes),
      sleep: ms => { clock += ms; indexes.add(at('driftwood-isle', '0.0.18')); return Promise.resolve(); }, now: () => clock});
    expect(lines.at(-1)).toBe('PASS driftwood-isle aaaaaaaa is cooked at the cook staging serves');
  });

  it('shard-pin checks the packs before it moves the pin', () => {
    const flow = readFileSync('.github/workflows/shard-pin.yml', 'utf8');
    const check = flow.indexOf('run: node src/scripts/pin-packs.mjs "$SLUG" "$HASH" "$CHANNEL" --wait=40');
    expect(check).toBeGreaterThan(0);
    expect(flow.indexOf('run: node src/scripts/pin-shard.ts', check)).toBeGreaterThan(check);
  });
});
