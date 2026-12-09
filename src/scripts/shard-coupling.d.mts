export interface WeaponTransfer { class: string; from: string; runtime: string; base: string; owner: string }
export const WEAPON_TRANSFER_LIST: string;
/** Immutable class move records proved against the predecessor source tree. */
export const CLASS_MOVE_LIST: string;
/** Complete class syntax identities, including anonymous factory classes. */
export function classMoveSites(text: string, filename: string, root?: string): { hash: string; name: string; baseFile: string | null; heritage: string }[];
export const WEAPON_TRANSFER_BOOTSTRAP: Record<string, WeaponTransfer>;
export function compareWeaponTransfers(before: Record<string, WeaponTransfer>, after: Record<string, WeaponTransfer>): string[];
