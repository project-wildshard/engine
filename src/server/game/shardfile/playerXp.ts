// HOST-AUDIT HA30 (G19): the engine's XP owner on top of the `player/levels` reader. Each player's XP is counted from
// level 1; the row's `sources` say what each kind of deed pays:
//   - `kill`: every player a death is credited to (the host's credit rule), scaled by the foe's level when the rule
//     says so (a camp body's level is the low end of its camp's band, any other foe level 1);
//   - `quest`: a player whose quest closes (its step goes to none);
//   - `find`, `gather`, `craft`, `daily`: through `award`, for the owners of those deeds.
// It publishes each player's XP as their own line (`progress.xp`), which the page reads into the `progress.*` HUD reads.
// The XP is the host's state (one adapter), so a room's save keeps it. Nothing is installed without `player/levels`.
import * as v from 'valibot';
import { PlayerLevelsSchema, type XpSource } from '@wildshard/format/playerLevels';
import type { Shardfile } from '@wildshard/format/shardSchema';
import type { SimHost } from '@wildshard/engine/sim';
import { publishOwned } from '@wildshard/engine/sim/shardRows';
import { levelReading, xpAward } from '../../../shared/game/systems/playerLevels';
import { campOf } from '../../../shared/game/shardfile/creatureCamps';

/** The owned line a player's XP rides on. */
export const XP_LINE = 'progress.xp';
export const XP_STEP = 'progress.xp';
const Saved = v.strictObject({ version: v.literal(1), players: v.array(v.tuple([v.string(), v.pipe(v.number(), v.integer(), v.minValue(0))])) });

/** What the XP owner answers. */
export interface PlayerXp {
  readonly xp: (player: string) => number;
  readonly level: (player: string) => number;
  readonly award: (player: string, kind: XpSource, level?: number) => number;
}

const owners = new WeakMap<SimHost, PlayerXp>();
/** The host's XP owner, or undefined when its shard declares no levels. */
export function hostPlayerXp(host: SimHost): PlayerXp | undefined { return owners.get(host); }

/** Install the XP owner for a shard's `player/levels`; undefined when it has none. */
export function installPlayerXp(host: SimHost, shard: Pick<Shardfile, 'creatures'>, section: unknown): PlayerXp | undefined {
  if (section === undefined) return undefined;
  const row = v.parse(PlayerLevelsSchema, section), xps = new Map<string, number>();
  const owner: PlayerXp = {
    xp: player => xps.get(player) ?? 0,
    level: player => levelReading(row, xps.get(player) ?? 0).level,
    award: (player, kind, level = 1) => {
      const gained = xpAward(row, kind, level);
      if (gained > 0 && host.players.has(player)) xps.set(player, (xps.get(player) ?? 0) + gained);
      return gained;
    },
  };
  host.credited.push((body, players) => {
    const level = campOf(shard, body)?.camp.level?.[0] ?? 1;
    for (const player of players) owner.award(player, 'kill', level);
  });
  host.events.on('quest.step', ({ step, previous, player }) => {
    if (step !== null || previous === null) return;
    for (const id of player === undefined ? host.players.keys() : [player]) owner.award(id, 'quest');
  }, host.scope);
  publishOwned(host, XP_LINE, (player, out) => { if (host.players.has(player)) out.set(XP_LINE, xps.get(player) ?? 0); });
  host.adapters.set(XP_STEP, { joined: true,
    snapshot: () => ({ version: 1, players: [...xps].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0) }),
    restore: value => { const saved = v.parse(Saved, value); xps.clear(); for (const [player, xp] of saved.players) xps.set(player, xp); },
  });
  owners.set(host, owner);
  host.scope.onDispose(() => { if (owners.get(host) === owner) owners.delete(host); if (host.adapters.has(XP_STEP)) host.adapters.delete(XP_STEP); });
  return owner;
}
