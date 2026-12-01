# The release timer's notes

- 02:55 UTC 12-01: repo-kit release-branch.mjs refused v0.1.108's prepare ("notes need one to five plain-language bullets"): the timer wrote a heading, a paragraph and every commit. `timerNotes` writes one release bullet and up to four subjects, features and fixes first, each clipped to 142; the test holds repo-kit's rule.

- 08:45 UTC 12-01: v0.1.111's merge-back held on npm-final: the publish finished at 08:24 but `npm view --prefer-online` said 0.1.107 until after 08:39. `latest()` now reads the registry dist-tags endpoint first, which named 0.1.111 at once (FER22).
