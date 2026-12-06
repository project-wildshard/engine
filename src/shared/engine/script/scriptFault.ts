/**
 * WASM-HOST H24 (MMO audit M10): one bad module stops only itself. A guest's owner counts every refusal around its guest
 * (the capture before it, the guest itself, the validation and publication after it) as that module's failure; three
 * strikes disable it, as v0, v1 and v2 already did for a trap. An owner whose callers expect an answer (a return program)
 * throws this instead of the bare error, so the host that called it can tell a module's refusal from an engine bug: the
 * sim host skips the one step that asked and the worker skips the one cell, where any other throw still ends the process
 * (Q77).
 */
/** Refusals before a module is disabled, the same three in every ABI. */
export const SCRIPT_STRIKES = 3;

export class ScriptFaultError extends Error {
  /** The module's content address: the same bytes in another cell are another module. */
  readonly module: string;
  /** Its refusals so far, at most `SCRIPT_STRIKES`. */
  readonly failures: number;
  /** This refusal disabled it; a disabled module is refused again without entering its guest, and then this is false. */
  readonly disabling: boolean;
  constructor(module: string, failures: number, disabling: boolean, cause: unknown) {
    super(cause instanceof Error ? cause.message : 'Script module refused', { cause });
    this.name = 'ScriptFaultError'; this.module = module; this.failures = failures; this.disabling = disabling;
  }
}
export function isScriptFault(error: unknown): error is ScriptFaultError { return error instanceof ScriptFaultError; }

/**
 * WASM-HOST H7, Jake's W17 ("old script state restarts, no migration"): saved script state that names another contract
 * than the one installed (an older build's module, inputs or ABI) is not this script's. Its owner throws this, and the
 * save's owner restarts that one script from its declared start and keeps the rest of the save.
 */
export class ScriptStateMismatchError extends Error {
  constructor(what: string) { super(`Incompatible ${what} snapshot`); this.name = 'ScriptStateMismatchError'; }
}
