# B cycles bolts or talks, not both (lane opus-bolt-voice, meta QA 12-01 row 14)

- On staging v0.1.119 B with Pine's crossbow up both cycled the bolts and opened voice ("No
  microphone was found"). Pine's loadout binds its Bolts (`crossbow.bolts`) to KeyB, the engine's
  onFoot binds `voice.talk` to KeyB, and voiceUi reads its key straight off the page, so the input
  stack never got a say.
- The game now lends voice "does another live binding take this key now"
  (`InputService.ownsOther`, `lendVoiceKeyOwner`), and voiceUi leaves such a press alone. No key
  moved: B is voice's everywhere except while the crossbow (the one weapon that cycles ammo) is up,
  where it was already the Bolts key. A release still closes a held mic.
- `voice-bolt-key.test.ts` drives a real InputService and the real voice controls; on the old
  voiceUi it fails with voice pressed once.
