// Generated from the JSDoc in the .mjs beside it (lane remote-qa): npx tsc --ignoreConfig <the .mjs files> --allowJs --declaration --emitDeclarationOnly
import { REMOTE_LEGS } from './remote-candidate-qa-runner.mjs';
export declare const WORKFLOW = "release-candidate-qa.yml";
export declare const PRIVATE_HEALTH = "https://wildshard.tailb41b20.ts.net:8443/health";
export type RemoteLeg = typeof REMOTE_LEGS[number];
export type Finding = import('./staging-smoke/checks.mjs').Finding;
export type Deployment = {
    id: string;
    url: string;
};
export type Candidate = {
    deployment: Deployment;
    serial: number;
};
export type Health = {
    build?: unknown;
    serial?: unknown;
    now?: unknown;
    allowOrigin?: string | null;
    problem?: string;
};
export type Run = {
    id: number;
    url: string;
    conclusion: string;
    ref: string;
};
/** True only when the release lane asked for it. @param {NodeJS.ProcessEnv} env */
export declare const remoteCandidateQa: (env: NodeJS.ProcessEnv) => boolean;
/** The candidate a completed staging check named in the stage clone. @param {string} root @param {string} build @returns {Candidate} */
export declare function checkedCandidate(root: string, build: string): Candidate;
/**
 * The Doctor's private health assertions (e7-doctor-proof.mjs), made here: 200, CORS for the staging page, this build at the
 * signed serial. A read that fails or disagrees is the Doctor failing: a P0, as the Doctor proof's own failure is on the Mac.
 * @param {{before: Health, after: Health, build: string, serial: number}} reads @returns {Finding[]}
 */
export declare function healthFindings({ before, after, build, serial }: {
    before: Health;
    after: Health;
    build: string;
    serial: number;
}): Finding[];
/**
 * Judge a remote candidate QA verdict for this exact candidate. The verdict is the release commit's staging-qa.mjs output,
 * untouched; this adds the Doctor's private health findings, recomputes hold/worst/status from all findings, and records the
 * run. A verdict for another build, deployment or serial is a problem (qaGap refuses it), never a pass.
 * @param {{verdict: any, build: string, release: string, candidate: Candidate, before: Health, after: Health, run: Run}} input
 */
export declare function readQualification({ verdict, build, release, candidate, before, after, run }: {
    verdict: any;
    build: string;
    release: string;
    candidate: Candidate;
    before: Health;
    after: Health;
    run: Run;
}): any;
/**
 * The remote tour's proof, judged later by zoneEntryGap like the Mac's. A run that wrote none fails as runZoneEntry's does.
 * @param {{proof: any, run: Run}} input
 */
export declare function readZoneEntry({ proof, run }: {
    proof: any;
    run: Run;
}): any;
/** The `-f` inputs of one dispatch. @param {{leg: RemoteLeg, release: string, build: string, candidate: Candidate, paths: string, digest: string, request: string}} input */
export declare function dispatchInputs({ leg, release, build, candidate, paths, digest, request }: {
    leg: RemoteLeg;
    release: string;
    build: string;
    candidate: Candidate;
    paths: string;
    digest: string;
    request: string;
}): string[];
/**
 * Dispatch one leg, wait for it and read its verdict. Writes `<dir>/verdict.json` (qualification) or `<dir>/zone-entry.json`
 * (zone-entry) and `logFile` the way the Mac's own legs do, and returns the judged verdict or proof.
 * @param {{leg: RemoteLeg, root: string, build: string, release: string, dir: string, logFile: string, log: (line: string) => void,
 *   ref?: string, gh?: (args: string[], cwd: string) => string, health?: () => Promise<Health>, pollMs?: number, deadlineMs?: number}} options
 */
export declare function remoteLeg({ leg, root, build, release, dir, logFile, log, ref, gh, health, pollMs, deadlineMs }: {
    leg: RemoteLeg;
    root: string;
    build: string;
    release: string;
    dir: string;
    logFile: string;
    log: (line: string) => void;
    ref?: string;
    gh?: (args: string[], cwd: string) => string;
    health?: () => Promise<Health>;
    pollMs?: number;
    deadlineMs?: number;
}): Promise<any>;
