import { contentHash } from '../../../shared/game/shardfile/contentHash';

/**
 * PLAY-IN-30S TP18: a spawn part member's check and keep, off the page thread. The page hands each member's bytes over
 * (transferred) with the sha256 its manifest lists; here they are hashed, and kept under their own URL in the spawn cache
 * when they match. WebCrypto's digest copies and hashes on the calling thread, and each `Cache.put` costs a fixed slice of
 * it: 0.35 s and 0.27 s of one zone's phone boot at CPU/4, now spent here.
 *
 * In: `{id, url, hash, type, cache, keep, bytes}`. Out: `{id, match, kept}`, with `failure` (and `quota` for a full disk)
 * when the keep threw; a failure to hash answers `{id, error}`, and the page then checks that member itself.
 */
interface Landing { readonly id: number; readonly url: string; readonly hash: string; readonly type: string; readonly cache: string; readonly keep: boolean; readonly bytes: Uint8Array<ArrayBuffer> }

const stores = new Map<string, Promise<Cache>>();
function store(name: string): Promise<Cache> {
  let open = stores.get(name);
  if (open === undefined) { open = caches.open(name); stores.set(name, open); }
  return open;
}
function answer(message: Readonly<Record<string, unknown>>): void { self.postMessage(message, { transfer: [] }); }

self.onmessage = (event: MessageEvent<Landing>): void => {
  const { id, url, hash, type, cache, keep, bytes } = event.data;
  void (async () => {
    let digest: string;
    try { digest = await contentHash(bytes); } catch (error) { answer({ id, error: String(error) }); return; }
    if (digest !== hash) { answer({ id, match: false, kept: false }); return; }
    if (!keep) { answer({ id, match: true, kept: false }); return; }
    try {
      await (await store(cache)).put(url, new Response(bytes, { headers: { 'content-type': type, 'content-length': String(bytes.byteLength) } }));
      answer({ id, match: true, kept: true });
    } catch (error) {
      // the page decides as its own keep does: a full disk is reported on the card, any other failure fails the read
      const name = typeof error === 'object' && error !== null && 'name' in error ? String(error.name) : '';
      answer({ id, match: true, kept: false, failure: String(error), quota: name === 'QuotaExceededError' });
    }
  })();
};
