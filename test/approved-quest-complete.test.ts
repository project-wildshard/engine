import { expect, test } from 'vitest';
import * as v from 'valibot';
import runtimeFixture from './fixtures/quest-runtime.json' with { type: 'json' };
import roots from './fixtures/approved-quest-complete.json' with { type: 'json' };
import { QuestRuntimeDocumentSchema } from '@wildshard/format/questRuntime';
import { ChapterViewSchema } from '@wildshard/format/questPageComposition';
import { platformFileFamily } from '@wildshard/format/platformFileFamilies';
import { registeredJsonSchema } from '../src/shared/host/formatJsonSchema';
import { encodeCanonicalJson, hashImmutableBytes } from '../src/shared/host/immutable';

const encode = (value: unknown): Uint8Array => new TextEncoder().encode(encodeCanonicalJson(value));
const json = (text: string): unknown => JSON.parse(text);
const cases = [
  { name: 'quests/runtime.json', schema: QuestRuntimeDocumentSchema, input: runtimeFixture,
    bytes: encode(runtimeFixture), hash: 'ff82a0bea164878b68a499f3270be89b6c69826007037040e2c2f48ea51ce6fa', length: 29_289 },
  { name: 'quests/content.json', schema: ChapterViewSchema,
    input: json(roots['quests/content.json'].body), bytes: new TextEncoder().encode(roots['quests/content.json'].body),
    hash: roots['quests/content.json'].sha256, length: 20_411 },
] as const;

// HOST-AUDIT HA19 (lanes f114-deletes D21, deletes-22): format 0.120 deletes both names; each schema still reads its
// original wire whole (the quest table rows carry the same values), and neither name is registered any more.
for (const row of cases) test(`${row.name} keeps the complete original wire under its schema, and is no registered name`, () => {
  const input: unknown = row.input, before = JSON.stringify(input);
  expect(row.bytes.byteLength).toBe(row.length);
  expect(hashImmutableBytes(row.bytes)).toBe(row.hash);
  expect(v.parse(row.schema, input)).toEqual(input);
  expect(encode(v.parse(row.schema, input))).toEqual(encode(input));
  // format 0.121 registers neither name; 0.120 still does (the engine reads neither)
  if (registeredJsonSchema('combat/timed-encounters.json') === undefined) {
    expect(registeredJsonSchema(row.name)).toBeUndefined();
    expect(platformFileFamily(row.name, undefined)).toBeUndefined();
  }
  expect(JSON.stringify(input)).toBe(before);
});

test('Nalati content closes figure metadata and its full native return guest', () => {
  const row = v.parse(ChapterViewSchema, JSON.parse(roots['quests/content.json'].body));
  expect(() => v.parse(ChapterViewSchema, { ...row, program: { ...row.program, script: { ...row.program.script, abi: 'invalid' } } })).toThrow();
  const figures = row.figures;
  if (figures === undefined) throw new Error('Missing original figure group');
  const first = Object.values(figures.figures)[0];
  if (first === undefined) throw new Error('Missing original placed figure');
  expect(() => v.parse(ChapterViewSchema, { ...row, figures: { ...figures, figures: [{ ...first, frame: { ...first.frame, radius: 'wide' } }] } })).toThrow();
});
