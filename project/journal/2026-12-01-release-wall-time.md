# Release wall time (meta FAST-ENGINE-RELEASE FER32)

- The production signed step waited for the whole tag server-release run, including its
  12-minute devserver-client job that the tag step had already made redundant. It now
  answers when publish and production-pointers finish: about 11 minutes a release.
- The timer started the production upload with the staging train. It built over the exact
  CI and the staging page build (v0.1.113: 4.7 and 4.6 min, 1.5 each alone), and before
  prepare it waited 45 min for a branch a held train never pushed, so the timer HOLD and
  the lock lagged the train by 40 min (v0.1.108, v0.1.112). It now starts once the staging
  page build ended, is never started after the train ended, and a held train stops it.
- A lane taking over a held tag reran local QA (v0.1.112: 5.2 min), because the
  evidence folder is per lane. The train now reads a passing local verdict for the same
  tag and cut from any lane (passedLocalQa).
