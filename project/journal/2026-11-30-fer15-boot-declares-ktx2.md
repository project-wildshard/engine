# FER15: a KTX2 page declares the listed KTX2

Nightly `chromium/pine-hollow` Explorer stopped at level.data on "sky
declares /assets/pine-hollow/hdri/qwantani_sunset_puresky_2k.sky.jpg but
public/assets has no such file". It passed on e4718eb09 and failed from
43de77d19 on. Reproduced locally with the paused nightly-heads run.

The Explorer enters Pine through its discovery document, whose boot rows
(`pageModeBoot`) were resolved when the shard was built, against the
shard's own KTX2 table. That table holds none of the cook's KTX2 (the
cook writes them into `native.ktx2`), so even the `ktx2` rows name the
JPG. A CDP breakpoint in the page showed texture mode `ktx2` (the
images-first estimate is 1.10 GB, over 1 GB) and every declared file an
image.

Before ZL14 (1fd90bd5a) the desktop whole set listed each image beside
its KTX2, and the phone sized the JPG from the desktop part table. Since
then every set lists a cooked image as its KTX2 alone, so nothing sizes
the JPG and `declareTotals` throws. The grid entry passes, most likely
because it boots the admitted product (`clientSource`), whose boot
sources are empty, rather than the discovery rows.

First try: map every declared file through the registered table in
`chunkFiles`. The sky then passed, and trees stopped on
`fir_bark/diffuse.t512-….ktx2`. The cook leaves that KTX2 out of every
set because a glTF names the image and its loader reads it raw (ZL24).
So the swap belongs where the sizes are known. `sizeDeclaredFiles` now
tries, for an image nothing sizes, the KTX2 the table stands in for it,
and declares that file when the download lists it. That is the file the
loaders read (`gpuFile`). An image the download lists itself stays
declared as the image.

The second run then stopped on `fir_bark/diffuse.jpg` itself. Pine's
phone reads fir bark only as a ground layer, so its sets list just the
`#layer` KTX2. The size step tries the plain stand-in first, then the
layer's. A check over the kept cook found every declared file in all
four row sets (shard and grid, phone and desktop) sized this way,
except `rapier.wasm`, which the page's own table sizes.

Still open: a phone Explorer in image mode on a zone whose sets leave
the images out would still find nothing to size. No nightly head runs
one today (Pine is over the 1 GB line). The mount rows in `cook.json`
carry sizes and could serve as a later fallback.

Guard: test/boot-declares-cooked-ktx2.test.ts.
