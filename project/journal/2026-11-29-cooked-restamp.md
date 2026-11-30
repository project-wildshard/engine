# 2026-11-29 Cooked indexes are immutable, and the live bucket is re-stamped (CK1)

Meta CACHE-FRIENDLY-COOK-BUCKET CK1, closing the row 133ffda99 started. That commit kept the versioned index at
`max-age=300`, citing the carry that rewrites an index in place. The in-place carry writes `cookIndexPath`, the legacy
build layout; the versioned index at `cookedIndexKey` is only ever written by `writeVersionedCook`, which keeps the
first copy and refuses other output. Its key carries the cook version and hash, so it is immutable now too.

`putImmutable` skips a key that exists, so fixing the code changed nothing already published. `cooked-restamp.mjs`
lists `wildshard-cooked`, HEADs every content-named `common/` copy and versioned index, and copies each short one onto
itself with `immutable`, keeping type, encoding and `x-amz-meta-sha256`. One object first (same ETag and sha256
metadata after), then the bucket: 751 objects (all at `max-age=300`) of 2158 re-stamped, and a second dry run found
none left. Pine Hollow 0.0.18's index and `clouds.jpg` answer `immutable` on cooked.wildshard.io. The edge still says
`DYNAMIC`: that is CK8.

publishCooked is in the cook closure: same-output declaration, cook 1.21.0, bytes unchanged.
