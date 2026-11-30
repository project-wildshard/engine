# 2026-11-29 The desktop gets its textures at half size

Meta ZONE-SIZE-LIMITS ZL15 (J547 (2): "Half-size in the cook"; J544: every zone fits 100 MB on phone and desktop).
`desktopKtx2` drops a desktop KTX2's top mip level (`halveKtx2`), in a standalone image and in a GLB's images, when the
level below is still at least 1024 on its largest side. Nothing is encoded again, and a 1024 or smaller texture keeps
every byte.

What keeps its size: a row the phone reads at its own size (`phoneTierSize` undefined: a ground layer's `#layer` twin, a
horizon, a sky panorama), so the sky never blurs (SH-nalati-6), and a zone's far impostor (J509). Every other phone row
is cut to 512 from the desktop file, so the phone's bytes are unchanged; the test proves the phone file is byte for byte
the one a whole desktop file gave.

Local cooks of the pins, cook 1.22.0 against this change (1.24.0), desktop whole set on the wire: Pine Hollow 402.9 to 359.4 MB,
Nalati 285.2 to 259.8, Nine Dragon 131.9 to 97.4. Desktop entry: Pine 162.8 to 151.3, the others unchanged. Phone sets
unchanged. Pine and Nalati are still over 100 MB on desktop (ZL4, ZL5); the rest is geometry and kept layers.

Guard: `test/desktop-half-textures.test.ts`.
