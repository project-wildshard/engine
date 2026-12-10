# HA17: a declared mount fords declared water and keeps to its cell (lane w2-nalati)

HOST-AUDIT Wave 2. The declared riding primitive stood its mounted body in a world with no water (`waterLevel` minus
infinity, no `wetAt`, `frame.wet` false) and no edge (`inBounds` always true). The old one-zone riding host read both
from its own baked masks and its cell size, so a zone moving its horses onto `mount` rows lost the ford gait, swimming
and the stop at the cell edge. That was Z-NALATI's gap 1.

Now the primitive reads the host's declared water (`SimHost.useWater`, the bodies HA10 stands): the level is the rest
surface under the feet of the seat stepping, wet is "inside a body", so the reins cap a wet mount at the ford gait and
the body swims a ford depth under the surface; `release.on: water` already read the same query. The reins stop a mount
short of the cell's edge (`CHUNK_HALF`), as the old host did with its world size. No row field, no save or wire change.

Test: `test/mount-water-cell.test.ts` (a pond past z 20: gallop dry, ford gait and swim depth wet; the same ride with
no water keeps its gallop; a long gallop stops inside the cell).

What is still between Nalati's riding and the mount rows (Z-NALATI "Wave 2 results"): the stride phase the spur scores
against (a pose law per mount body, and its save), roads, the stampede throw, the ride rules program (mount, dismount
site, panic), breaking-taming and bonds, and the roster's 32 adopted bodies.
