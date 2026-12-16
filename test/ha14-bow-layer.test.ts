import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// HOST-AUDIT HA14 (S68, G7): a bow is a weapon, not an engine part. The held bow, its profile, the arms only it poses,
// its draw clock and its aim law live in the game layer; the engine layer keeps no bow file and no export names one.
const ROOT = resolve(import.meta.dirname, '..');
const MOVED: readonly (readonly [from: string, to: string])[] = [
  ['src/client/engine/combat/view/Bow.ts', 'src/client/game/weapons/bow/Bow.ts'],
  ['src/client/engine/combat/view/bowProfile.ts', 'src/client/game/weapons/bow/bowProfile.ts'],
  ['src/client/engine/player/firstPersonArms.ts', 'src/client/game/weapons/bow/firstPersonArms.ts'],
  ['src/shared/engine/combat/bowLaw.ts', 'src/shared/game/weapons/bowLaw.ts'],
  ['src/shared/engine/combat/bowDraw.ts', 'src/shared/game/weapons/bowDraw.ts'],
];

describe('HA14: the bow out of the engine layer', () => {
  it('keeps each bow file in the game layer, none in the engine layer', () => {
    for (const [from, to] of MOVED) {
      expect(existsSync(resolve(ROOT, from)), from).toBe(false);
      expect(existsSync(resolve(ROOT, to)), to).toBe(true);
    }
  });

  it('names no bow file among the engine layer exports', () => {
    const exports = (JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as { exports: Record<string, unknown> }).exports;
    const engineLayer = Object.entries(exports).filter(([key, target]) => !key.startsWith('./game/') && typeof target === 'string' && /\/(client|shared|server)\/engine\//u.test(target));
    expect(engineLayer.filter(([, target]) => /[Bb]ow|firstPersonArms/u.test(String(target))).map(([key]) => key)).toEqual([]);
  });
});
