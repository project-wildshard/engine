// HOST-AUDIT HA19 (format 0.117): a quest's contract board as the quest table's `contracts` row (one for now), the
// catalogue a zone's contracts file held. The server composition reads it by section path; a page board with `table`.
import type { ContractCatalogue } from '@wildshard/format/contracts';

/** The quest table's contract board; a table with none refuses by name. */
export function tableContracts(section: unknown): ContractCatalogue {
  const [board] = (section as { quests?: { contracts?: readonly ContractCatalogue[] } } | undefined)?.quests?.contracts ?? [];
  if (board === undefined) throw new Error('Quest board reads the quest table\'s contracts, which quests/quests does not declare');
  return board;
}
