import * as v from 'valibot';
import type { SimHost } from '@wildshard/engine/sim';
import type { Shardfile } from '@wildshard/format/shardSchema';
import { campOf } from '../../../shared/game/shardfile/creatureCamps';
import { declaredHerdOf } from './declaredHerds';

/**
 * HOST-AUDIT HA15: what a shard's own decision rows say to its camps (one zone's rules over its herds, in its WASM).
 * `camp.goal` gives every body of a camp a wander goal its brain walks to the next times it wanders, ahead of the camp's
 * own shelter; it never steers, so a goal-holding body still flees. `camp.centre` stands the camp's group centre (its
 * declared herd's: a straggler walks back to it, a fallen body returns at it). The goals are saved; a centre rides the
 * herds' own save.
 */
export interface CampGoal { readonly x: number; readonly z: number; readonly r: number }
const goals = new WeakMap<SimHost, Map<string, CampGoal>>();
const SAVE = 'creatures.camp-goals';
const finite = v.pipe(v.number(), v.finite());
const Saved = v.array(v.tuple([v.string(), finite, finite, v.pipe(finite, v.minValue(0))]));

/** The goal a decision row gives this camp body's camp, or null. */
export function campGoal(host: SimHost, shard: Pick<Shardfile, 'creatures'>, id: string): CampGoal | null {
  const camp = campOf(shard, id)?.camp;
  return camp === undefined ? null : goals.get(host)?.get(camp.id) ?? null;
}

/** The camp goals' owner on `host`: set or let go of a camp's goal, stand its centre. Saved once installed. */
export function installCampGoals(host: SimHost, shard: Pick<Shardfile, 'creatures'>): {
  readonly goal: (camp: string, goal: CampGoal | null) => void;
  /** the camp's live herd, resolved now (throws when it stands none), and a setter for its centre to run at commit */
  readonly centre: (camp: string) => (x: number, z: number) => void;
} {
  let held = goals.get(host);
  if (held === undefined) {
    const own = new Map<string, CampGoal>(); held = own; goals.set(host, own);
    host.adapters.set(SAVE, { snapshot: () => [...own].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([camp, goal]) => [camp, goal.x, goal.z, goal.r]),
      restore: saved => {
        const rows = v.parse(Saved, saved), known = new Set((shard.creatures.camps ?? []).map(camp => camp.id));
        if (rows.some(([camp]) => !known.has(camp))) throw new Error('A saved camp goal names no camp');
        // a camp holds one goal, and r 0 is the command's let-go, never a held goal
        if (new Set(rows.map(([camp]) => camp)).size !== rows.length || rows.some(row => row[3] <= 0)) throw new Error('Invalid saved camp goals');
        own.clear(); for (const [camp, x, z, r] of rows) own.set(camp, { x, z, r });
      } });
  }
  const map = held;
  const herdOf = (camp: string): NonNullable<ReturnType<typeof declaredHerdOf>> => {
    for (const [id, body] of host.entities) {
      if (campOf(shard, id)?.camp.id !== camp) continue;
      const herd = declaredHerdOf(host, body); if (herd !== null) return herd;
    }
    throw new Error(`Camp ${camp} stands no group to centre`);
  };
  return {
    goal: (camp, goal) => { if (goal === null) map.delete(camp); else map.set(camp, goal); },
    centre: camp => { const herd = herdOf(camp); return (x, z) => { herd.cx = x; herd.cz = z; }; },
  };
}
