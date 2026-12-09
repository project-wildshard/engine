// The alpha 2 trailer's shots (meta ALPHA-2-TRAILER AT1, AT4, AT6, AT15; the cut is cuts/alpha-2.mjs), shot data any later
// trailer reuses by name (`--shots alpha-2 --only <name>,…`). A shot set is a trailer's, never a zone's (HOST-AUDIT HA5: no
// engine path names a zone): every shot names its own zone, and the loader checks it against the live grid. One block per
// zone it was shot in, each with that zone's light, weather and in-page helpers; the zones' own notes stand at each block's
// head. Ported from singleplayer scripts/steam-trailer/shots/ (cf104912d3^) where a note says so.
import { NO_VIEWMODEL, VIEWMODEL, CALM, WILD, held, at, aimAt, NEAR_KINDS, preyNear, tp, yawTo, js, lerp, ease, PREY } from './lib.mjs';

/** @type {any[]} */
export const shots = [];

// the party (AT6): three other players, real clients of the same build in a local world, walk off the pier together and
// the camera walks backwards in front of them, framing all three. The party runs first with a cue port (party.mjs
// --zone driftwood-isle --at 0,-200 --go 4498 --spread 1); the shot's afterWarm cues the march from PARTY, and every tick the lens
// follows the bodies the page draws (`__onlinePlayers`), so their real pace never matters. Captured with --wall
// against that world (remote bodies move on the page's real clock).
export const PARTY = { x: 0, z: -200, yaw: Math.PI, go: 4498 };
/** in-page: cue the party's march (party.mjs --go), then give the poses a moment to reach this page */
export const cueParty = (from = PARTY, speed = 0.4, wait = 300) => `await fetch('http://127.0.0.1:${from.go}/go?x=${from.x}&z=${from.z}&yaw=${from.yaw}&speed=${speed}', { mode: 'no-cors' }).catch(() => {});
  await new Promise((r) => { setTimeout(r, ${wait}); });`;
/** in-page, per tick: the lens `r` m from the party's middle, `h` m up, at angle a (radians off the way they walk, 0 = dead
 * ahead looking back at them) easing from a0 to a1 over `secs`, smoothed so a body's step never jolts it */
export const followParty = (t, secs, { r = 6.5, h = 1.7, a0 = 0.5, a1 = -0.2, fov = 50, lead = 1 } = {}) => {
  const k = Math.min(1, Math.max(0, t / secs)), u = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2, a = a0 + (a1 - a0) * u;
  // only the bodies near the party's last known middle (a world keeps a closed page's body a while: never frame a ghost)
  return `{ const m0 = window.__pm ?? { x: ${PARTY.x}, z: ${PARTY.z} }; const o = (window.__onlinePlayers?.() ?? []).filter((b) => b.modelled && Math.hypot(b.x - m0.x, b.z - m0.z) < 9); if (o.length > 0) {
    const n = o.length, c = o.reduce((m, b) => ({ x: m.x + b.x / n, y: m.y + b.y / n, z: m.z + b.z / n }), { x: 0, y: 0, z: 0 }); window.__pm = c;
    const f = ${PARTY.yaw}, fx = -Math.sin(f), fz = -Math.cos(f), a = ${a.toFixed(5)};
    const dx = fx * Math.cos(a) - fz * Math.sin(a), dz = fz * Math.cos(a) + fx * Math.sin(a);
    const want = [c.x + dx * ${r}, c.y + ${h}, c.z + dz * ${r}, c.x + fx * ${lead}, c.y + 1.15, c.z + fz * ${lead}];
    const s = window.__pc ?? (window.__pc = want.slice()); for (let i = 0; i < 6; i++) s[i] += (want[i] - s[i]) * 0.12;
    window.__tr.setRig({ handheld: 0.4, keys: [{ t: 0, p: s.slice(0, 3), l: s.slice(3), fov: ${fov} }, { t: 1e6, p: s.slice(0, 3), l: s.slice(3), fov: ${fov} }] }); } }`;
};

// Driftwood Isle (toon), shot data for any trailer. Ported from singleplayer scripts/steam-trailer/shots/driftwood.mjs
// (cf104912d3^): URL switches became setup poses (no URL switches, ever). Rig keys: t (s), p [x, dy, z] above ground or
// sea (rel), l [x, y, z] absolute look-at.
{
  const Z = 'driftwood-isle', T = 'golden', W = 'clear';
  shots.push(
    // open: over the sea, pushing in on the island, the gas giant high to the right
    { name: 'd-open', zone: Z, time: T, weather: W, secs: 5,
      setup: NO_VIEWMODEL + CALM,
      rig: { rel: true, ease: true, keys: [
        { t: 0, p: [-60, 34, -400], l: [30, 60, -60], fov: 52 },
        { t: 5, p: [-24, 16, -300], l: [20, 30, -80], fov: 56 },
      ] } },
    // the pier: a low tracking dolly along the planks, towards the island
    { name: 'd-pier', zone: Z, time: T, weather: W, secs: 4,
      setup: NO_VIEWMODEL + CALM,
      rig: { rel: true, keys: [
        { t: 0, p: [2.2, 2.2, -246], l: [0, 3, -150], fov: 62 },
        { t: 4, p: [1.6, 2.4, -228], l: [0, 4, -120], fov: 62 },
      ] } },
    // the lookout: crane up from the headland to the whole island
    { name: 'd-lookout', zone: Z, time: T, weather: W, secs: 4,
      setup: NO_VIEWMODEL + CALM,
      rig: { rel: true, ease: true, keys: [
        { t: 0, p: [102, 7, 113], l: [30, -2, -20], fov: 60 },
        { t: 4, p: [104, 18, 118], l: [0, -4, -120], fov: 60 },
      ] } },
    // play: walking the pier to the island on the game's own camera
    { name: 'd-walk', zone: Z, time: T, weather: W, secs: 4, warm: 90,
      setup: VIEWMODEL + CALM + tp(0, -205, Math.PI, -0.04),
      afterWarm: held('move.forward'),
      tick: (t) => `window.__wildshard.world.player.pitch = ${(-0.04 + Math.sin(t * 1.3) * 0.02).toFixed(4)};` },
    // fight: the sword's combo on a boar, the island behind it
    { name: 'd-combo', zone: Z, time: T, weather: W, secs: 4, warm: 120,
      setup: VIEWMODEL + WILD + tp(70, -150, yawTo(70, -150, 72, -140)),
      afterWarm: preyNear('/boar/', 4, -0.1),
      probe: NEAR_KINDS,
      tick: (t, i, sb, step) => js(aimAt(PREY, 0.25, 0.4),
        ([0.25, 0.65, 1.05].some((T2) => at(t, T2, step)) ? 'window.__wildshard.world.weapons.tryFire();' : ''),
        (at(t, 1.4, step) ? held('heavy') : ''),
        (at(t, 2.1, step) ? held('heavy', false) : '')) },
  );

  // the end: on the grid (Driftwood home, render = world), the camera rises off the player on the pier and pulls back until
  // the whole grid is in view: the main menu's 5 × 5 overview A (heading 70°, 1350 m up, 2600 m out, aimed at Driftwood;
  // src/scripts/main-menu-aerial-poses.ts grid5x5HeroPlan); the shipped 6 km far plane holds it
  shots.push({ name: 'g-rise', zone: Z, time: T, weather: W, secs: 7, warm: 300,
    setup: NO_VIEWMODEL + CALM + tp(0, -200, Math.PI, -0.04),
    afterWarm: `{ const p = window.__wildshard.world.player.position; const a = 70 * Math.PI / 180;
      window.__tr.setRig({ ease: true, keys: [
        { t: 0, p: [p.x + 1.5, p.y + 2.2, p.z - 4], l: [p.x, p.y + 1.6, p.z + 30], fov: 55 },
        { t: 2.2, p: [p.x + 40, p.y + 60, p.z - 60], l: [p.x * 0.6, 0, p.z * 0.6 + 40], fov: 55 },
        { t: 7, p: [1900 * Math.sin(a), 1050, 1900 * Math.cos(a)], l: [0, 0, 0], fov: 50 } ] }); }` });

  // the open plots (AT4): the grid's south row (z = -2 × 562.5) is five plots waiting for their builders; a high slide along
  // it from the south-west, Sky Reach and Brasscap beyond
  shots.push({ name: 'g-plots', zone: Z, time: T, weather: W, secs: 4, warm: 300,
    setup: NO_VIEWMODEL + CALM,
    rig: { ease: true, keys: [
      { t: 0, p: [-1250, 170, -1480], l: [-700, 0, -1000], fov: 52 },
      { t: 4, p: [-650, 190, -1500], l: [-100, 0, -1000], fov: 52 },
    ] } });

  // --wall at 1080p draws about 20 frames a real second, so the party (moving on the server's real time) plays about 3x fast:
  // a 0.27 walk cue reads as the first cut's stroll (AT15, 11-25; a 60 fps real-time capture would need a screencast path)
  shots.push({ name: 'd-party', zone: Z, time: T, weather: W, secs: 5, warm: 120,
    setup: NO_VIEWMODEL + CALM + tp(60, 40, Math.PI, 0) + cueParty(PARTY, 0.27),
    tick: (t) => followParty(t, 5, { a0: 0.5, a1: -0.3, r: 7, h: 1.9 }),
    probe: '(() => ({ framed: window.__pm, bodies: (window.__onlinePlayers?.() ?? []).map((b) => [b.name, +b.x.toFixed(1), +b.z.toFixed(1), b.gait]) }))()' });

  // the end, held low (Jake, 11-24: far views wait): from behind the party walking off the pier, the camera rises and pulls
  // back south over the sea until the whole island fills the frame, tilted down so the horizon (the unfinished far cells)
  // stays out of it. The party is cued at the pier's end; the first 1.2 s holds while their bodies settle (the cut starts
  // after it). Scouted against g-rise's 1050 m pull-back, which showed far cells unfinished.
  shots.push({ name: 'g-rise-low', zone: Z, time: T, weather: W, secs: 9.6, warm: 300,
    setup: NO_VIEWMODEL + CALM + tp(60, 40, Math.PI, 0),
    afterWarm: cueParty({ ...PARTY, z: -206 }, 0.4),
    rig: { ease: false, keys: [
      { t: 0, p: [2.2, 3.6, -216], l: [0, 2.4, -192], fov: 52 },
      { t: 1.2, p: [2.2, 3.6, -216], l: [0, 2.4, -192], fov: 52 },
      // on the grid (AT15) it tops out about 32 m up: higher, the neighbours show their cut edges and the far grid's cyan
      { t: 4.5, p: [7, 22, -248], l: [0, 1, -140], fov: 53 },
      { t: 7.5, p: [8, 30, -258], l: [0, 0, -132], fov: 52 },
      { t: 9.6, p: [8, 32, -262], l: [0, 0, -130], fov: 52 },
    ] },
    probe: '(() => ({ party: (window.__onlinePlayers?.() ?? []).map((b) => [b.name, +b.x.toFixed(1), +b.z.toFixed(1)]) }))()' });

  // the fight again, the boar kept in frame (the alpha 2 re-cut): the herd stays calm, so the boar the player squares up to
  // stands its ground through the combo instead of bolting, and the aim eases onto that one boar only
  shots.push({ name: 'd-combo-calm', zone: Z, time: T, weather: W, secs: 4, warm: 120,
    setup: VIEWMODEL + CALM + tp(70, -150, yawTo(70, -150, 72, -140)),
    afterWarm: preyNear('/boar/', 3.6, -0.12),
    probe: NEAR_KINDS,
    // the struck boar bolts: the player sprints after it and strikes again as it closes
    tick: (t, i, sb, step) => js(aimAt('(window.__prey?.alive ? window.__prey : null)', 0.1, 0.35),
      ([0.2, 0.6, 1.7, 2.2, 2.7].some((T2) => at(t, T2, step)) ? 'window.__wildshard.world.weapons.tryFire();' : ''),
      (at(t, 0.8, step) ? held('move.forward') + held('sprint') : '')) });
}

// Nalati Grasslands (painterly steppe), shot data for any trailer. Ported from singleplayer
// scripts/steam-trailer/shots/nalati.mjs (cf104912d3^): the URL harness (elite=, ride=, boss=) is gone, so fights take
// the creatures the zone spawns. Rig keys: p [x, dy, z] above the ground (rel), l absolute unless relLook.
{
  const Z = 'nalati-grasslands', T = 'golden', W = 'clear';
  shots.push(
    // the valley from above: a push down over the steppe to the camp, the mountains behind
    { name: 'n-open', zone: Z, time: T, weather: W, secs: 4,
      setup: NO_VIEWMODEL + CALM,
      rig: { rel: true, ease: true, keys: [
        { t: 0, p: [40, 48, 262], l: [0, 30, 40], fov: 50 },
        { t: 4, p: [22, 20, 196], l: [-10, 12, 40], fov: 55 },
      ] } },
    // the yurt camp: a slow low drift past the tents
    { name: 'n-camp', zone: Z, time: T, weather: W, secs: 4,
      setup: NO_VIEWMODEL + CALM,
      rig: { rel: true, relLook: true, keys: [
        { t: 0, p: [66, 3.2, 190], l: [90, 2, 212], fov: 50 },
        { t: 2, p: [72, 3.6, 186], l: [90, 2, 212], fov: 50 },
        { t: 4, p: [79, 4.0, 184], l: [90, 2, 212], fov: 50 },
      ] } },
    // play: a sprint down the track on the game's own camera
    { name: 'n-run', zone: Z, time: T, weather: W, secs: 4, warm: 90,
      setup: VIEWMODEL + CALM,
      afterWarm: held('move.forward') + held('sprint'),
      tick: (t) => `window.__wildshard.world.player.pitch = ${lerp(-0.03, 0.02, ease(t / 4)).toFixed(4)};` },
    // fight: the bow drawn on whatever hunts the steppe (wolf first), loosed twice
    { name: 'n-bow', zone: Z, time: T, weather: W, secs: 4, warm: 120,
      setup: js(VIEWMODEL, WILD, 'try { window.__wildshard.combat.equip("bow"); } catch {}'),
      afterWarm: preyNear('/wolf|kokbori|boar|bear|deer|saiga|horse/', 14),
      probe: NEAR_KINDS,
      tick: (t, i, sb, step) => js(aimAt(PREY, 0.15, 0.6),
        (at(t, 0.3, step) || at(t, 2.1, step) ? held('attack') : ''),
        (at(t, 1.4, step) || at(t, 3.2, step) ? held('attack', false) : '')) },
  );

  // the grid crossing (TR9 of the first trailer, blocked then): booted on the grid from the title's MMO card (Driftwood is
  // home, render coordinates = Driftwood's), the player on the seam road between Driftwood and Nalati (pitch 562.5 m: the
  // road at x 281, Nalati's west edge at x 312.5) sprints east over the seam into Nalati with every cell near (G607)
  shots.push({ name: 'g-cross', zone: Z, time: T, weather: W, secs: 4, warm: 240,
    setup: js(VIEWMODEL, CALM, 'await window.__wildshard.pose({ x: 292, z: 2, yaw: -Math.PI / 2, pitch: -0.02 });'),
    afterWarm: held('move.forward') + held('sprint'),
    probe: '(() => { const s = window.__wildshard.shard.grid.state(); return { inside: s.inside, loading: s.cellLoading, at: window.__wildshard.world.player.position.toArray().map((v) => +v.toFixed(1)) }; })()' });
  // the same seam the other way: out of Nalati's grass west onto the road, Driftwood's sea ahead
  shots.push({ name: 'g-cross-west', zone: Z, time: T, weather: W, secs: 4, warm: 240,
    setup: js(VIEWMODEL, CALM, 'await window.__wildshard.pose({ x: 334, z: 2, yaw: Math.PI / 2, pitch: -0.04 });'),
    afterWarm: held('move.forward') + held('sprint'),
    probe: '(() => ({ at: window.__wildshard.world.player.position.toArray().map((v) => +v.toFixed(1)) }))()' });
}

// Brasscap Mesa (sunset canyon town), shot data for any trailer. New for alpha 2 (meta ALPHA-2-TRAILER AT4): built in its
// own repo (shard-brasscap) with Claude Code. The player spawns on the saloon porch (-1.6, 0) facing down the main street
// (-z); bandit camps line the street (z -24 … -68) and the Dust Wyrm surfaces in its arena at (2, -100).
{
  const Z = 'brasscap-mesa', T = 'golden', W = 'clear';
  /** in-page: a rig orbiting the player's spawn, `R` m out and `H` m up, from angle a0 to a1 (radians off its facing) */
  const orbit = (R, H, a0, a1, fov) => `{ const w = window.__wildshard.world, p = w.player.position.clone(), f = w.player.yaw;
    const o = (a) => [p.x - Math.sin(f + a) * ${R}, p.y + ${H}, p.z - Math.cos(f + a) * ${R}];
    window.__tr.setRig({ ease: true, keys: [{ t: 0, p: o(${a0}), l: [p.x, p.y + 2, p.z], fov: ${fov} }, { t: 4, p: o(${a1}), l: [p.x, p.y + 2, p.z], fov: ${fov} }] }); }`;
  shots.push(
    // play: off the saloon porch and down the main street, the lever rifle in hand
    { name: 'b-street', zone: Z, time: T, weather: W, secs: 3.5, warm: 60, setup: VIEWMODEL + CALM, afterWarm: held('move.forward') },
    // the town: a low crane round the station and the BRASSCAP sign
    { name: 'b-town', zone: Z, time: T, weather: W, secs: 4, setup: NO_VIEWMODEL + CALM, afterWarm: orbit(25, 5, Math.PI + 0.6, Math.PI - 0.2, 60) },
    // fight: the lever rifle on a bandit camp. Brasscap is no cell of the staging grid (11-25): players reach it from ZONE
    // SELECT, alone, so this shot boots it alone as they see it
    { name: 'b-bandits', zone: Z, singleZone: true, time: T, weather: W, secs: 4, warm: 120,
      setup: VIEWMODEL + WILD,
      afterWarm: preyNear('/bandit/', 6.5),
      probe: NEAR_KINDS,
      tick: (t, i, sb, step) => js(aimAt(PREY, 0.2, 0.9),
        ([0.35, 1.2, 2.05, 2.9].some((T2) => at(t, T2, step)) ? 'window.__wildshard.world.weapons.tryFire();' : '')) },
    // fight: the Dust Wyrm breaks out of its arena; the rifle answers
    { name: 'b-wyrm', zone: Z, time: T, weather: W, secs: 5, warm: 180,
      setup: VIEWMODEL + WILD,
      afterWarm: preyNear('/^wyrm$/', 16, 0.08),
      probe: NEAR_KINDS,
      tick: (t, i, sb, step) => js(aimAt(PREY, 0.15, 3),
        ([0.6, 1.5, 2.4, 3.3, 4.2].some((T2) => at(t, T2, step)) ? 'window.__wildshard.world.weapons.tryFire();' : '')) },
  );
}

// Signal Dunes (`sunscar-dunes`, dusk), shot data for any trailer. Ported from singleplayer
// scripts/steam-trailer/shots/dunes.mjs (cf104912d3^). Coordinates are the zone's layout: the spawn crest faces -z over the
// dune rows to the signal tower (8, -75), the caravan (-78, 28), the east waymark (58, -34). Rig keys: p [x, dy, z]
// above the sand (rel), l absolute. `window.__wildshard.shard.sunscar.stage(name)` runs one of the zone's captures.
{
  const Z = 'sunscar-dunes', T = 'sunset', W = 'clear';
  const LIT = "window.__wildshard.shard.sunscar?.stage?.('waymarks-lit');";
  shots.push(
    // off the spawn crest, a rising push over the dune rows to the tower
    { name: 'dn-vista', zone: Z, time: T, weather: W, secs: 4,
      setup: NO_VIEWMODEL + CALM,
      rig: { rel: true, ease: true, keys: [
        { t: 0, p: [-4, 1.4, 82], l: [6, 24, -75], fov: 48 },
        { t: 4, p: [1, 4.5, 64], l: [8, 26, -75], fov: 46 },
      ] } },
    // the caravan in the dunes
    { name: 'dn-caravan', zone: Z, time: T, weather: W, secs: 4.2, // alpha 2 cuts 4.1 s of it from 0.05
      setup: NO_VIEWMODEL + CALM,
      rig: { rel: true, ease: true, keys: [
        { t: 0, p: [-60, 1.7, 43], l: [-78, 16.5, 28], fov: 50 },
        { t: 4.2, p: [-68, 1.4, 36], l: [-78, 17, 28], fov: 46 },
      ] } },
    // fight: the whip on a dune strider
    { name: 'dn-whip', zone: Z, time: T, weather: W, secs: 4, warm: 120,
      setup: VIEWMODEL + WILD,
      afterWarm: preyNear('/duneStrider|sandSkitterer/', 5.5),
      probe: NEAR_KINDS,
      tick: (t, i, sb, step) => js(aimAt(PREY, 0.2, 1.2),
        ([0.3, 1.1, 2.1].some((T2) => at(t, T2, step)) ? 'window.__wildshard.world.weapons.tryFire();' : '')) },
    // the signal lit: a crane up past the east waymark's fire to the burning tower, deep dusk
    { name: 'dn-signal', zone: Z, time: 'night', weather: W, secs: 4,
      setup: NO_VIEWMODEL + CALM + LIT,
      rig: { rel: true, ease: true, keys: [
        { t: 0, p: [66, 1.2, -24], l: [50, 25, -45], fov: 52 },
        { t: 4, p: [68, 6, -20], l: [10, 26, -75], fov: 50 },
      ] } },
  );
}

// Sky Reach (`far-reach`, islands over a cloud sea), shot data for any trailer. Ported from singleplayer
// scripts/steam-trailer/shots/sky-reach.mjs (cf104912d3^). Every key is absolute: the heightfield under an islet is the
// sea far below. Sunrest (0, 0) deck 30, the windmill isle (0, -64) across the rope bridge, the high step with the winch
// (-64, -126) +44, the storm crown (0, -190) +44. The low sun stands west-north-west.
{
  const Z = 'far-reach', T = 'golden', W = 'clear';
  shots.push(
    // up out of the cloud sea beside Sunrest's keel, over its rim to the archipelago
    { name: 'sr-rise', zone: Z, time: T, weather: W, secs: 4,
      setup: NO_VIEWMODEL + CALM,
      rig: { ease: true, keys: [
        { t: 0, p: [14, 18, 34], l: [-2, 30, -60], fov: 52 },
        { t: 4, p: [6, 46, 40], l: [-4, 26, -70], fov: 54 },
      ] } },
    // play: down the rope bridge to the windmill isle on the game's own camera
    { name: 'sr-bridge', zone: Z, time: T, weather: W, secs: 4, warm: 90,
      setup: js(VIEWMODEL, CALM, 'await window.__wildshard.pose({ x: 0, y: 30, z: -8, yaw: 0, pitch: -0.03 });'),
      afterWarm: held('move.forward') },
    // the whole archipelago from high up, a slow slide
    { name: 'sr-aerial', zone: Z, time: T, weather: W, secs: 4,
      setup: NO_VIEWMODEL + CALM,
      rig: { ease: true, keys: [
        { t: 0, p: [-30, 90, 70], l: [-10, 30, -90], fov: 55 },
        { t: 4, p: [20, 92, 72], l: [6, 30, -90], fov: 55 },
      ] } },
    // fight: the fan on a sky goat
    { name: 'sr-goat', zone: Z, time: T, weather: W, secs: 4, warm: 120,
      setup: VIEWMODEL + WILD,
      afterWarm: preyNear('/skyGoat|galeWisp/', 6),
      probe: NEAR_KINDS,
      tick: (t, i, sb, step) => js(aimAt(PREY, 0.2, 0.6),
        ([0.3, 1.2, 2.2].some((T2) => at(t, T2, step)) ? 'window.__wildshard.world.weapons.tryFire();' : '')) },
  );
}

// Nine Dragon Stack (a vertical neon city), shot data for any trailer. Ported from singleplayer
// scripts/steam-trailer/shots/nine-dragon.mjs (cf104912d3^). Every key is absolute: the city stands ~125 m up a shaft, so
// a heightfield under the lens means nothing. The zone has no creatures; its play is the grapple.
{
  const Z = 'nine-dragon-stack', T = 'night', W = 'rain';
  const D = Math.PI / 180;
  /** in-page: the player standing at (x, y, z), facing yaw / pitch (radians), no fall */
  const stand = (x, y, z, yaw, pitch) => `{ const w = window.__wildshard.world; w.freeCamera = false; const p = w.player; p.position.set(${x}, ${y}, ${z}); p.yaw = ${yaw}; p.pitch = ${pitch}; p.velocity?.set(0, 0, 0); }`;
  /** in-page: the world clock moved forward to `t` (the gondola crosses the shaft's axis at 5.167 + k * 52.36 s) */
  const clockAt = (t) => `{ const g = window.__wildshard.world.game; let T = ${t}; while (T < g.clock.elapsedTime) T += 2 * Math.PI / 0.12; g.clock.elapsedTime = T; }`;
  const GONDOLA_MID = 5.167;
  shots.push(
    // up the well's main shaft out of the mist, the crossings dropping past the lens, the gondola mid-frame
    { name: 'nd-rise', zone: Z, time: T, weather: W, secs: 3.6, warm: 240,
      setup: NO_VIEWMODEL, afterWarm: clockAt(GONDOLA_MID - 2.4),
      rig: { handheld: 0.2, keys: [
        { t: 0.0, p: [-14.2, 62, 8.0], l: [-13.8, 70, -30], fov: 54 },
        { t: 1.2, p: [-14.1, 70, 8.0], l: [-13.5, 79, -30], fov: 54 },
        { t: 2.4, p: [-14.0, 88, 7.9], l: [-13.1, 96, -30], fov: 54 },
        { t: 3.6, p: [-13.8, 116, 7.8], l: [-12.6, 120, -30], fov: 55 },
      ] } },
    // gliding up the stair street over the umbrellas, the signs either side
    { name: 'nd-stairs', zone: Z, time: T, weather: W, secs: 2.8, warm: 240,
      setup: NO_VIEWMODEL, afterWarm: clockAt(80),
      rig: { ease: true, handheld: 0.35, keys: [
        { t: 0.0, p: [20.6, 128.0, 5.6], l: [56, 138.5, 6.2], fov: 56 },
        { t: 2.8, p: [29.5, 132.3, 6.1], l: [56, 140.5, 6.0], fov: 55 },
      ] } },
    // play: the grapple from the well's rim: lock the gallery ring, jump, the claw carries the player across
    { name: 'nd-grapple', zone: Z, time: T, weather: W, secs: 2.8, warm: 180,
      setup: VIEWMODEL + stand(-19.5, 125, 12.25, -0.6, -0.35),
      afterWarm: js(stand(-19.5, 125, 12.25, -0.6, -0.35), 'window.__wildshard.world.lockSys.toggle();'),
      tick: (t, i, sb, step) => js(at(t, 0.24, step) ? 'window.__wildshard.world.player.touchJump = true;' : '',
        t > 1.25 ? `window.__wildshard.world.player.pitch = ${lerp(-20.05, -9, ease((t - 1.25) / 1.55)) * D};` : ''),
      probe: '(() => { const w = window.__wildshard.world; return { at: w.player.position.toArray().map((v) => +v.toFixed(1)) }; })()' },
    // the well's edge, looking down the canyon's ladder of crossings to the far gate, a slow crane up
    { name: 'nd-wide', zone: Z, time: T, weather: W, secs: 3.6, warm: 240,
      setup: NO_VIEWMODEL, afterWarm: clockAt(GONDOLA_MID - 1),
      rig: { ease: true, handheld: 0.15, keys: [
        { t: 0.0, p: [-19.5, 127.0, 9.8], l: [-19.5, 125.4, 0], fov: 61 },
        { t: 3.6, p: [-19.5, 128.6, 9.2], l: [-19.5, 127.2, -0.6], fov: 59 },
      ] } },
  );
}

// Mirror Salt (a salt-flat racing zone), shot data for any trailer. New for alpha 2 (meta ALPHA-2-TRAILER AT4): built in its
// own repo (shard-mirror-salt) with Claude Code, from a cleanroom scene into the engine. Spawn shots are relative to the
// player's spawn, as its layout moved through the cell map rework (11-21).
{
  const Z = 'mirror-salt', T = 'golden', W = 'clear';
  /** in-page: a rig round the spawn, `R` m out and `H` m up, from angle a0 to a1 (radians off its facing), aimed at it */
  const crane = (R, H, a0, a1, fov) => `{ const w = window.__wildshard.world, p = w.player.position.clone(), f = w.player.yaw;
    const o = (a) => [p.x - Math.sin(f + a) * ${R}, p.y + ${H}, p.z - Math.cos(f + a) * ${R}];
    window.__tr.setRig({ ease: true, keys: [{ t: 0, p: o(${a0}), l: [p.x, p.y + 2, p.z], fov: ${fov} }, { t: 4, p: o(${a1}), l: [p.x, p.y + 2, p.z], fov: ${fov} }] }); }`;
  shots.push(
    // play: across the mirror toward the arches on the game's own camera
    { name: 'm-run', zone: Z, time: T, weather: W, secs: 3.5, warm: 60, setup: VIEWMODEL + CALM, afterWarm: held('move.forward') + held('sprint') },
    // the start line: a low crane round the land yachts at the GO gate, the arches reflected in the salt
    { name: 'm-yachts', zone: Z, time: T, weather: W, secs: 4, setup: NO_VIEWMODEL + CALM, afterWarm: crane(25, 5, Math.PI + 0.6, Math.PI - 0.2, 60) },
  );
}

// Pine Hollow (photoreal pines), shot data for any trailer. Ported from singleplayer
// scripts/steam-trailer/shots/pine.mjs (cf104912d3^); the URL harness (elite=, boss=, tod=) is gone, so the time and the
// weather are Debug settings and the fight takes the boars and elk the zone spawns. Rig keys: p and l [x, dy, z] above
// the ground (rel + relLook).
{
  const Z = 'pine-hollow';
  shots.push(
    // the standing stones: a slow drift round them, low sun through the trunks
    { name: 'p-stones', zone: Z, time: 'golden', weather: 'clear', secs: 4,
      setup: NO_VIEWMODEL + CALM,
      rig: { rel: true, relLook: true, ease: true, keys: [
        { t: 0, p: [124, 1.6, -20], l: [178, 7, -34], fov: 52 },
        { t: 4, p: [131, 2.0, -23], l: [178, 7, -34], fov: 50 },
      ] } },
    // the valley from the ridge: a crane up over the treetops
    { name: 'p-final', zone: Z, time: 'golden', weather: 'clear', secs: 5,
      setup: NO_VIEWMODEL + CALM,
      rig: { rel: true, relLook: true, ease: true, keys: [
        { t: 0, p: [24, 5, 196], l: [-10, 8, 60], fov: 55 },
        { t: 5, p: [27, 11, 204], l: [-14, 6, 56], fov: 57 },
      ] } },
    // the pond at sunset
    { name: 'p-pond', zone: Z, time: 'sunset', weather: 'clear', secs: 4,
      setup: NO_VIEWMODEL + CALM,
      rig: { rel: true, relLook: true, keys: [
        { t: 0, p: [-56, 1.7, 92], l: [-88, 12, 152], fov: 52 },
        { t: 4, p: [-64, 1.5, 100], l: [-88, 12, 152], fov: 52 },
      ] } },
    // play: a jog through the pines on the game's own camera
    { name: 'p-run', zone: Z, time: 'golden', weather: 'clear', secs: 4, warm: 90,
      setup: VIEWMODEL + CALM,
      afterWarm: held('move.forward') + held('sprint'),
      tick: (t) => `window.__wildshard.world.player.pitch = ${lerp(0, -0.05, ease(t / 4)).toFixed(4)};` },
    // fight: the crossbow on a charging boar
    { name: 'p-boar', zone: Z, time: 'golden', weather: 'clear', secs: 4, warm: 120,
      setup: VIEWMODEL + WILD,
      afterWarm: preyNear('/boar|elk/', 9),
      probe: NEAR_KINDS,
      tick: (t, i, sb, step) => js(aimAt(PREY, 0.2, 0.5),
        ([0.4, 1.6, 2.8].some((T) => at(t, T, step)) ? 'window.__wildshard.world.weapons.tryFire();' : '')) },
  );
}
