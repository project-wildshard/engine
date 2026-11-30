import {expect, test} from 'vitest';
import {planRules, RULES} from '../src/scripts/cooked-cdn.mjs';

const live = (): Record<string, Record<string, unknown>[]> =>
  Object.fromEntries(Object.entries(RULES).map(([phase, rules]) => [phase, rules.map((rule, at) => ({...rule, id: `r${at}`, enabled: true}))]));

test('CK8: a zone with every cooked rule live needs no change', () => {
  expect(planRules(live())).toEqual([]);
});

test('CK8: a missing rule is added, a drifted or disabled one updated by its id', () => {
  const rules = live(), cache = rules['http_request_cache_settings'] ?? [];
  rules['http_request_cache_settings'] = [{...cache[0], expression: '(true)'}, {...cache[1], enabled: false}];
  rules['http_response_compression'] = [];
  expect(planRules(rules)).toEqual([
    {phase: 'http_request_cache_settings', op: 'update', ref: 'cooked_cdn_default', id: 'r0'},
    {phase: 'http_request_cache_settings', op: 'update', ref: 'cooked_cdn_parts', id: 'r1'},
    {phase: 'http_response_compression', op: 'add', ref: 'cooked_cdn_brotli'},
  ]);
});

test('CK8: clear-cache.json is never cached, and a 404 is never stored', () => {
  const [base] = RULES.http_request_cache_settings;
  expect(base?.expression).toContain('http.request.uri.path ne "/clear-cache.json"');
  for (const rule of RULES.http_request_cache_settings) {
    expect(JSON.stringify(rule.action_parameters)).toContain('"status_code":404,"value":-1');
  }
});
