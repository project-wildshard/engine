/**
 * HOST-AUDIT HA22 (HA11, HA13): the files a quest composition's figures read. The row names its figure catalogue and
 * model rows (`figures.catalogue`, `figures.models`, format 0.117); a row that names neither (every head served before
 * 0.117) reads the old fixed names. Client-only, no I/O.
 */

/** A quest composition's `figures` row, as any format since 0.110 writes it. */
interface QuestFigureRow {
  readonly file?: string;
  readonly catalogue?: string;
  readonly models?: string;
}

/** The figure rows, figure catalogue and model rows file a composition's figures read. */
export interface QuestFigureFiles {
  /** HOST-AUDIT HA19 (lane dw-quests, 0.118): none when the figures read the composition's own page rows. */
  readonly figures: string | undefined;
  readonly catalogue: string;
  readonly models: string;
}

/** The files `row` names, the old fixed names where it names none. */
export function questFigureFiles(row: QuestFigureRow): QuestFigureFiles {
  return { figures: row.file, catalogue: row.catalogue ?? 'people/catalogue.json', models: row.models ?? 'models/world-scenes.json' };
}

/** The three files as a list, for an admission check that each is in the product. */
export function questFigureList(row: QuestFigureRow): readonly string[] {
  const files = questFigureFiles(row);
  return files.figures === undefined ? [files.catalogue, files.models] : [files.figures, files.catalogue, files.models];
}
