# Audio

The soundtrack is **GROM City Smash**, an instrumental 132 BPM retro arcade
chiptune generated through PixelLab. The runtime uses a seamless OGG loop at
`assets/audio/grom-city-smash-loop.ogg`, with the original procedural groove as
a loading/compatibility fallback.

`js/sfx.js` starts music only after the existing user gesture, pauses with the
game, and preserves playback intent across mute/unmute. `SFX.musicStatus()`
exposes recorded/procedural state for browser QA. `node tools/test_sfx.js`
covers loop startup, pause/resume and mute behavior.

PixelLab source song: `cc1bf176-c19a-4c36-9099-3d93bc4eccb8`; loop take:
`f3c58f6c-cad8-41f4-b7ed-5071294b4c3c`.
