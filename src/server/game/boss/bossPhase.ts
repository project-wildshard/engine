import type { EncounterViews } from '@wildshard/engine/ai/encounterBrain';

/** A boss fight's page views, by name (an encounter brain's). HOST-AUDIT HA18 (the ground brain lane): the roaming pattern
 *  (phasedBossRoaming's goals and core) went with the old `boss.ground` host; a ground fight is its brain now. */
export type BossViewBinding = EncounterViews;
