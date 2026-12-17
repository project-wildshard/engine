/** HOST-AUDIT HA20: the room's old stealth host (SERVER-PARITY SS4: each seat stepped the page's StealthCrouch) is deleted;
 *  the senses (`actors/senses`, worldSenses.ts) hide, notice and ambush. What stays is the retirement of its saved seats, so a
 *  room saved while it stood restores on the senses. */
import * as v from 'valibot';
import type { SimHost } from '@wildshard/engine/sim';
import type { ShardFolder } from '../../../shared/game/shardfile/shardFolder';

const finite = v.pipe(v.number(), v.finite()), truth = v.boolean();
const Threat = v.strictObject({ x: finite, z: finite, awareness: finite, alert: finite, hunting: finite });
const Saved = v.strictObject({ detection: v.strictObject({ state: v.record(v.string(), finite), elapsed: finite }),
  state: v.string(), cover: finite, threat: finite, inLongGrass: truth, canCrouch: truth, latched: truth, threatX: finite, threatZ: finite,
  pendingToggle: truth, pendingCancel: truth, toggleWas: truth, shotUntil: finite, t: finite, hinted: truth,
  observation: v.strictObject({ grass: finite, mounted: truth, forced: truth, threats: v.pipe(v.array(Threat), v.maxLength(8)) }) });

/** Whether a saved adapter's value is this host's seats continuation: one seat's law (a JSON string), or `{ lead, others }`. */
function stealthSeatsValue(value: unknown): boolean {
  const seat = (entry: unknown): boolean => {
    if (typeof entry !== 'string') return false;
    try { return v.safeParse(Saved, JSON.parse(entry)).success; } catch { return false; }
  };
  if (seat(value)) return true;
  if (typeof value !== 'object' || value === null || Object.keys(value).length !== 2 || !('lead' in value) || !('others' in value)) return false;
  const { others } = value as { others: unknown };
  return seat((value as { lead: unknown }).lead) && typeof others === 'object' && others !== null && Object.values(others).every(seat);
}
/** HOST-AUDIT HA20, HA29: a room saved while this host stood (a shard before its senses port) restores on the senses. Its seats'
 *  continuation is the only state the switch leaves without an owner, so it is retired before the restore: each saved adapter
 *  no host owns whose value is a stealth seat (lane ha20-2: by value only, as the `player/stealth` section and its `system`
 *  id are gone). The senses keep no save, so everything else in the room comes back exactly. Called on a restoring host
 *  before restore. */
export function retireNativeStealth(host: Pick<SimHost, 'retireAdapter' | 'adapters' | 'hasStep'>, saved: { readonly adapters: readonly { readonly id: string; readonly state: unknown }[] },
  product: Pick<ShardFolder, 'has'>): readonly string[] {
  if (!product.has('actors/senses')) return [];
  const ids = saved.adapters.filter(entry => !host.adapters.has(entry.id) && !host.hasStep(entry.id) && stealthSeatsValue(entry.state)).map(entry => entry.id);
  for (const id of ids) host.retireAdapter(id);
  return ids;
}
