/**
 * HOST-AUDIT HA16: a quest trigger's `toast` (format 0.105): the line its player sees the moment the trigger raises its
 * flag. Presentation only: the server raises the flag (a region trigger with a height band carries a find the page once
 * asked a projection for), and the page that follows the server's book shows the line. Read off each row, so it reads
 * on either pin.
 */
export function triggerToasts(triggers: readonly object[]): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const row of triggers) {
    const toast: unknown = Reflect.get(row, 'toast'), flag: unknown = Reflect.get(row, 'flag');
    if (toast === undefined) continue;
    if (typeof toast !== 'string' || toast.length === 0 || typeof flag !== 'string') throw new Error('Invalid quest trigger toast');
    out.set(flag, toast);
  }
  return out;
}
