export const RELEASES_ORIGIN = 'https://releases.wildshard.io';

/** A production stamp, including stamps in pages built before the release bucket split. */
export function isProductionRelease(release: string): boolean {
  if (/\/releases\/production\.json(?:[?#]|$)/u.test(release)) return true;
  try {
    const address = new URL(release);
    return address.origin === RELEASES_ORIGIN && address.pathname === '/production.json';
  } catch { return false; }
}
