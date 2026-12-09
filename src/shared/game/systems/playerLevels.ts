import { levelAt, type ConColour, type LevelBand, type PlayerLevels, type XpSource } from '@wildshard/format/playerLevels';

/** A player's place on the `player/levels` row: the level, its band, and the XP into it and to the next (null at the top). */
export interface LevelReading {
  readonly level: number;
  readonly band: LevelBand | undefined;
  readonly into: number;
  readonly next: number | null;
}

/**
 * HOST-AUDIT HA30 (G19): what the engine reads of `player/levels`. `xp[i]` is the XP, counted from level 1, to reach
 * level `i + 2`, so the level is one past the steps passed, held at `top`. Pure: the XP owner (saves, awards) and the
 * HUD's `progress.*` reads sit on top.
 */
export function levelReading(row: Readonly<PlayerLevels>, xp: number): LevelReading {
  const level = Math.min(row.top, levelAt(row, xp)), from = level === 1 ? 0 : row.xp[level - 2] ?? 0;
  const next = level >= row.top ? null : row.xp[level - 1] ?? null;
  return { level, band: bandOf(row, level), into: xp - from, next: next === null ? null : next - from };
}
/** The band `level` falls in: the last whose `from` it has reached. */
export function bandOf(row: Readonly<PlayerLevels>, level: number): LevelBand | undefined {
  return (row.bands ?? []).findLast(band => level >= band.from);
}
/** The con colour of a foe `diff` levels above the player (below when negative): the last row whose `diff` it reaches,
 * else the first (the greyest) for a foe below every row. */
export function conOf(row: Readonly<PlayerLevels>, diff: number): ConColour | undefined {
  const rows = row.con ?? [];
  return rows.findLast(con => diff >= con.diff) ?? rows[0];
}
/** The XP a `kind` earns, scaled by the foe's or quest's level when its rule says so; 0 when no rule names it. */
export function xpAward(row: Readonly<PlayerLevels>, kind: XpSource, level = 1): number {
  const rule = row.sources?.find(source => source.kind === kind);
  if (rule === undefined) return 0;
  return rule.scale === 'level' ? rule.xp * Math.max(1, level) : rule.xp;
}
