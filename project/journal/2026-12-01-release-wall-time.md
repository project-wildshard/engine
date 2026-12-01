# Release wall time (meta FAST-ENGINE-RELEASE FER32)

- The production signed step waited for the whole tag server-release run, including its
  12-minute devserver-client job that the tag step had already made redundant. It now
  answers when publish and production-pointers finish: about 11 minutes a release.
