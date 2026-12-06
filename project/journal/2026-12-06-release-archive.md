# 2026-12-06: the train trusts the CI-published client archive

v0.1.124 held on "Could not verify the uploaded devserver-client.tar.gz".
The release CI's hosted uploader published the archive first, the
train's own upload was refused, and the CI's bytes were compared with
the train's local build, which is not byte-identical. archiveAccepted
keeps the digest check only for an archive the train uploaded itself.

Narrowed (coordinator): a CI-published archive stands only when GitHub
Actions uploaded it and its version.json names this build, version and
kind; a leftover from another run or commit refuses.
