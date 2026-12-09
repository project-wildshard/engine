import {expect,it} from 'vitest';
import {zeroPolicyFailures} from '../src/scripts/check-custom-sections-zero.mjs';

const zero={'custom-sections/total':0};
it('locks the only custom budget to zero',()=>{
  expect(zeroPolicyFailures(zero)).toEqual([]);
});
it.each([{}, {'custom-sections/total':1},{'custom-sections/total':-1},{'custom-sections/total':'0'}])('refuses missing or altered zero policy %j',budgets=>{
  expect(zeroPolicyFailures(budgets).length).toBeGreaterThan(0);
});
it('cannot restore per-shard capacity, even at zero',()=>{
  expect(zeroPolicyFailures({...zero,'custom-sections/a/count':0})).toEqual(['Retired custom-section ceiling: custom-sections/a/count']);
});

it('requires its own zero policy rather than an inherited allowance',()=>{
  const inherited:Record<string,unknown>={};Object.setPrototypeOf(inherited,{'custom-sections/total':0});
  expect(zeroPolicyFailures(inherited)).toEqual(['custom-sections/total must equal 0']);
});
