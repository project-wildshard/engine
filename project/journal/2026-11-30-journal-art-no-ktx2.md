# 2026-11-30 Journal art gets no KTX2

Meta ZONE-SIZE-LIMITS ZL25 (Cook 1.35.0). After ZL24 Pine Hollow's desktop whole set was 99,907,013 B, 93 KB under the
100 MB cap (J544), and listed 1.1 MB of KTX2 for the compendium's journal art: the `ui/compendium` rows' icons, entry plates
(sketch and silhouette) and chalk atlas. The journal draws those by product URL in an `<img>` (`declaredRows.ts`), never
through the KTX2 table, so the KTX2 was never read. The cook now treats them as page art, as SF28 does `ui/` art
(`compendiumImageRefs`), on both tiers.

Local cook of Pine, whole sets on the wire: desktop 99,907,013 to 98,771,942 B, phone 92,483,849 to 90,845,050; entry sets
change by under 0.1 MB. The phone-download gate (zone plus engine half) reads Pine 96.78 MB. A listed-files build boots Pine,
Nalati and Nine Dragon on both shapes with no bad read, and Pine's journal opens on a phone with its plates drawn.

Guard: `test/compendium-page-art.test.ts`.
