# HA14: the held finishes and ranged feel install from their rows (lane w2-nalati)

HOST-AUDIT Wave 2, a gap one zone's port met (Z-NALATI gap 5, S30 and S68). `held.cosmetics` and `held.ranged-feel`
are `client/plan` kinds with no fields: their data already lives in rows (`held/finishes` `cosmetics`, a weapon row's
`equipment.rangedFeel`), and the admission refused either kind without its rows. Now `admitClientPlan` adds each
from its rows when the plan does not name it (`withHeldRows`), so a shard can drop both kinds; the format deprecates
them (`held.feel-kinds`, shard-format `plan/w2-format-nalati`, no migration: a chain that drops the kind would strand
an engine before this one).

Who it touches: of every pinned product in `out/`, only two carry the rows, and both still name the kinds (one zone
both, one the feel), so nothing new installs anywhere until a shard drops a kind.

Proof (no unit fixture: a held finish and a ranged feel row are big schemas; the zone products are the test): one
zone's shipped build and its build with both kinds dropped, admitted by this engine: 41 install steps each, the
finishes at kit/30 and the feel at play/30 in both, the sorted step lists equal (digest 21bdd97fbb1e both).
