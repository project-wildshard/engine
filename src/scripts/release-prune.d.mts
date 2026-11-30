export interface PruneDeps {
  root: string;
  git: (args: string[], cwd?: string) => string;
  log: (line: string) => void;
  dryRun?: boolean;
}
export function pruneSuperseded(tag: string, deps: PruneDeps): {removed: string[], kept: {branch: string, why: string}[]};
