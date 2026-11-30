// PLAY-IN-30S TP19 (meta docs/plans/2026-11-28-opus-play-in-30s-PLAN.md): a fixed main-thread CPU workload, run in the
// boot's own page before it boots, so a run says how fast the machine it ran on is. The work is deterministic (the same
// operations every run, on every machine): typed-array math, object churn, JSON and a sort, the mix a boot's parse and
// setup spends its main thread on. It returns the median of its rounds in ms and a checksum (the same on every machine).

/** Runs in the page (`page.evaluate(cpuProbe, rounds)`): no closure over module state. @param {number} rounds */
export function cpuProbe(rounds) {
  const once = () => {
    let seed = 12345, sum = 0;
    const next = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed; };
    const floats = new Float32Array(1 << 17);
    for (let pass = 0; pass < 8; pass++) for (let i = 0; i < floats.length; i++) floats[i] = Math.sqrt((next() & 0xffff) + i) * 0.5 + floats[i] * 0.25;
    for (let i = 0; i < floats.length; i += 97) sum += floats[i];
    const rows = [];
    for (let i = 0; i < 40000; i++) rows.push({id: i, name: `n${next() % 997}`, at: [next() % 100, next() % 100, next() % 100]});
    const text = JSON.stringify(rows), back = JSON.parse(text);
    back.sort((/** @type {{name: string, id: number}} */ a, /** @type {{name: string, id: number}} */ b) => a.name < b.name ? -1 : a.name > b.name ? 1 : a.id - b.id);
    sum += back[0].id + back[back.length - 1].id + text.length;
    const words = new Map();
    for (let i = 0; i < 200000; i++) { const key = `w${next() % 4093}`; words.set(key, (words.get(key) ?? 0) + 1); }
    sum += words.size;
    return Math.round(sum);
  };
  /** @type {number[]} */
  const times = [];
  let check = 0;
  for (let round = 0; round < rounds; round++) { const at = performance.now(); check = once(); times.push(performance.now() - at); }
  times.sort((a, b) => a - b);
  return {ms: Math.round(times[Math.floor(times.length / 2)] ?? 0), check, times: times.map(Math.round)};
}
