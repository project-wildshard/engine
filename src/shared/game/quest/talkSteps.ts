/**
 * HOST-AUDIT HA19 (lane quest-wasm-3, format 0.118): a quest page's talk steps. Talks carry their step rows, which the
 * runner evaluates, or name the quest table's step rules row (`{ table: id }`). A named row with the zone's decision is
 * asked through the server's own host (`QuestStepDecision`) on the page's copy of the decision's program; without one,
 * its rows are run. So the page's talks and the server's steps read one row and one program; no zone word is named.
 *
 *   const steps = questTalkSteps(talks.steps, product.shardfile.quests, program => ReturnProgram.page(program, scope));
 */
import * as v from 'valibot';
import type { ReturnProgram } from '../population/returnProgram';
import { QuestStepDecision, type QuestStepDecisionRows, type QuestSteps } from './stepDecision';
import { QuestStepRunner } from './steps';

/** A quest table step rules row, as the page reads it. */
interface StepRulesRow { readonly id: string; readonly rules: unknown; readonly decision?: QuestStepDecisionRows }
const NamedRow = v.strictObject({ table: v.pipe(v.string(), v.minLength(1)) });

/** The talks' steps: their own rows, or the named table row's decision or rows. */
export function questTalkSteps(steps: unknown, table: { readonly stepRules?: readonly StepRulesRow[] } | undefined,
  program: (rows: unknown) => Pick<ReturnProgram, 'project'>): QuestSteps {
  const named = v.safeParse(NamedRow, steps);
  if (!named.success) return new QuestStepRunner(steps);
  const id = named.output.table, row = table?.stepRules?.find(candidate => candidate.id === id);
  if (row === undefined) throw new Error(`Quest talks name the step rules row ${id}, which the quest table lacks`);
  return row.decision === undefined ? new QuestStepRunner(row.rules) : new QuestStepDecision(program(row.decision.program), row.decision);
}
