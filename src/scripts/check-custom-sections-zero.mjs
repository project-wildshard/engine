// Z15: a closed zero, not a per-shard capacity that another private file can use. HOST-AUDIT HA4 deleted the census
// that walked the retired in-engine shard sources; the policy stays, read by check-platform-ratchets.mjs.

/** No future change can loosen this policy through a numeric ceiling edit.
 * @param {Readonly<Record<string,unknown>>} budgets @returns {string[]} */
export function zeroPolicyFailures(budgets) {
  const failures=[];
  if(!Object.hasOwn(budgets,'custom-sections/total')||budgets['custom-sections/total']!==0)failures.push('custom-sections/total must equal 0');
  for(const name of Object.keys(budgets))if(name.startsWith('custom-sections/')&&name!=='custom-sections/total')failures.push(`Retired custom-section ceiling: ${name}`);
  return failures;
}
