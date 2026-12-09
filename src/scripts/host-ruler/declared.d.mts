export declare const COUNTERS: Readonly<{ hosts: string; kinds: string; sections: string; families: string }>;
export interface DeclaredFacts {
  readonly slug: string;
  readonly hosts: readonly string[];
  readonly kinds: readonly string[];
  readonly sections: readonly string[];
  readonly families: readonly string[];
}
export function declaredFacts(dir: string): DeclaredFacts;
export function declaredCounts(facts: readonly DeclaredFacts[]): {
  readonly counts: Readonly<Record<string, number>>;
  readonly names: Readonly<Record<string, Readonly<Record<string, string>>>>;
};
