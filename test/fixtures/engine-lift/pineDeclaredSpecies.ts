import { readSpeciesPrograms, type SpeciesPrograms } from '@wildshard/format/speciesPrograms';
import { declaredBodySchedule } from '../../../src/server/game/ai/brain';
import { nativeSpeciesOf } from '../../../src/server/game/population/declaredNative';
import { resolveCreatureLayers } from '../../../src/server/game/shardfile/creatureLayers';
import { pinePin } from './pins';

/**
 * HOST-AUDIT HA15 (Pine r39, `creatures` on): Pine ships no roster file (its camps stand its creatures), so a test's
 * fixture roster reads Pine's species as the engine reads a declared row (`nativeSpeciesOf`, OF30): each kind's first hunt
 * row, the kind's later rows lent as its spawn-only variants (Pine's thralls), the hunt's bands the shard's body schedule.
 * r37's roster named the same rows (deer, elk + thrall, boar + thrall, bear, king) and read the same species; r39's hare
 * (a zigzag flight no species programme holds) never stood in a roster, so it is left out.
 */
export function pineDeclaredSpecies(): SpeciesPrograms {
  const { rows, creatures } = pinePin.product.shardfile, layers = resolveCreatureLayers(rows, creatures.brains);
  const hunting = rows.species.filter(row => row.kind !== 'hare' && layers.get(row.id)?.brain.kind === 'hunt'), seen = new Set<string>();
  const native = hunting.flatMap(row => {
    if (seen.has(row.kind)) return [];
    seen.add(row.kind);
    return [nativeSpeciesOf(rows, creatures, row.id, hunting.filter(other => other.kind === row.kind && other.id !== row.id).map(other => other.id))];
  });
  const bands = declaredBodySchedule(creatures);
  if (bands === undefined) throw new Error('Pine declares no body schedule');
  return readSpeciesPrograms({ page: [], native, hunt: { limit: 512, player: 'origin', fight: { telegraphed: false }, bands: { ...bands },
    hit: { namespace: 'creature', tags: ['feel.blow', 'cover.checked'] } } });
}
