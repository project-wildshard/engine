// Plan file names: a new plan's file name has one shape, or the commit is refused. Jake, 2026-12-01 (shard-showcase
// A31): "can we have a plan file name linter in this repo ? ( and repo-kit ) and meta ? just the file name of the
// plan", "said linter can be in precommit hook". The shape is meta write-plan's (Jake, 2026-11-30):
//
//   [0review-]<YYYY-MM-DD>-<model>-<slug>-PLAN.md      e.g. 2026-12-01-opus-queue-view-PLAN.md
//
// 0review- marks a draft waiting on review. Plan panels and meta's scripts/state.mjs list `-PLAN.md` files and
// read the plan's name from the slug, so a plan named any other way goes unseen.
//
// A plan is a markdown file added (or renamed in) under a plans root, docs/plans/ or docs/plans-<name>/ at any
// depth, whose name ends in plan.md (any case) or whose text has a State line. Never a plan: README.md, STATE.md,
// MACHINES.md, a <NAME>-SAGA.md pointer, or anything under support/, archive/, grill/ or decisions/. Only new paths
// are judged; editing a plan never trips this. The same file ships in shard-showcase, repo-kit and meta: no imports.
// Escape hatch, named in the commit body: ALLOW_PLAN_NAME=1.

export const PLAN_NAME = /^(?:0review-)?\d{4}-\d{2}-\d{2}-[a-z][a-z0-9.]*-[a-z0-9]+(?:-[a-z0-9]+)*-PLAN\.md$/u;
export const PLAN_NAME_HELP = '[0review-]<YYYY-MM-DD>-<model>-<slug>-PLAN.md, e.g. 2026-12-01-opus-queue-view-PLAN.md';

const ROOT = /^docs\/plans(?:-[a-z][a-z0-9]*)?\//u;
const NOT_A_PLAN = /(?:^|\/)(?:README|STATE|MACHINES)\.md$|-SAGA\.md$|\/(?:support|archive|grill|decisions)\//u;
const STATE_LINE = /^(?:>[ \t]*)?(?:\*\*)?State:/imu;

/** Is this new path, with this staged text, a plan? */
export function isPlanFile(path, text = '') {
  if (!ROOT.test(path) || !path.endsWith('.md') || NOT_A_PLAN.test(path)) return false;
  return /plan\.md$/iu.test(path) || STATE_LINE.test(text);
}

/**
 * The refusal lines for new plans with the wrong name.
 * @param {{ path: string, text: string }[]} added new markdown paths and their staged text
 */
export function badPlanNames(added) {
  return added
    .filter(({ path, text }) => isPlanFile(path, text) && !PLAN_NAME.test(path.split('/').at(-1) ?? ''))
    .map(({ path }) => `${path}: name it ${PLAN_NAME_HELP}`);
}
