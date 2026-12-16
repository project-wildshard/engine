/**
 * HOST-AUDIT HA19 (lane quest-wasm, format 0.118): the step rules' generic host on the zone's own decision. A finished
 * talk, follow or kill asks the zone's compiled program the signal its decision row names for that step, with the flags
 * the row's observations read; each of that signal's action channels the program answers non-zero commits its effects,
 * in the row's order. The program owns the conditions (the zone's `quest.as`); the row holds the rewards; this host names no zone word.
 *
 *   const steps = new QuestStepDecision(ReturnProgram.native(host, decision.program), decision);
 *   commitQuestEffects(host, pack, steps.signal({ kind: 'talk', target }, { flags: flags.all, inventory }));
 */
import type { QuestTableStepRules } from '@wildshard/format/questRuntime';
import type { ReturnProgram } from '../population/returnProgram';
import type { QuestStepEffect, QuestStepFrame, QuestStepSignal } from './steps';

/** A step rules row's decision (format 0.118). */
export type QuestStepDecisionRows = NonNullable<QuestTableStepRules['decision']>;
/** What a composition asks of its steps: a finished signal's effects, and every flag they may write. */
export interface QuestSteps {
  readonly signal: (signal: QuestStepSignal, source: QuestStepFrame) => readonly QuestStepEffect[];
  readonly writes: string[];
}

export class QuestStepDecision implements QuestSteps {
  readonly rows: QuestStepDecisionRows;
  private readonly program: Pick<ReturnProgram, 'project'>;
  private readonly asked: ReadonlyMap<string, string>;
  constructor(program: Pick<ReturnProgram, 'project'>, rows: QuestStepDecisionRows) {
    this.program = program; this.rows = rows;
    this.asked = new Map(Object.entries(rows.signals).map(([name, step]): [string, string] => [`${step.kind} ${step.target}`, name]));
  }
  /** Every flag the actions may raise or clear on the player they run for. */
  get writes(): string[] {
    return Object.values(this.rows.actions).flatMap(actions => Object.values(actions).flatMap(effects => effects.flatMap(effect => effect.kind === 'flag' ? [effect.flag] : [])));
  }
  /** A step the row names no signal for does nothing, as a row-less runner does. */
  signal(signal: QuestStepSignal, source: QuestStepFrame): readonly QuestStepEffect[] {
    const name = this.asked.get(`${signal.kind} ${signal.target}`);
    if (name === undefined) return [];
    const flags = new Set(source.flags), observed: Record<string, number> = {};
    for (const [field, row] of Object.entries(this.rows.observations)) if (row.on === undefined || row.on === name) observed[field] = flags.has(row.source.flag) ? 1 : 0;
    const answer = this.program.project(name, observed), output: QuestStepEffect[] = [];
    for (const [channel, effects] of Object.entries(this.rows.actions[name] ?? {})) {
      if ((answer[channel] ?? 0) === 0) continue;
      if (source.inventory === undefined && effects.some(effect => effect.kind === 'item')) throw new Error('Quest item effects require inventory facts');
      output.push(...effects);
    }
    return output;
  }
}
