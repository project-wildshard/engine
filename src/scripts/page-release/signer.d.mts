export interface SignerRun { databaseId: number; status: string; conclusion?: string; headSha: string; event: string; createdAt: string; url?: string }
export interface Annotation { title?: string; message?: string }
export interface SignerGitHub {
  runs: () => SignerRun[];
  jobs: (run: number) => { name: string; databaseId: number }[];
  annotations: (job: number) => Annotation[];
}
export function signerHeld(input: { build: string; channel: string; since: number; github: SignerGitHub; seen?: Map<number, string | null> }):
  { held: string } | undefined;
export function ghSigner(gh: (args: string[]) => string, build: string, channel: string, since: number): () => Promise<{ held: string } | undefined>;
