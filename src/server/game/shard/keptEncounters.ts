// HOST-AUDIT HA18 (`persist`, format 0.98) on the room: the encounter ports a world lends its fights. A row that declares
// `persist` keeps its record (beaten, reward taken, wins) and the parts it names, its wounds and its body's place, in the
// world's save (`keptEncountersKey`, one record per encounter id, shared by every player). A row that doesn't keeps nothing,
// as before. The HA29 save rules hold: records are by id and a record no row keeps any more is dropped at the next write; a
// place taken under another world stamp is not restored; a restore from a continuation reads nothing (the continuation holds
// the fight).
import type { SaveStore } from '@wildshard/engine/saves/store';
import type { EncounterKept, PhaseEncounterPorts } from '@wildshard/engine/ai/phases';
import { keptEncountersKey, type KeptEncounter } from '../../../shared/game/saves';

/** What a row says about its keeping. */
export interface KeptEncounterRow { readonly id: string; readonly persist?: readonly string[] }
/** What a world lends one fight: its record, its reward and (for a row that declares `persist`) what its save kept. */
export type WorldEncounterPorts = Omit<PhaseEncounterPorts, 'presentation' | 'fight'>;
type Ports = WorldEncounterPorts;

const fresh = (): KeptEncounter => ({ defeated: false, rewardTaken: false, kills: 0 });
const nothingKept = (): Ports => ({ saved: { defeated: false, rewardTaken: false, kills: 0 }, persist: () => undefined, reward: () => undefined });

/** The ports for each encounter id of a world whose save is `store` under `namespace`, built at world stamp `stamp`. */
export function keptEncounterPorts(store: SaveStore, namespace: string, rows: readonly KeptEncounterRow[], stamp: string, restoring: boolean): (id: string) => Ports {
  const keeps = new Set(rows.filter(row => (row.persist ?? []).length > 0).map(row => row.id));
  if (keeps.size === 0) return nothingKept;
  const slot = store.define(keptEncountersKey);
  const write = (id: string, change: (record: KeptEncounter) => KeptEncounter): void => {
    const all = slot.read(namespace), next: Record<string, KeptEncounter> = {};
    for (const [key, record] of Object.entries(all)) if (keeps.has(key)) next[key] = record;
    next[id] = change(next[id] ?? fresh());
    slot.write(next, namespace);
  };
  return id => {
    if (!keeps.has(id)) return nothingKept();
    const record = slot.read(namespace)[id] ?? fresh();
    const place = record.place !== undefined && record.place.stamp === stamp ? { x: record.place.at[0], y: record.place.at[1], z: record.place.at[2], yaw: record.place.yaw } : undefined;
    const read: EncounterKept = { ...(record.wounds === undefined ? {} : { wounds: { ...record.wounds } }), ...(place === undefined ? {} : { place }) };
    return {
      saved: { defeated: record.defeated, rewardTaken: record.rewardTaken, kills: record.kills },
      persist: saved => { write(id, was => ({ ...was, defeated: saved.defeated, rewardTaken: saved.rewardTaken, kills: saved.kills })); },
      reward: () => undefined,
      kept: { ...(restoring ? {} : { read }), keep: kept => {
        write(id, was => {
          const { wounds: _wounds, place: _place, ...rest } = was;
          return { ...rest, ...(kept.wounds === undefined ? {} : { wounds: { ...kept.wounds } }),
            ...(kept.place === undefined ? {} : { place: { at: [kept.place.x, kept.place.y, kept.place.z], yaw: kept.place.yaw, stamp } }) };
        });
      } },
    };
  };
}
