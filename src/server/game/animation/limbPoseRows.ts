import type { ShardCreatures } from '@wildshard/format/creatures';
import type { SimHost } from '@wildshard/engine/sim';
import type { AnimalSim } from '@wildshard/engine/entities/AnimalSim';
import { installNativeLimbPoses } from './limbPopulation';

/** The step a limb pose row's service runs on (its save key too): the row's id under `limbs.`. */
export function limbPoseStep(id: string): string { return `limbs.${id}`; }

/**
 * HOST-AUDIT HA15 (G8): `actors/creatures` `limbPoses` rows, the native limb pose service as its own rows (it was a
 * population roster's part). Each row stands one service, on the step `limbs.<id>`, posing every stood body of the species
 * it names: the declared spawn rows and the camps' bodies, in spawn order, up to its `limit`. A shard with no rows installs
 * nothing. `creatures` is the counted view the simulation stands (`countedShard`), so the bodies are already in the host.
 * The service owns the host's body step hooks, so a shard poses through one row, and not beside a population roster's.
 */
export function installCreatureLimbPoses(host: SimHost, creatures: Pick<ShardCreatures, 'limbPoses' | 'spawns'>): void {
  const rows = creatures.limbPoses ?? [];
  if (rows.length > 1) throw new Error(`A shard poses its limbs through one limbPoses row, not ${String(rows.length)}`);
  for (const row of rows) {
    const { id, species, ...rest } = row, kinds = new Set(species);
    const service = installNativeLimbPoses(host, { ...rest, step: limbPoseStep(id) });
    for (const spawn of creatures.spawns) {
      if (!kinds.has(spawn.species)) continue;
      const body: AnimalSim | undefined = host.entities.get(spawn.id);
      if (body === undefined) throw new Error(`Limb pose row ${id} names ${spawn.species}, whose body ${spawn.id} is not standing`);
      service.attach(Object.assign(body, { hidden: 'hidden' in body && body.hidden === true, sampleTerrain: () => undefined }));
    }
  }
}
