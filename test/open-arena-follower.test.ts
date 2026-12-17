// oxlint-disable-next-line import/no-nodejs-modules -- Rapier is a shipped binary.
import { readFileSync } from 'node:fs';
import { parseArenaScriptData, type ArenaScriptData } from '@wildshard/format/arenaScriptRows';
import { PerspectiveCamera } from 'three';
import { beforeAll, expect, test } from 'vitest';
import { createSimHost, type SimHost } from '../src/server/engine/sim';
import { openArenaNativeViews } from '../src/server/game/boss/headlessArenaViews';
import { loadRapier, type Rapier } from '../src/shared/engine/physics/rapier';
import { OpenArenaFight, type ArenaDraw } from '../src/shared/game/boss/openArenaFight';
import { OPEN_ARENA_VIEW } from '../src/shared/game/shardfile/wirePrompts';
import { lendNalatiPasture, nalatiPin, titanPrograms as programs } from './fixtures/engine-lift/pins';
import { SIM_LEVEL } from './fixtures/sim-level/level';
import { fightFile, liveFights } from './fixtures/fightRows';
// HOST-AUDIT HA18 (lane f114-pins2): the Titan's files as his fight row names them (Nalati r29 renames them and stands the
// row from his encounter)
const FIGHTS = liveFights('nalati-grasslands'), TITAN_FIGHT = fightFile(FIGHTS, 'nalati.titan', 'fight'), TITAN_GEOMETRY = fightFile(FIGHTS, 'nalati.titan', 'geometry');

// HOST-AUDIT HA18 G8 (titan-7): the page follows a server's Titan fight and decides nothing, so it must stand when the
// fight's law has left the program (a brain runs it: `titan` on drops the old projections from `nalati.titan`).
let rapier: Rapier;
beforeAll(async () => { rapier = await loadRapier(readFileSync('public/assets/physics/rapier.wasm')); });

const data = parseArenaScriptData({ ...await nalatiPin.product.json<Record<string, unknown>>(TITAN_FIGHT), programs: { attack: programs.attack, wind: programs.wind } }, await nalatiPin.product.json(TITAN_GEOMETRY as 'combat/fight-geometry/titan.json'));
/** The rows as a brain's module leaves them: the fight's and the clocks' events name nothing the program holds. */
const gone = (rows: ArenaScriptData): ArenaScriptData => {
  const away = <S extends Readonly<Record<string, string>>>(signals: S): S => Object.fromEntries(Object.entries(signals).map(([event, signal]) => [event, `${signal}.gone`])) as S;
  return { ...rows, script: { ...rows.script, fight: { ...rows.script.fight, signals: away(rows.script.fight.signals) } }, clocks: { ...rows.clocks, frame: { ...rows.clocks.frame, signals: away(rows.clocks.frame.signals) } } };
};

function fight(host: SimHost, rows: ArenaScriptData, follows: boolean): OpenArenaFight<ArenaDraw> {
  return new OpenArenaFight({ scope: host.scope, weather: { stormActive: true, flash: 0, raise: () => undefined }, tieSpot: null, ai: () => host.rng.stream('ai'), fog: () => null,
    camera: new PerspectiveCamera(), wild: { trample: () => undefined, onEvent: () => undefined }, phone: true, ground: (x, z) => host.groundHeightAt(x, z), wind: { dirX: 1, dirZ: 0, speed: 1 },
    ...follows ? { follows: true as const } : {} },
  { player: { position: host.players.values().next().value!.position }, boss: null, engaged: false, mounted: () => true, contact: () => false,
    throwRider: () => undefined, horseSteed: () => undefined, feed: () => undefined, toast: () => undefined, riderOwner: () => null }, rows, openArenaNativeViews(host, rows));
}

test('G8: a page follows the Titan with the law gone from his program, and draws what it hears', () => {
  const host = createSimHost({ ...SIM_LEVEL, entities: [] }, { rapier });
  try {
    lendNalatiPasture(host.scope);
    const rows = gone(data);
    // the fight that decides asks the program for its law, and finds none
    expect(() => fight(host, rows, false)).toThrow(/Missing projection event/);
    const page = fight(host, rows, true), word = page.lookWord();
    expect(page.tied).toBe(false); expect(page.body.visible).toBe(false);
    // a look as the server's fight says it (arenaWords): shown, fighting, the heart open, tied, a spear struck
    const keys = ['visible', 'alpha', 'flash', 'dome', 'sealed', 'fighting', 'open', 'victoryT', 'hp', 'tied'] as const;
    const said: Record<typeof keys[number], number> = { visible: 1, alpha: 0.8, flash: 0.2, dome: 0, sealed: 1, fighting: 1, open: 1, victoryT: -1, hp: 780, tied: 1 };
    const look = [...keys.map(key => said[key]), 3, 1, 0.85, -17.8, 25.9, 9, ...word.slice(16)];
    page.hear(OPEN_ARENA_VIEW.look, look);
    expect(page.tied).toBe(true); expect(page.body.visible).toBe(true); expect(page.heartOpen).toBe(true); expect(page.hp).toBe(780);
    // the step mask a look carries is the boundary's (its answer the page applies); the rest reads back as it was said
    const back = page.lookWord(); expect(page.boundary.mask).toBe(3);
    expect([...back.slice(0, 10), ...back.slice(11, 16)]).toEqual([...look.slice(0, 10), ...look.slice(11, 16)]);
    page.hear(OPEN_ARENA_VIEW.whirl, [1, 0.5, 1, 3, 4, 5]); page.hear(OPEN_ARENA_VIEW.fire, [1, 0]);
    expect(page.viewLoan.whirls.drawn[1]).toEqual({ k: 0.5, shown: 1, x: 3, y: 4, z: 5 }); expect(page.viewLoan.fireOn()).toBe(true);
    // the cells of a row as the server's field said them, then frames that draw it all and decide nothing
    const field = page.viewLoan.field;
    page.hear(OPEN_ARENA_VIEW.cells, [0, 0, 5]); expect(field.modeCells[0]).toBe(field.rows.states.active);
    for (let i = 0; i < 30; i++) page.followFrame(1 / 30, i / 30);
    expect(page.tied).toBe(true); expect(page.hp).toBe(780);
  } finally { host.scope.dispose(); }
});

test('G8: a page follows a brain-run Titan whose build names no attack program at all (titan on)', () => {
  const host = createSimHost({ ...SIM_LEVEL, entities: [] }, { rapier });
  try {
    lendNalatiPasture(host.scope);
    const rows: ArenaScriptData = { ...data, programs: { wind: data.programs.wind } };
    expect(() => fight(host, rows, false)).toThrow(/Missing encounter command program/);
    const page = fight(host, rows, true);
    expect(page.tied).toBe(false);
    page.hear(OPEN_ARENA_VIEW.look, [1, 0.8, 0.2, 0, 1, 1, 1, -1, 780, 1, 3, 1, 0.85, -17.8, 25.9, 9, ...page.lookWord().slice(16)]);
    expect(page.tied).toBe(true); expect(page.hp).toBe(780);
    for (let i = 0; i < 30; i++) page.followFrame(1 / 30, i / 30);
    expect(page.hp).toBe(780);
  } finally { host.scope.dispose(); }
});
