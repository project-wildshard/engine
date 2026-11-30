export interface CookedRule {readonly ref: string; readonly description: string; readonly expression: string; readonly action: string; readonly action_parameters: Readonly<Record<string, unknown>>}
export const HOST: string;
export const RULES: {readonly http_request_cache_settings: readonly CookedRule[]; readonly http_response_compression: readonly CookedRule[]};
export function planRules(live: Readonly<Record<string, readonly Readonly<Record<string, unknown>>[]>>): {phase: string; op: 'add' | 'update'; ref: string; id?: string}[];
