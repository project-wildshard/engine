# dw-books: the book readers take the generic sections

HOST-AUDIT HA11 (G6), lane dw-books. The island book and the collection
displays were read by fixed section names in four places. Now one module
(`shardfile/bookSections.ts`) reads `models/baked-blocks` or
`models/displays` when the product carries them, else the old names, so
every served head reads as before. The quest continuation and kit cards
already read the section their row names; format 0.117 lets that be the
generic one.

The engine pin is still 0.116, so the helper reads the new names by
string. When f114 moves the pin to 0.117, `roots.mjs` SECTION_HOSTS
gets the two rows (its test compares with the pinned format's list).
