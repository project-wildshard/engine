# Driftwood's "Cook output differs": one Brotli per key

> Written by: Claude (opus-wasm-server), 2026-12-07.

The cutover prefill (cook 1.37.0 db64bb2d, validator 4a47f59f) held
on driftwood-isle 573becf5: "Cook output differs" at its 0.0.14 key.
That key held an index from build ae5536fd (v0.1.124), outputDigest
94b8bb1b, admitted by validator 885f8590, so it refuses other output.

The cook is deterministic on one host. Cooked the worker's way
(versioned output) on ae5536fd's tree and on f2c33ee2b's, both give
8c68afde, byte for byte. Against the stored index 66 of 69 objects
match. One part, c872ac6bb938a68d.pack.br, has the same decoded body
(its name is that body's sha256) but another Brotli encoding: 728082
bytes stored, 728118 here. The two whole manifests differ only by
that part's wireBytes.

The held index came from the box, which runs Node 24.23 (Brotli
1.1.0). The MacBook prefill runs Node 26.13 (Brotli 1.2.1), and every
local encoding of that body, in parts-1.2.0, parts-1.2.1 and
gen/spawn-parts-br/1, is 728118 bytes. engines allows Node 24 to 26,
so two hosts can legally cook one key to two outputs.

Not a partial write either: the index is whole and every object it
names is in the store.

The fix (`heldEncodings.ts`): when a re-cook finds an index held at
its key (the cookWorker's heldRoute), it first puts that index's own
part encodings in the part folder, where the part encoder looks
before it encodes. Each is kept only when its bytes are what its
content key names and it decodes to its body; anything else is left
out and encoded as before. A host on any Brotli then writes the
bytes the key holds. Guard: test/held-encodings.test.ts holds a
lower-quality encoding (standing in for another Brotli) and proves
the encoder returns it with no encode, and that a tampered object is
not kept.

The first prefill with the fix still refused: R2's GET of a part came
back as its 3048336-byte body, not its 728082-byte encoding. The part
is put with `content-encoding: br`, and fetch decodes such a body, so
r2Store.get never gave the stored bytes that folderStore gives. The
read now asks R2 for `response-content-encoding=identity`; seeding
against the live store then kept 35 of Driftwood's encodings. Guard:
the second test in test/held-encodings.test.ts.
